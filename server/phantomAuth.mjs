import {
  createHash,
  createPublicKey,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
  verify as verifySignature,
} from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { dirname, resolve } from 'node:path';
import {
  INITIAL_CATALOG_BOOKS,
  INITIAL_SHOPS,
  INITIAL_SHOP_PROFILES,
} from '../src/data/marketplaceSeed.js';
import { BOOK_CATEGORIES } from '../src/data/simpulAksaraStore.js';
import { sortPublicBooks } from '../src/data/publicCatalog.js';

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const AUTH_BODY_LIMIT = 8192;
const CATALOG_BODY_LIMIT = 8 * 1024 * 1024;
const BOOK_SUBMISSION_BODY_LIMIT = 50 * 1024 * 1024;
const BOOK_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const BOOK_VIDEO_MAX_BYTES = 10 * 1024 * 1024;
const BOOK_DOCUMENTS_MAX_BYTES = 30 * 1024 * 1024;
const BOOK_IMAGES_MAX_COUNT = 10;
const BOOK_DOCUMENT_KINDS = new Set([
  'cover_front',
  'cover_back',
  'interior',
  'condition',
  'damage',
  'video',
]);
const BOOK_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const BOOK_VIDEO_MIME_TYPES = new Set(['video/mp4', 'video/webm']);
const LOGIN_TTL_MS = 10 * 60 * 1000;
const NONCE_TTL_MS = 5 * 60 * 1000;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const CHANGE_TTL_MS = 5 * 60 * 1000;
const LOGIN_COOKIE = 'bookloop_login';
const SESSION_COOKIE = 'bookloop_session';
const CHANGE_COOKIE = 'bookloop_wallet_change';
const BUYER_SESSION_COOKIE = 'bookloop_buyer_session';
const ADMIN_SESSION_COOKIE = 'bookloop_admin_session';
const REQUEST_HEADER = 'x-bookloop-request';
const ORDER_STATUS_LABELS = {
  pending: 'Menunggu konfirmasi Seller',
  accepted: 'Diterima Seller',
  rejected: 'Ditolak Seller',
  packing: 'Packing',
  shipping: 'Pengiriman',
  delivered: 'Sampai',
};
const MAO_MAX_MESSAGE_LENGTH = 600;
const MAO_MAX_HISTORY_MESSAGES = 8;
const MAO_REQUEST_TIMEOUT_MS = 25_000;
const MAO_PRIVATE_REQUEST_PATTERN = /\b(?:data pribadi|data (?:buyer|pembeli|akun)|pesanan saya|transaksi saya|riwayat pesanan saya|detail pesanan|data pesanan|order id|akun saya|pesanan(?: milik)?\s+(?:orang lain|buyer lain|pembeli lain)|(?:alamat(?: pengiriman)?|nomor telepon|no\.?\s*telepon|email|nomor hp)\s+(?:saya|buyer|pembeli|pengguna|akun|pesanan|order|orang lain|buyer lain|pembeli lain|seller lain))\b/i;

function decodeBase58(value) {
  if (!value || typeof value !== 'string') return null;

  const bytes = [];
  for (const character of value) {
    let carry = BASE58_ALPHABET.indexOf(character);
    if (carry < 0) return null;
    for (let index = 0; index < bytes.length; index += 1) {
      carry += bytes[index] * 58;
      bytes[index] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }

  let leadingZeroes = 0;
  while (leadingZeroes < value.length && value[leadingZeroes] === '1') {
    leadingZeroes += 1;
  }
  const decoded = Buffer.from([
    ...Array(leadingZeroes).fill(0),
    ...bytes.reverse(),
  ]);
  return decoded.length === 32 ? decoded : null;
}

function parsePasswordHash(value) {
  if (typeof value !== 'string') return null;
  const [saltHex, hashHex, ...extra] = value.split(':');
  if (
    extra.length ||
    !/^[\da-f]{32,128}$/i.test(saltHex || '') ||
    !/^[\da-f]{64}$/i.test(hashHex || '')
  ) {
    return null;
  }
  return { salt: Buffer.from(saltHex, 'hex'), hash: Buffer.from(hashHex, 'hex') };
}

function passwordMatches(password, encodedHash) {
  const parsed = parsePasswordHash(encodedHash);
  if (!parsed || typeof password !== 'string') return false;
  const candidate = scryptSync(password, parsed.salt, parsed.hash.length);
  return timingSafeEqual(candidate, parsed.hash);
}

function token() {
  return randomBytes(32).toString('base64url');
}

function tokenHash(value) {
  return createHash('sha256').update(value).digest('hex');
}

async function solanaRpc(config, method, params) {
  if (!config.solanaRpcUrl) throw new Error('Solana RPC belum dikonfigurasi.');
  const response = await fetch(config.solanaRpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!response.ok) throw new Error(`Solana RPC gagal dengan status ${response.status}.`);
  const payload = await response.json();
  if (payload.error) throw new Error(payload.error.message || 'Permintaan Solana RPC ditolak.');
  return payload.result;
}

async function verifySolanaPayment(config, signature, expectedFrom, expectedTo, expectedLamports) {
  if (!decodeBase58(signature) && String(signature).length < 64) {
    return { ok: false, status: 'Failed', reason: 'Signature transaksi tidak valid.' };
  }
  let statuses;
  try {
    statuses = await solanaRpc(config, 'getSignatureStatuses', [[signature], { searchTransactionHistory: true }]);
  } catch (error) {
    return { ok: false, status: 'Pending', reason: error.message };
  }
  const status = statuses?.value?.[0];
  if (!status) return { ok: false, status: 'Pending', reason: 'Transaksi belum ditemukan di jaringan.' };
  if (status.err) return { ok: false, status: 'Failed', reason: 'Transaksi ditolak jaringan.' };
  if (!status.confirmationStatus || ['processed'].includes(status.confirmationStatus)) {
    return { ok: false, status: 'Pending', reason: 'Transaksi belum mencapai konfirmasi confirmed/ finalized.' };
  }
  let transaction;
  try {
    transaction = await solanaRpc(config, 'getTransaction', [signature, {
      commitment: 'confirmed',
      maxSupportedTransactionVersion: 0,
    }]);
  } catch (error) {
    return { ok: false, status: 'Pending', reason: error.message };
  }
  if (!transaction?.meta || transaction.meta.err) {
    return { ok: false, status: 'Pending', reason: 'Detail transaksi blockchain belum tersedia.' };
  }
  const keys = transaction.transaction?.message?.accountKeys || [];
  const normalizedKeys = keys.map((key) => typeof key === 'string' ? key : key?.pubkey).filter(Boolean);
  const recipientIndex = normalizedKeys.indexOf(expectedTo);
  const senderIndex = normalizedKeys.indexOf(expectedFrom);
  if (recipientIndex < 0 || senderIndex < 0) {
    return { ok: false, status: 'Failed', reason: 'Wallet pengirim atau penerima tidak sesuai.' };
  }
  const pre = transaction.meta.preBalances || [];
  const post = transaction.meta.postBalances || [];
  const received = (Number(post[recipientIndex]) || 0) - (Number(pre[recipientIndex]) || 0);
  if (received !== expectedLamports) {
    return {
      ok: false,
      status: 'Failed',
      reason: `Nominal transfer tidak sesuai. Diterima ${received} lamports, dibutuhkan ${expectedLamports}.`,
    };
  }
  return { ok: true, status: 'Confirmed', reason: 'Transaksi terverifikasi confirmed di jaringan Solana.', transaction };
}

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function parseCookies(request) {
  return (request.headers.cookie || '').split(';').reduce((cookies, part) => {
    const separator = part.indexOf('=');
    if (separator < 0) return cookies;
    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (name) cookies[name] = value;
    return cookies;
  }, {});
}

function readCookie(request, name) {
  return parseCookies(request)[name] || '';
}

function validOrigin(config) {
  try {
    const origin = new URL(config.appOrigin);
    return origin.origin === config.appOrigin
      && ['http:', 'https:'].includes(origin.protocol);
  } catch {
    return false;
  }
}

function configuredSellerAccounts(config) {
  if (Array.isArray(config.sellers)) return config.sellers;
  return [{
    email: config.sellerEmail,
    passwordHash: config.sellerPasswordHash,
    walletAddress: config.sellerWalletAddress,
    shopId: 'simpul-aksara',
  }];
}

function validSellerAccounts(config) {
  return configuredSellerAccounts(config).filter((seller) => (
    normalizeEmail(seller.email)
    && parsePasswordHash(seller.passwordHash)
    && seller.shopId === 'simpul-aksara'
    && (!seller.walletAddress || decodeBase58(seller.walletAddress))
  ));
}

function validAdminAccount(config) {
  const admin = config.admin || {};
  const email = normalizeEmail(admin.email);
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || !parsePasswordHash(admin.passwordHash)
  ) return null;
  return {
    email,
    passwordHash: admin.passwordHash,
    displayName: typeof admin.displayName === 'string' && admin.displayName.trim()
      ? admin.displayName.trim().slice(0, 80)
      : 'BookLoop Admin',
  };
}

function configuredBuyerDemo(config) {
  const demo = config.buyerDemo || {};
  const values = [demo.email, demo.passwordHash, demo.displayName, demo.bookIds];
  if (values.every((value) => (
    value === undefined
    || value === null
    || value === ''
    || (Array.isArray(value) && value.length === 0)
  ))) return null;
  const email = normalizeEmail(demo.email);
  const passwordHash = demo.passwordHash;
  const displayName = typeof demo.displayName === 'string' ? demo.displayName.trim() : '';
  const bookIds = Array.isArray(demo.bookIds)
    ? demo.bookIds.map((id) => typeof id === 'string' ? id.trim() : '')
    : [];
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || !parsePasswordHash(passwordHash)
    || !displayName
    || displayName.length > 80
    || bookIds.length !== 12
    || bookIds.some((id) => !id)
    || new Set(bookIds).size !== bookIds.length
  ) {
    throw new Error(
      'Buyer demo configuration requires a valid email, scrypt password hash, display name, and exactly 12 unique catalog book IDs.',
    );
  }
  return { email, passwordHash, displayName, bookIds };
}

function seedConfiguredBuyerDemo(database, config, timestamp) {
  const demo = configuredBuyerDemo(config);
  if (!demo) return;
  if (database.prepare('SELECT email FROM seller_accounts WHERE email = ?').get(demo.email)) {
    throw new Error('Buyer demo email must be different from every configured Seller account.');
  }
  const books = new Map(database.prepare('SELECT book_json FROM shop_books').all()
    .map((row) => {
      const book = JSON.parse(row.book_json);
      return [book.id, book];
    }));
  const demoBooks = demo.bookIds.map((bookId) => books.get(bookId));
  if (demoBooks.some((book) => !book)) {
    throw new Error('Buyer demo history references a book that is not present in the shared catalog.');
  }

  const orderId = `DEMO-${createHash('sha256').update(demo.email).digest('hex').slice(0, 12).toUpperCase()}`;
  database.exec('BEGIN IMMEDIATE');
  try {
    database.prepare(`
      INSERT INTO buyer_accounts (email, password_hash, display_name, created_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(email) DO UPDATE SET
        password_hash = excluded.password_hash,
        display_name = excluded.display_name
    `).run(demo.email, demo.passwordHash, demo.displayName, timestamp);
    database.prepare(`
      INSERT OR IGNORE INTO buyer_profiles (email, phone, address, updated_at)
      VALUES (?, '', '', ?)
    `).run(demo.email, timestamp);
    database.prepare(`
      INSERT OR IGNORE INTO buyer_orders (
        order_id, buyer_email, recipient_name, recipient_phone, shipping_address,
        payment_method, payment_status, total, is_demo, created_at, status,
        rejection_reason, status_updated_at
      ) VALUES (?, ?, ?, '', 'Data riwayat demonstrasi', 'simulasi', 'paid', ?, 1, ?, 'delivered', '', ?)
    `).run(
      orderId,
      demo.email,
      demo.displayName,
      demoBooks.reduce((total, book) => total + Math.max(0, Number(book.price) || 0), 0),
      timestamp,
      timestamp,
    );
    database.prepare(`
      INSERT INTO buyer_order_status_events (order_id, status, actor_role, note, created_at)
      SELECT ?, 'delivered', 'system', 'Riwayat demonstrasi.', ?
      WHERE NOT EXISTS (
        SELECT 1 FROM buyer_order_status_events WHERE order_id = ? AND status = 'delivered'
      )
    `).run(orderId, timestamp, orderId);
    const insertItem = database.prepare(`
      INSERT OR IGNORE INTO buyer_order_items (
        order_id, book_id, shop_id, item_json, unit_price, quantity
      ) VALUES (?, ?, ?, ?, ?, 1)
    `);
    for (const book of demoBooks) {
      insertItem.run(orderId, book.id, book.shopId, JSON.stringify(book), Math.max(0, Number(book.price) || 0));
    }
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function configuredSeller(config) {
  return Boolean(
    validSellerAccounts(config).length
    && validOrigin(config)
    && ['strict', 'lax', 'none'].includes(config.cookieSameSite),
  );
}

function isSecureRequest(request, config) {
  if (request.socket?.encrypted) return true;
  return config.trustProxy
    && request.headers['x-forwarded-proto']?.split(',')[0].trim().toLowerCase() === 'https';
}

function cookieHeader(name, value, maxAge, request, config) {
  const secure = isSecureRequest(request, config)
    || config.cookieSecure === true
    || config.cookieSameSite === 'none';
  const attributes = [
    `${name}=${value}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${config.cookieSameSite}`,
    `Max-Age=${Math.max(0, Math.floor(maxAge / 1000))}`,
  ];
  if (secure) attributes.push('Secure');
  return attributes.join('; ');
}

function clearCookieHeaders(request, config) {
  return [
    cookieHeader(LOGIN_COOKIE, '', 0, request, config),
    cookieHeader(SESSION_COOKIE, '', 0, request, config),
    cookieHeader(CHANGE_COOKIE, '', 0, request, config),
  ];
}

function corsHeaders(request, config) {
  const origin = request.headers.origin;
  if (origin !== config.appOrigin) return { Vary: 'Origin' };
  return {
    'Access-Control-Allow-Origin': config.appOrigin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': `Content-Type, ${REQUEST_HEADER}`,
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

function sendJson(response, status, data, request, config, headers = {}) {
  response.writeHead(status, {
    ...corsHeaders(request, config),
    ...headers,
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(JSON.stringify(data));
}

function sendEmpty(response, status, request, config) {
  response.writeHead(status, corsHeaders(request, config));
  response.end();
}

async function readJson(request, bodyLimit = AUTH_BODY_LIMIT) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > bodyLimit) {
      const error = new Error('Request body is too large.');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('Request body must be valid JSON.');
    error.status = 400;
    throw error;
  }
}

function openDatabase(databasePath) {
  if (databasePath !== ':memory:') {
    mkdirSync(dirname(databasePath), { recursive: true });
  }
  const database = new DatabaseSync(databasePath);
  database.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS seller_accounts (
      email TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      wallet_address TEXT UNIQUE,
      created_at INTEGER NOT NULL,
      shop_id TEXT NOT NULL DEFAULT 'simpul-aksara',
      account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended'))
    );
    CREATE TABLE IF NOT EXISTS pending_logins (
      id_hash TEXT PRIMARY KEY,
      email TEXT NOT NULL REFERENCES seller_accounts(email) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS wallet_challenges (
      nonce TEXT PRIMARY KEY,
      purpose TEXT NOT NULL CHECK (purpose IN ('login', 'change')),
      login_id_hash TEXT,
      change_id_hash TEXT,
      session_id_hash TEXT,
      email TEXT NOT NULL,
      old_wallet TEXT,
      public_key TEXT NOT NULL,
      message TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS seller_sessions (
      id_hash TEXT PRIMARY KEY,
      email TEXT NOT NULL REFERENCES seller_accounts(email) ON DELETE CASCADE,
      wallet_address TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS wallet_change_intents (
      id_hash TEXT PRIMARY KEY,
      session_id_hash TEXT NOT NULL,
      email TEXT NOT NULL REFERENCES seller_accounts(email) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS buyer_accounts (
      email TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended'))
    );
    CREATE TABLE IF NOT EXISTS buyer_sessions (
      id_hash TEXT PRIMARY KEY,
      email TEXT NOT NULL REFERENCES buyer_accounts(email) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS buyer_profiles (
      email TEXT PRIMARY KEY REFERENCES buyer_accounts(email) ON DELETE CASCADE,
      phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS mao_conversations (
      conversation_id TEXT PRIMARY KEY,
      buyer_email TEXT NOT NULL REFERENCES buyer_accounts(email) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'Percakapan baru',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS mao_messages (
      message_id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id TEXT NOT NULL REFERENCES mao_conversations(conversation_id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      sources_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS buyer_wishlist (
      email TEXT NOT NULL REFERENCES buyer_accounts(email) ON DELETE CASCADE,
      book_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (email, book_id)
    );
    CREATE TABLE IF NOT EXISTS buyer_cart (
      email TEXT NOT NULL REFERENCES buyer_accounts(email) ON DELETE CASCADE,
      book_id TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (email, book_id)
    );
    CREATE TABLE IF NOT EXISTS guest_orders (
      order_id TEXT PRIMARY KEY,
      tracking_token_hash TEXT NOT NULL UNIQUE,
      wallet_address TEXT NOT NULL,
      recipient_name TEXT NOT NULL,
      recipient_phone TEXT NOT NULL,
      shipping_address TEXT NOT NULL,
      shipping_city TEXT NOT NULL DEFAULT '',
      shipping_district TEXT NOT NULL DEFAULT '',
      shipping_postal_code TEXT NOT NULL DEFAULT '',
      order_note TEXT NOT NULL DEFAULT '',
      subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
      shipping_fee INTEGER NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
      total INTEGER NOT NULL CHECK (total >= 0),
      payment_status TEXT NOT NULL DEFAULT 'Pending',
      payment_method TEXT NOT NULL DEFAULT 'solana',
      network TEXT NOT NULL,
      transaction_signature TEXT,
      confirmed_at INTEGER,
      status TEXT NOT NULL DEFAULT 'Awaiting Seller Approval',
      rejection_reason TEXT NOT NULL DEFAULT '',
      refund_status TEXT NOT NULL DEFAULT '',
      refund_signature TEXT,
      refund_confirmed_at INTEGER,
      idempotency_key TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL,
      status_updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS guest_order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL REFERENCES guest_orders(order_id) ON DELETE CASCADE,
      book_id TEXT NOT NULL,
      shop_id TEXT NOT NULL,
      item_json TEXT NOT NULL,
      unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
      quantity INTEGER NOT NULL CHECK (quantity > 0)
    );
    CREATE TABLE IF NOT EXISTS payment_transactions (
      signature TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('payment', 'refund')),
      wallet_from TEXT NOT NULL,
      wallet_to TEXT NOT NULL,
      network TEXT NOT NULL,
      nominal INTEGER NOT NULL CHECK (nominal >= 0),
      status TEXT NOT NULL CHECK (status IN ('Pending', 'Confirmed', 'Failed', 'Cancelled', 'Refund Pending', 'Refunded')),
      confirmed_at INTEGER,
      raw_result_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS guest_order_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL REFERENCES guest_orders(order_id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      actor_role TEXT NOT NULL CHECK (actor_role IN ('buyer', 'seller', 'system')),
      note TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS buyer_orders (
      order_id TEXT PRIMARY KEY,
      buyer_email TEXT NOT NULL REFERENCES buyer_accounts(email) ON DELETE CASCADE,
      recipient_name TEXT NOT NULL,
      recipient_phone TEXT NOT NULL,
      shipping_address TEXT NOT NULL,
      shipping_city TEXT NOT NULL DEFAULT '',
      shipping_district TEXT NOT NULL DEFAULT '',
      shipping_postal_code TEXT NOT NULL DEFAULT '',
      order_note TEXT NOT NULL DEFAULT '',
      payment_method TEXT NOT NULL,
      payment_status TEXT NOT NULL,
      total INTEGER NOT NULL CHECK (total >= 0),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      rejection_reason TEXT NOT NULL DEFAULT '',
      status_updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS buyer_order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL REFERENCES buyer_orders(order_id) ON DELETE CASCADE,
      book_id TEXT NOT NULL,
      shop_id TEXT NOT NULL,
      item_json TEXT NOT NULL,
      unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
      quantity INTEGER NOT NULL CHECK (quantity > 0)
    );
    CREATE TABLE IF NOT EXISTS book_ownership_events (
      event_id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL REFERENCES buyer_orders(order_id) ON DELETE CASCADE,
      order_item_id INTEGER NOT NULL REFERENCES buyer_order_items(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL,
      digital_id TEXT NOT NULL DEFAULT '',
      shop_id TEXT NOT NULL,
      buyer_email TEXT NOT NULL,
      buyer_name_snapshot TEXT NOT NULL DEFAULT '',
      transaction_id TEXT NOT NULL,
      hash TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      status TEXT NOT NULL CHECK (status IN ('reserved', 'completed', 'cancelled')),
      created_at INTEGER NOT NULL,
      acquired_at INTEGER
    );
    CREATE UNIQUE INDEX IF NOT EXISTS book_ownership_active_copy
      ON book_ownership_events (book_id, digital_id)
      WHERE status = 'reserved' AND digital_id <> '';
    CREATE INDEX IF NOT EXISTS book_ownership_copy_history
      ON book_ownership_events (book_id, digital_id, status, acquired_at, event_id);
    CREATE TABLE IF NOT EXISTS buyer_order_sellers (
      order_id TEXT NOT NULL REFERENCES buyer_orders(order_id) ON DELETE CASCADE,
      shop_id TEXT NOT NULL REFERENCES seller_shops(id),
      transaction_id TEXT NOT NULL UNIQUE,
      processing_status TEXT NOT NULL,
      shipping_status TEXT NOT NULL,
      tracking_code TEXT NOT NULL,
      PRIMARY KEY (order_id, shop_id)
    );
    CREATE TABLE IF NOT EXISTS buyer_order_status_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL REFERENCES buyer_orders(order_id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'rejected', 'packing', 'shipping', 'delivered')),
      actor_role TEXT NOT NULL CHECK (actor_role IN ('buyer', 'seller', 'system')),
      note TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admin_accounts (
      email TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admin_sessions (
      id_hash TEXT PRIMARY KEY,
      email TEXT NOT NULL REFERENCES admin_accounts(email) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admin_audit_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS seller_shops (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      location TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS seller_wallet_bindings (
      email TEXT PRIMARY KEY REFERENCES seller_accounts(email) ON DELETE CASCADE,
      wallet_address TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shop_books (
      shop_id TEXT NOT NULL REFERENCES seller_shops(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL,
      book_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      approval_status TEXT NOT NULL DEFAULT 'approved',
      submitted_by TEXT,
      submitted_at INTEGER,
      processed_by TEXT,
      processed_at INTEGER,
      rejection_reason TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (shop_id, book_id)
    );
    CREATE TABLE IF NOT EXISTS book_submission_media (
      shop_id TEXT NOT NULL,
      book_id TEXT NOT NULL,
      media_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN (
        'cover_front', 'cover_back', 'interior', 'condition', 'damage', 'video'
      )),
      file_name TEXT NOT NULL,
      content_type TEXT NOT NULL,
      byte_size INTEGER NOT NULL,
      data BLOB NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (shop_id, book_id, media_id),
      FOREIGN KEY (shop_id, book_id)
        REFERENCES shop_books(shop_id, book_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS book_submission_media_book
      ON book_submission_media(shop_id, book_id, created_at, media_id);
    CREATE TABLE IF NOT EXISTS shop_catalog_seed_state (
      shop_id TEXT PRIMARY KEY REFERENCES seller_shops(id) ON DELETE CASCADE,
      seeded_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS seller_shop_data (
      shop_id TEXT PRIMARY KEY REFERENCES seller_shops(id) ON DELETE CASCADE,
      profile_json TEXT NOT NULL,
      activities_json TEXT NOT NULL,
      transactions_json TEXT NOT NULL,
      history_usage_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS seller_shop_imports (
      shop_id TEXT PRIMARY KEY REFERENCES seller_shops(id) ON DELETE CASCADE,
      imported_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS pending_logins_expiry ON pending_logins(expires_at);
    CREATE INDEX IF NOT EXISTS challenges_expiry ON wallet_challenges(expires_at);
    CREATE INDEX IF NOT EXISTS sessions_expiry ON seller_sessions(expires_at);
    CREATE INDEX IF NOT EXISTS wallet_change_expiry ON wallet_change_intents(expires_at);
    CREATE INDEX IF NOT EXISTS buyer_sessions_expiry ON buyer_sessions(expires_at);
    CREATE INDEX IF NOT EXISTS buyer_orders_email_created ON buyer_orders(buyer_email, created_at DESC);
    CREATE INDEX IF NOT EXISTS mao_conversations_buyer_updated
      ON mao_conversations(buyer_email, updated_at DESC);
    CREATE INDEX IF NOT EXISTS mao_messages_conversation_created
      ON mao_messages(conversation_id, created_at, message_id);
    CREATE INDEX IF NOT EXISTS buyer_order_status_events_order_created
      ON buyer_order_status_events(order_id, created_at, id);
    CREATE INDEX IF NOT EXISTS admin_sessions_expiry ON admin_sessions(expires_at);
    CREATE INDEX IF NOT EXISTS admin_audit_events_created ON admin_audit_events(created_at DESC);
  `);
  const buyerAccountColumns = database.prepare('PRAGMA table_info(buyer_accounts)').all();
  if (!buyerAccountColumns.some((column) => column.name === 'account_status')) {
    database.exec(
      "ALTER TABLE buyer_accounts ADD COLUMN account_status TEXT NOT NULL DEFAULT 'active'",
    );
  }
  const accountColumns = database.prepare('PRAGMA table_info(seller_accounts)').all();
  if (!accountColumns.some((column) => column.name === 'shop_id')) {
    database.exec(
      "ALTER TABLE seller_accounts ADD COLUMN shop_id TEXT NOT NULL DEFAULT 'simpul-aksara'",
    );
  }
  if (!accountColumns.some((column) => column.name === 'account_status')) {
    database.exec(
      "ALTER TABLE seller_accounts ADD COLUMN account_status TEXT NOT NULL DEFAULT 'active'",
    );
  }
  const buyerOrderColumns = database.prepare('PRAGMA table_info(buyer_orders)').all();
  for (const [name, definition] of [
    ['shipping_city', "TEXT NOT NULL DEFAULT ''"],
    ['shipping_district', "TEXT NOT NULL DEFAULT ''"],
    ['shipping_postal_code', "TEXT NOT NULL DEFAULT ''"],
    ['order_note', "TEXT NOT NULL DEFAULT ''"],
    ['status', "TEXT NOT NULL DEFAULT ''"],
    ['rejection_reason', "TEXT NOT NULL DEFAULT ''"],
    ['status_updated_at', 'INTEGER NOT NULL DEFAULT 0'],
  ]) {
    if (!buyerOrderColumns.some((column) => column.name === name)) {
      database.exec(`ALTER TABLE buyer_orders ADD COLUMN ${name} ${definition}`);
    }
  }
  const shopBookColumns = database.prepare('PRAGMA table_info(shop_books)').all();
  for (const [name, definition] of [
    ['approval_status', "TEXT NOT NULL DEFAULT 'approved'"],
    ['submitted_by', 'TEXT'],
    ['submitted_at', 'INTEGER'],
    ['processed_by', 'TEXT'],
    ['processed_at', 'INTEGER'],
    ['rejection_reason', "TEXT NOT NULL DEFAULT ''"],
  ]) {
    if (!shopBookColumns.some((column) => column.name === name)) {
      database.exec(`ALTER TABLE shop_books ADD COLUMN ${name} ${definition}`);
    }
  }
  database.exec(`
    CREATE INDEX IF NOT EXISTS shop_books_approval_status
    ON shop_books(approval_status, submitted_at DESC)
  `);
  const now = Date.now();
  database.prepare(`
    UPDATE buyer_orders
    SET status = CASE
          WHEN is_demo = 1 OR EXISTS (
            SELECT 1 FROM buyer_order_sellers s
            WHERE s.order_id = buyer_orders.order_id
              AND LOWER(s.shipping_status) IN ('terkirim', 'delivered', 'completed', 'selesai')
          ) THEN 'delivered'
          WHEN EXISTS (
            SELECT 1 FROM buyer_order_sellers s
            WHERE s.order_id = buyer_orders.order_id
              AND LOWER(s.shipping_status) IN ('sedang dikirim', 'shipped', 'in transit', 'dikirim')
          ) THEN 'shipping'
          WHEN EXISTS (
            SELECT 1 FROM buyer_order_sellers s
            WHERE s.order_id = buyer_orders.order_id
              AND LOWER(s.processing_status) IN ('diproses', 'processing', 'packed', 'dikemas', 'selesai')
          ) THEN 'packing'
          ELSE 'pending'
        END,
        status_updated_at = ?
    WHERE status = ''
  `).run(now);
  database.prepare(`
    INSERT INTO buyer_order_status_events (order_id, status, actor_role, note, created_at)
    SELECT order_id, status, 'system',
           'Status yang sudah ada dipertahankan; riwayat transisi sebelumnya belum tercatat.',
           ?
    FROM buyer_orders o
    WHERE NOT EXISTS (
      SELECT 1 FROM buyer_order_status_events e WHERE e.order_id = o.order_id
    )
  `).run(now);
  for (const shop of INITIAL_SHOPS) {
    database.prepare(`
      INSERT OR IGNORE INTO seller_shops (id, name, location)
      VALUES (?, ?, ?)
    `).run(shop.id, shop.name, shop.location);
    database.prepare(`
      INSERT OR IGNORE INTO seller_shop_data (
        shop_id, profile_json, activities_json, transactions_json,
        history_usage_json, updated_at
      ) VALUES (?, ?, '[]', '[]', '[]', ?)
    `).run(shop.id, JSON.stringify(INITIAL_SHOP_PROFILES[shop.id]), now);
  }
  database.prepare(`
    INSERT OR IGNORE INTO seller_wallet_bindings (email, wallet_address, created_at)
    SELECT email, wallet_address, created_at
    FROM seller_accounts
    WHERE wallet_address IS NOT NULL AND wallet_address <> ''
  `).run();
  seedShopBooks(database, now);
  for (const shop of INITIAL_SHOPS.slice(1)) {
    database.prepare(`
      INSERT OR IGNORE INTO seller_shop_imports (shop_id, imported_at)
      VALUES (?, ?)
    `).run(shop.id, now);
  }
  if (databasePath !== ':memory:' && process.platform !== 'win32') {
    chmodSync(databasePath, 0o600);
  }
  return database;
}

function addServerBookHashes(book, timestamp) {
  const copies = Array.isArray(book.copies)
    ? book.copies
    : book.digitalId
      ? [{
        digitalId: book.digitalId,
        blockchainStatus: book.blockchainStatus || 'Belum terintegrasi',
        transactionSignature: book.transactionSignature || '',
        ownershipHistory: book.ownershipHistory || [],
      }]
      : [];
  const hashedCopies = copies.map((copy) => {
    const hashPayload = JSON.stringify({
      digitalId: copy.digitalId || '',
      title: book.title || '',
      author: book.author || '',
      publisher: book.publisher || '',
      year: Number(book.year) || 0,
      category: book.category || '',
      description: book.description || '',
      condition: book.condition || '',
      price: Number(book.price) || 0,
    });
    if (copy.hash && copy.hashPayload === hashPayload) return copy;
    return {
      ...copy,
      hash: createHash('sha256').update(hashPayload).digest('hex'),
      hashPayload,
      hashVersion: (Number(copy.hashVersion) || 0) + 1,
      hashUpdatedAt: new Date(timestamp).toISOString(),
      hashHistory: Array.isArray(copy.hashHistory) ? copy.hashHistory : [],
    };
  });
  return {
    ...book,
    copies: hashedCopies,
    digitalId: hashedCopies[0]?.digitalId || '',
  };
}

function seedShopBooks(database, timestamp) {
  const insertBook = database.prepare(`
    INSERT OR IGNORE INTO shop_books (
      shop_id, book_id, book_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?)
  `);
  for (const shop of INITIAL_SHOPS) {
    const seeded = database.prepare(
      'SELECT shop_id FROM shop_catalog_seed_state WHERE shop_id = ?',
    ).get(shop.id);
    if (seeded) continue;
    for (const sourceBook of INITIAL_CATALOG_BOOKS.filter((book) => book.shopId === shop.id)) {
      const book = addServerBookHashes({
        ...sourceBook,
        shopId: shop.id,
        business: shop.name,
        businessLocation: shop.location,
      }, timestamp);
      insertBook.run(shop.id, book.id, JSON.stringify(book), timestamp, timestamp);
    }
    database.prepare(`
      INSERT INTO shop_catalog_seed_state (shop_id, seeded_at)
      VALUES (?, ?)
    `).run(shop.id, timestamp);
  }
}

function verifyProof(publicKeyValue, message, signatureValue) {
  const rawPublicKey = decodeBase58(publicKeyValue);
  if (!rawPublicKey || typeof message !== 'string' || typeof signatureValue !== 'string') {
    return false;
  }
  const signature = Buffer.from(signatureValue, 'base64');
  if (signature.length !== 64 || signature.toString('base64') !== signatureValue) {
    return false;
  }
  try {
    const publicKey = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, rawPublicKey]),
      format: 'der',
      type: 'spki',
    });
    return verifySignature(null, Buffer.from(message, 'utf8'), publicKey, signature);
  } catch {
    return false;
  }
}

function responseError(response, request, config, status, code, message) {
  sendJson(response, status, { code, message }, request, config);
}

function withoutBookHashes(value) {
  if (Array.isArray(value)) return value.map(withoutBookHashes);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !/hash/i.test(key))
      .map(([key, entry]) => [key, withoutBookHashes(entry)]),
  );
}

function readCatalog(database, searchParams = new URLSearchParams()) {
  const shops = database.prepare(
    'SELECT id, name, location FROM seller_shops ORDER BY id',
  ).all();
  const allBooks = database.prepare(
    `SELECT book_json FROM shop_books
     WHERE approval_status = 'approved'
     ORDER BY shop_id, book_id`,
  ).all().map((row) => withoutBookHashes(JSON.parse(row.book_json)));
  const normalized = (value) => String(value || '').trim().toLocaleLowerCase('id-ID');
  const query = normalized(searchParams.get('q'));
  const category = normalized(searchParams.get('category'));
  const shopId = normalized(searchParams.get('shopId'));
  const condition = normalized(searchParams.get('condition'));
  const parsePrice = (key) => {
    const raw = searchParams.get(key);
    if (raw === null || raw.trim() === '') return null;
    const price = Number(raw);
    if (!Number.isFinite(price) || price < 0) {
      const error = new Error(`Filter ${key} harus berupa angka nol atau lebih.`);
      error.status = 400;
      throw error;
    }
    return price;
  };
  const minPrice = parsePrice('minPrice');
  const maxPrice = parsePrice('maxPrice');
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    const error = new Error('Harga minimum tidak boleh melebihi harga maksimum.');
    error.status = 400;
    throw error;
  }
  const books = allBooks.filter((book) => (
    !book.archived
    && book.isPublic !== false
    && book.status === 'available'
    && Number(book.stock) > 0
    && (!query || `${book.title || ''} ${book.author || ''}`.toLocaleLowerCase('id-ID').includes(query))
    && (!category || normalized(book.category) === category)
    && (!shopId || normalized(book.shopId) === shopId)
    && (!condition || normalized(book.condition) === condition)
    && (minPrice === null || Number(book.price) >= minPrice)
    && (maxPrice === null || Number(book.price) <= maxPrice)
  ));
  return { shops, books: sortPublicBooks(books) };
}

function findPublicBook(database, bookId) {
  const { books } = readCatalog(database);
  return books.find((book) => (
    book.id === bookId
    || book.digitalId === bookId
    || (book.copies || []).some((copy) => copy.digitalId === bookId)
  ));
}

function readShopState(database, shopId) {
  const shop = database.prepare(
    'SELECT id, name, location FROM seller_shops WHERE id = ?',
  ).get(shopId);
  const state = database.prepare(`
    SELECT profile_json, activities_json, transactions_json, history_usage_json
    FROM seller_shop_data
    WHERE shop_id = ?
  `).get(shopId);
  if (!shop || !state) throw new Error('Data toko tidak ditemukan.');
  const books = database.prepare(
    `SELECT book_json, approval_status, submitted_by, submitted_at, processed_at, rejection_reason
     FROM shop_books WHERE shop_id = ? ORDER BY book_id`,
  ).all(shopId).map((row) => ({
    ...JSON.parse(row.book_json),
    approvalStatus: row.approval_status,
    submittedBy: row.submitted_by,
    submittedAt: row.submitted_at ? new Date(row.submitted_at).toISOString() : null,
    processedAt: row.processed_at ? new Date(row.processed_at).toISOString() : null,
    rejectionReason: row.rejection_reason,
  }));
  const imported = database.prepare(
    'SELECT shop_id FROM seller_shop_imports WHERE shop_id = ?',
  ).get(shopId);
  const transactions = JSON.parse(state.transactions_json);
  return {
    shopId,
    shop,
    books,
    profile: JSON.parse(state.profile_json),
    activities: JSON.parse(state.activities_json),
    transactions: shopId === 'simpul-aksara'
      ? transactions
      : transactions.filter((transaction) => !transaction?.buyerOrderId),
    usedHistoryHashes: JSON.parse(state.history_usage_json),
    legacyImportPending: shopId === 'simpul-aksara' && !imported,
  };
}

const BOOK_APPROVAL_FIELDS = [
  'approvalStatus',
  'submittedBy',
  'submittedAt',
  'processedBy',
  'processedAt',
  'rejectionReason',
  '_approval',
];

function withoutApprovalMetadata(book) {
  const content = { ...book };
  for (const field of BOOK_APPROVAL_FIELDS) delete content[field];
  return content;
}

function bookReviewFingerprint(book) {
  return JSON.stringify({
    title: book.title || '',
    author: book.author || '',
    publisher: book.publisher || '',
    year: Number(book.year) || 0,
    category: book.category || '',
    description: book.description || '',
    condition: book.condition || '',
    price: Number(book.price) || 0,
    stock: Number(book.stock) || 0,
    coverData: book.coverData || '',
    coverVariant: Number(book.coverVariant) || 0,
    copies: (Array.isArray(book.copies) ? book.copies : []).map((copy) => ({
      digitalId: copy.digitalId || '',
      ownershipHistory: copy.ownershipHistory || [],
    })),
  });
}

function validateBookSubmission(book, timestamp) {
  const currentYear = new Date(timestamp).getFullYear();
  const valid = (
    typeof book.title === 'string'
    && book.title.trim().length > 0
    && book.title.trim().length <= 120
    && typeof book.author === 'string'
    && book.author.trim().length > 0
    && book.author.trim().length <= 100
    && typeof book.publisher === 'string'
    && book.publisher.trim().length > 0
    && book.publisher.trim().length <= 100
    && Number.isInteger(Number(book.year))
    && Number(book.year) >= 1
    && Number(book.year) <= currentYear
    && BOOK_CATEGORIES.includes(book.category)
    && typeof book.description === 'string'
    && book.description.trim().length > 0
    && book.description.trim().length <= 700
    && ['Baik', 'Sangat baik', 'Cukup'].includes(book.condition)
    && Number.isSafeInteger(Number(book.price))
    && Number(book.price) > 0
    && Number.isInteger(Number(book.stock))
    && Number(book.stock) > 0
    && Number(book.stock) <= 10000
  );
  if (!valid) {
    const error = new Error('Lengkapi judul, penulis, penerbit, tahun, kategori, deskripsi, kondisi, harga, dan stok buku dengan nilai yang valid.');
    error.status = 400;
    throw error;
  }
}

function normalizeShopState(body, shop, timestamp, database, submitterEmail = null) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    const error = new Error('Data toko harus berupa objek JSON.');
    error.status = 400;
    throw error;
  }
  if (!Array.isArray(body.books) || body.books.length > 500) {
    const error = new Error('Daftar buku toko tidak valid.');
    error.status = 400;
    throw error;
  }
  const sourceProfile = body.profile && typeof body.profile === 'object'
    && !Array.isArray(body.profile)
    ? body.profile
    : null;
  if (!sourceProfile) {
    const error = new Error('Profil toko tidak valid.');
    error.status = 400;
    throw error;
  }
  if (
    (body.activities !== undefined && !Array.isArray(body.activities))
    || (body.transactions !== undefined && !Array.isArray(body.transactions))
    || (body.usedHistoryHashes !== undefined
      && (!Array.isArray(body.usedHistoryHashes)
        || !body.usedHistoryHashes.every((hash) => typeof hash === 'string')))
  ) {
    const error = new Error('Riwayat toko tidak valid.');
    error.status = 400;
    throw error;
  }
  if (
    (body.activities?.length || 0) > 200
    || (body.transactions?.length || 0) > 1000
    || (body.usedHistoryHashes?.length || 0) > 1000
  ) {
    const error = new Error('Riwayat toko melebihi batas penyimpanan.');
    error.status = 413;
    throw error;
  }
  const profile = {
    ...sourceProfile,
    name: shop.name,
    location: shop.location,
  };
  const seenBookIds = new Set();
  const books = body.books.map((book) => {
    if (
      !book
      || typeof book !== 'object'
      || Array.isArray(book)
      || typeof book.id !== 'string'
      || !book.id.trim()
      || book.id.length > 128
      || seenBookIds.has(book.id)
    ) {
      const error = new Error('Setiap buku harus memiliki ID toko yang unik.');
      error.status = 400;
      throw error;
    }
    if (book.shopId && book.shopId !== shop.id) {
      const error = new Error('Buku tidak dapat disimpan ke toko lain.');
      error.status = 403;
      throw error;
    }
    const otherShopBook = database.prepare(`
      SELECT shop_id FROM shop_books WHERE book_id = ? AND shop_id <> ?
    `).get(book.id, shop.id);
    if (otherShopBook) {
      const error = new Error('ID buku sudah digunakan oleh toko lain.');
      error.status = 409;
      throw error;
    }
    seenBookIds.add(book.id);
    return {
      ...withoutApprovalMetadata(book),
      shopId: shop.id,
      business: shop.name,
      businessLocation: shop.location,
    };
  });
  const activities = body.activities || [];
  const transactions = body.transactions || [];
  const usedHistoryHashes = body.usedHistoryHashes || [];
  const serializedBooks = books.map((book) => {
    const storedBook = addServerBookHashes(book, timestamp);
    const existing = database.prepare(`
      SELECT book_json, approval_status, submitted_by, submitted_at,
             processed_by, processed_at, rejection_reason
      FROM shop_books WHERE shop_id = ? AND book_id = ?
    `).get(shop.id, book.id);
    let approval = {
      approvalStatus: 'approved',
      submittedBy: null,
      submittedAt: null,
      processedBy: null,
      processedAt: null,
      rejectionReason: '',
    };

    if (existing) {
      approval = {
        approvalStatus: existing.approval_status,
        submittedBy: existing.submitted_by,
        submittedAt: existing.submitted_at,
        processedBy: existing.processed_by,
        processedAt: existing.processed_at,
        rejectionReason: existing.rejection_reason,
      };
      const previousBook = JSON.parse(existing.book_json);
      const contentChanged = bookReviewFingerprint(previousBook)
        !== bookReviewFingerprint(storedBook);
      if (submitterEmail && contentChanged) validateBookSubmission(storedBook, timestamp);
      if (
        submitterEmail
        && contentChanged
        && ['approved', 'rejected'].includes(existing.approval_status)
      ) {
        approval = {
          approvalStatus: 'pending',
          submittedBy: submitterEmail,
          submittedAt: timestamp,
          processedBy: null,
          processedAt: null,
          rejectionReason: '',
        };
      }
    } else if (submitterEmail) {
      validateBookSubmission(storedBook, timestamp);
      approval = {
        approvalStatus: 'pending',
        submittedBy: submitterEmail,
        submittedAt: timestamp,
        processedBy: null,
        processedAt: null,
        rejectionReason: '',
      };
    }

    return {
      ...storedBook,
      shopId: shop.id,
      business: shop.name,
      businessLocation: shop.location,
      _approval: approval,
    };
  });
  const state = {
    books: serializedBooks,
    profile,
    activities,
    transactions,
    usedHistoryHashes,
  };
  if (Buffer.byteLength(JSON.stringify(state), 'utf8') > CATALOG_BODY_LIMIT) {
    const error = new Error('Data katalog terlalu besar untuk disimpan.');
    error.status = 413;
    throw error;
  }
  return state;
}

function isValidBookMediaSignature(data, contentType) {
  if (contentType === 'image/jpeg') {
    return data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  }
  if (contentType === 'image/png') {
    return data.length >= 8
      && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (contentType === 'image/webp') {
    return data.length >= 12
      && data.toString('ascii', 0, 4) === 'RIFF'
      && data.toString('ascii', 8, 12) === 'WEBP';
  }
  if (contentType === 'video/mp4') {
    return data.length >= 12 && data.toString('ascii', 4, 8) === 'ftyp';
  }
  if (contentType === 'video/webm') {
    return data.length >= 4
      && data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  }
  return false;
}

function normalizeIncomingBookDocuments(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || !Array.isArray(value.files) || !Array.isArray(value.removeIds)) {
    const error = new Error('Daftar file dan penghapusan dokumentasi tidak valid.');
    error.status = 400;
    throw error;
  }
  const files = value.files;
  const removeIds = value.removeIds;
  if (files.length > BOOK_IMAGES_MAX_COUNT + 1 || removeIds.length > BOOK_IMAGES_MAX_COUNT + 1) {
    const error = new Error('Unggah maksimal 10 foto dan 1 video dokumentasi.');
    error.status = 400;
    throw error;
  }

  const normalizedFiles = files.map((file) => {
    if (!file || typeof file !== 'object' || Array.isArray(file)
      || !BOOK_DOCUMENT_KINDS.has(file.kind)
      || typeof file.fileName !== 'string'
      || !file.fileName.trim()
      || file.fileName.length > 180
      || /[\u0000-\u001f\u007f]/.test(file.fileName)
      || typeof file.contentType !== 'string'
      || typeof file.dataBase64 !== 'string') {
      const error = new Error('Data file dokumentasi tidak valid.');
      error.status = 400;
      throw error;
    }

    const isVideo = file.kind === 'video';
    const allowedTypes = isVideo ? BOOK_VIDEO_MIME_TYPES : BOOK_IMAGE_MIME_TYPES;
    const maxBytes = isVideo ? BOOK_VIDEO_MAX_BYTES : BOOK_IMAGE_MAX_BYTES;
    if (!allowedTypes.has(file.contentType)) {
      const error = new Error(isVideo
        ? 'Format video harus MP4 atau WebM.'
        : 'Format foto harus JPEG, PNG, atau WebP.');
      error.status = 400;
      throw error;
    }
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(file.dataBase64)
      || file.dataBase64.length > Math.ceil(maxBytes / 3) * 4) {
      const error = new Error('Isi file dokumentasi tidak valid atau terlalu besar.');
      error.status = 400;
      throw error;
    }

    const data = Buffer.from(file.dataBase64, 'base64');
    if (!data.length
      || data.length > maxBytes
      || data.toString('base64') !== file.dataBase64
      || !isValidBookMediaSignature(data, file.contentType)) {
      const error = new Error('Isi file tidak sesuai format atau batas ukuran.');
      error.status = 400;
      throw error;
    }

    return {
      mediaId: randomUUID(),
      kind: file.kind,
      fileName: file.fileName.trim(),
      contentType: file.contentType,
      data,
    };
  });

  const normalizedRemoveIds = removeIds.map((mediaId) => {
    if (typeof mediaId !== 'string' || !/^[0-9a-f-]{36}$/i.test(mediaId)) {
      const error = new Error('Dokumentasi yang akan dihapus tidak valid.');
      error.status = 400;
      throw error;
    }
    return mediaId;
  });
  if (new Set(normalizedRemoveIds).size !== normalizedRemoveIds.length) {
    const error = new Error('Dokumentasi yang akan dihapus tidak boleh berulang.');
    error.status = 400;
    throw error;
  }

  return { files: normalizedFiles, removeIds: normalizedRemoveIds };
}

function readBookSubmissionMedia(database, shopId, bookId) {
  return database.prepare(`
    SELECT media_id, kind, file_name, content_type, byte_size, data, created_at
    FROM book_submission_media
    WHERE shop_id = ? AND book_id = ?
    ORDER BY created_at, media_id
  `).all(shopId, bookId).map((row) => ({
    id: row.media_id,
    kind: row.kind,
    fileName: row.file_name,
    contentType: row.content_type,
    sizeBytes: row.byte_size,
    uploadedAt: row.created_at,
    dataUrl: `data:${row.content_type};base64,${Buffer.from(row.data).toString('base64')}`,
  }));
}

function persistShopSubmission(database, shopId, state, timestamp, bookId, documents) {
  database.exec('BEGIN IMMEDIATE');
  try {
    writeShopState(database, shopId, state, timestamp);
    const existing = database.prepare(`
      SELECT media_id FROM book_submission_media WHERE shop_id = ? AND book_id = ?
    `).all(shopId, bookId).map((row) => row.media_id);
    if (documents.removeIds.some((mediaId) => !existing.includes(mediaId))) {
      const error = new Error('Dokumentasi tidak ditemukan pada pengajuan buku ini.');
      error.status = 404;
      throw error;
    }
    if (documents.removeIds.length) {
      const removeMedia = database.prepare(`
        DELETE FROM book_submission_media
        WHERE shop_id = ? AND book_id = ? AND media_id = ?
      `);
      for (const mediaId of documents.removeIds) removeMedia.run(shopId, bookId, mediaId);
    }
    const insertMedia = database.prepare(`
      INSERT INTO book_submission_media (
        shop_id, book_id, media_id, kind, file_name, content_type, byte_size, data, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const file of documents.files) {
      insertMedia.run(
        shopId,
        bookId,
        file.mediaId,
        file.kind,
        file.fileName,
        file.contentType,
        file.data.length,
        file.data,
        timestamp,
      );
    }

    const book = state.books.find((candidate) => candidate.id === bookId);
    if (!book) {
      const error = new Error('Buku pengajuan tidak ditemukan.');
      error.status = 400;
      throw error;
    }
    if (book._approval?.approvalStatus === 'pending') {
      const media = database.prepare(`
        SELECT kind, byte_size FROM book_submission_media WHERE shop_id = ? AND book_id = ?
      `).all(shopId, bookId);
      if (!media.some((item) => item.kind === 'cover_front')) {
        const error = new Error('Foto cover depan wajib diunggah sebelum pengajuan dikirim.');
        error.status = 400;
        throw error;
      }
      if (media.filter((item) => item.kind !== 'video').length > BOOK_IMAGES_MAX_COUNT
        || media.filter((item) => item.kind === 'video').length > 1
        || media.reduce((total, item) => total + item.byte_size, 0) > BOOK_DOCUMENTS_MAX_BYTES) {
        const error = new Error('Jumlah atau ukuran dokumentasi melebihi batas.');
        error.status = 400;
        throw error;
      }
    }

    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function ensureSubmittedBooksHaveCover(database, shopId, state, timestamp) {
  const submittedBooks = state.books.filter((book) => (
    book._approval?.approvalStatus === 'pending'
    && book._approval.submittedAt === timestamp
  ));
  for (const book of submittedBooks) {
    const hasFrontCover = database.prepare(`
      SELECT 1 FROM book_submission_media
      WHERE shop_id = ? AND book_id = ? AND kind = 'cover_front'
      LIMIT 1
    `).get(shopId, book.id);
    if (!hasFrontCover) {
      const error = new Error('Foto cover depan wajib diunggah sebelum pengajuan dikirim.');
      error.status = 400;
      throw error;
    }
  }
}

function writeShopState(database, shopId, state, timestamp) {
  const bookIds = new Set(state.books.map((book) => book.id));
  for (const row of database.prepare(
    'SELECT book_id FROM shop_books WHERE shop_id = ?',
  ).all(shopId)) {
    if (!bookIds.has(row.book_id)) {
      database.prepare('DELETE FROM shop_books WHERE shop_id = ? AND book_id = ?')
        .run(shopId, row.book_id);
    }
  }
  const insertBook = database.prepare(`
    INSERT INTO shop_books (
      shop_id, book_id, book_json, created_at, updated_at,
      approval_status, submitted_by, submitted_at, processed_by,
      processed_at, rejection_reason
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(shop_id, book_id) DO UPDATE SET
      book_json = excluded.book_json,
      updated_at = excluded.updated_at,
      approval_status = excluded.approval_status,
      submitted_by = excluded.submitted_by,
      submitted_at = excluded.submitted_at,
      processed_by = excluded.processed_by,
      processed_at = excluded.processed_at,
      rejection_reason = excluded.rejection_reason
  `);
  for (const book of state.books) {
    const approval = book._approval || {
      approvalStatus: 'approved',
      submittedBy: null,
      submittedAt: null,
      processedBy: null,
      processedAt: null,
      rejectionReason: '',
    };
    insertBook.run(
      shopId,
      book.id,
      JSON.stringify(withoutApprovalMetadata(book)),
      timestamp,
      timestamp,
      approval.approvalStatus,
      approval.submittedBy,
      approval.submittedAt,
      approval.processedBy,
      approval.processedAt,
      approval.rejectionReason,
    );
  }
  database.prepare(`
    UPDATE seller_shop_data
    SET profile_json = ?, activities_json = ?, transactions_json = ?,
        history_usage_json = ?, updated_at = ?
    WHERE shop_id = ?
  `).run(
    JSON.stringify(state.profile),
    JSON.stringify(state.activities),
    JSON.stringify(state.transactions),
    JSON.stringify(state.usedHistoryHashes),
    timestamp,
    shopId,
  );
}

function persistShopState(database, shopId, state, timestamp) {
  database.exec('BEGIN IMMEDIATE');
  try {
    writeShopState(database, shopId, state, timestamp);
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function completeShopImport(database, shopId, state, timestamp) {
  database.exec('BEGIN IMMEDIATE');
  try {
    const imported = database.prepare(
      'SELECT shop_id FROM seller_shop_imports WHERE shop_id = ?',
    ).get(shopId);
    if (imported) {
      const error = new Error('Migrasi data lama sudah pernah diselesaikan.');
      error.status = 409;
      throw error;
    }
    if (state) writeShopState(database, shopId, state, timestamp);
    database.prepare(`
      INSERT INTO seller_shop_imports (shop_id, imported_at)
      VALUES (?, ?)
    `).run(shopId, timestamp);
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function readLegacyBookCopyIds(database, bookId) {
  const rows = database.prepare(`
    SELECT i.item_json
    FROM buyer_order_items i
    LEFT JOIN book_ownership_events e
      ON e.order_id = i.order_id AND e.order_item_id = i.id
    JOIN buyer_orders o ON o.order_id = i.order_id
    WHERE i.book_id = ? AND e.event_id IS NULL AND o.is_demo = 0
  `).all(bookId);
  const copyIds = new Set();
  for (const row of rows) {
    const snapshot = JSON.parse(row.item_json);
    const copies = Array.isArray(snapshot.purchasedCopies)
      ? snapshot.purchasedCopies
      : Array.isArray(snapshot.copies)
        ? snapshot.copies
        : [];
    for (const copy of copies) {
      if (typeof copy.digitalId === 'string' && copy.digitalId.trim()) {
        copyIds.add(copy.digitalId);
      }
    }
  }
  return copyIds;
}

function readPurchasableBookCopies(database, book, quantity) {
  const copies = Array.isArray(book.copies) ? book.copies : [];
  if (copies.length !== Number(book.stock)) return [];

  const unavailableIds = readLegacyBookCopyIds(database, book.id);
  const reservations = database.prepare(`
    SELECT digital_id FROM book_ownership_events
    WHERE book_id = ? AND status = 'reserved' AND digital_id <> ''
  `).all(book.id);
  for (const reservation of reservations) unavailableIds.add(reservation.digital_id);

  const candidates = [];
  for (const copy of copies) {
    if (
      typeof copy.digitalId !== 'string'
      || !copy.digitalId.trim()
      || typeof copy.hash !== 'string'
      || !copy.hash.trim()
      || unavailableIds.has(copy.digitalId)
    ) continue;
    unavailableIds.add(copy.digitalId);
    candidates.push(copy);
  }
  return candidates.length >= quantity ? candidates.slice(0, quantity) : [];
}

function readBookOwnershipEvents(database, orderId, orderItemId, email) {
  const rows = database.prepare(`
    SELECT event_id, book_id, digital_id, buyer_name_snapshot, transaction_id,
           hash, quantity, status, created_at, acquired_at
    FROM book_ownership_events
    WHERE order_id = ? AND order_item_id = ? AND buyer_email = ?
    ORDER BY event_id
  `).all(orderId, orderItemId, email);
  const readPreviousOwners = database.prepare(`
    SELECT acquired_at
    FROM book_ownership_events
    WHERE book_id = ? AND digital_id = ? AND status = 'completed'
      AND acquired_at IS NOT NULL
      AND (acquired_at < ? OR (acquired_at = ? AND event_id < ?))
    ORDER BY acquired_at, event_id
  `);
  const readLatestOwner = database.prepare(`
    SELECT event_id FROM book_ownership_events
    WHERE book_id = ? AND digital_id = ? AND status = 'completed'
    ORDER BY acquired_at DESC, event_id DESC LIMIT 1
  `);
  return rows.map((event) => {
    const hasIdentity = Boolean(event.digital_id);
    const previousOwners = hasIdentity && event.status === 'completed'
      ? readPreviousOwners.all(
        event.book_id,
        event.digital_id,
        event.acquired_at,
        event.acquired_at,
        event.event_id,
      ).map((previous, index) => ({
        label: `Pemilik sebelumnya ${index + 1}`,
        acquiredAt: new Date(previous.acquired_at).toISOString(),
      }))
      : [];
    const latestOwner = hasIdentity && event.status === 'completed'
      ? readLatestOwner.get(event.book_id, event.digital_id)
      : null;
    return {
      digitalId: hasIdentity ? event.digital_id : null,
      hash: event.hash || null,
      quantity: event.quantity,
      status: event.status,
      buyerName: event.status === 'completed' ? event.buyer_name_snapshot : '',
      transactionId: event.transaction_id,
      purchasedAt: event.acquired_at
        ? new Date(event.acquired_at).toISOString()
        : null,
      identityTracked: hasIdentity,
      isCurrentOwner: latestOwner ? latestOwner.event_id === event.event_id : null,
      previousOwners,
      createdAt: new Date(event.created_at).toISOString(),
    };
  });
}

function readBuyerOrders(database, email) {
  const rows = database.prepare(`
    SELECT order_id, recipient_name, recipient_phone, shipping_address,
           shipping_city, shipping_district, shipping_postal_code, order_note,
           payment_method, payment_status, total, is_demo, created_at, status,
           rejection_reason, status_updated_at
    FROM buyer_orders
    WHERE buyer_email = ?
    ORDER BY created_at DESC, order_id DESC
  `).all(email);
  const readItems = database.prepare(`
    SELECT id, book_id, shop_id, item_json, unit_price, quantity
    FROM buyer_order_items
    WHERE order_id = ?
    ORDER BY id
  `);
  const readSellers = database.prepare(`
    SELECT shop_id, transaction_id, processing_status, shipping_status, tracking_code
    FROM buyer_order_sellers
    WHERE order_id = ?
    ORDER BY shop_id
  `);
  const readHistory = database.prepare(`
    SELECT status, actor_role, note, created_at
    FROM buyer_order_status_events
    WHERE order_id = ?
    ORDER BY created_at, id
  `);
  return rows.map((order) => {
    const sellers = readSellers.all(order.order_id);
    const items = readItems.all(order.order_id).map((item) => {
      const snapshot = JSON.parse(item.item_json);
      const seller = sellers.find((entry) => entry.shop_id === item.shop_id);
      return {
        ...(order.is_demo === 1 ? withoutBookHashes(snapshot) : snapshot),
        orderItemId: item.id,
        bookId: item.book_id,
        shopId: item.shop_id,
        price: item.unit_price,
        quantity: item.quantity,
        transactionId: seller?.transaction_id || null,
        ownership: order.is_demo === 1
          ? []
          : readBookOwnershipEvents(database, order.order_id, item.id, email),
      };
    });
    const status = order.is_demo === 1 ? 'delivered' : order.status;
    return {
      ...order,
      status,
      statusLabel: ORDER_STATUS_LABELS[status] || 'Status belum tersedia',
      rejectionReason: order.rejection_reason,
      isDemo: order.is_demo === 1,
      createdAt: new Date(order.created_at).toISOString(),
      statusUpdatedAt: order.status_updated_at
        ? new Date(order.status_updated_at).toISOString()
        : null,
      items,
      sellers,
      processingStatus: ({
        pending: 'Menunggu konfirmasi Seller',
        accepted: 'Diterima Seller',
        rejected: 'Ditolak Seller',
        packing: 'Packing',
        shipping: 'Diproses',
        delivered: 'Selesai',
      })[status] || 'Status belum tersedia',
      shippingStatus: ({
        pending: 'Menunggu pengiriman',
        accepted: 'Menunggu pengiriman',
        rejected: 'Tidak dilanjutkan',
        packing: 'Menunggu pengiriman',
        shipping: 'Sedang dikirim',
        delivered: 'Terkirim',
      })[status] || 'Status belum tersedia',
      trackingCodes: sellers.map((seller) => seller.tracking_code).filter(Boolean),
      statusHistory: readHistory.all(order.order_id).map((event) => ({
        status: event.status,
        statusLabel: ORDER_STATUS_LABELS[event.status] || 'Status belum tersedia',
        actorRole: event.actor_role,
        note: event.note,
        createdAt: new Date(event.created_at).toISOString(),
      })),
    };
  });
}

function readSellerOrders(database) {
  const rows = database.prepare(`
    SELECT order_id, recipient_name, recipient_phone, shipping_address,
           shipping_city, shipping_district, shipping_postal_code, order_note,
           payment_method, payment_status, total, created_at, status,
           rejection_reason, status_updated_at
    FROM buyer_orders
    WHERE is_demo = 0
    ORDER BY created_at DESC, order_id DESC
  `).all();
  const readItems = database.prepare(`
    SELECT book_id, shop_id, item_json, unit_price, quantity
    FROM buyer_order_items
    WHERE order_id = ?
    ORDER BY id
  `);
  const readSellers = database.prepare(`
    SELECT shop_id, tracking_code
    FROM buyer_order_sellers
    WHERE order_id = ?
    ORDER BY shop_id
  `);
  const readHistory = database.prepare(`
    SELECT status, actor_role, note, created_at
    FROM buyer_order_status_events
    WHERE order_id = ?
    ORDER BY created_at, id
  `);
  return rows.map((order) => ({
    orderId: order.order_id,
    recipientName: order.recipient_name,
    recipientPhone: order.recipient_phone,
    shippingAddress: order.shipping_address,
    shippingCity: order.shipping_city,
    shippingDistrict: order.shipping_district,
    shippingPostalCode: order.shipping_postal_code,
    orderNote: order.order_note,
    paymentMethod: order.payment_method,
    paymentStatus: order.payment_status,
    total: order.total,
    status: order.status,
    statusLabel: ORDER_STATUS_LABELS[order.status] || 'Status belum tersedia',
    rejectionReason: order.rejection_reason,
    createdAt: new Date(order.created_at).toISOString(),
    statusUpdatedAt: order.status_updated_at
      ? new Date(order.status_updated_at).toISOString()
      : null,
    items: readItems.all(order.order_id).map((item) => {
      const snapshot = JSON.parse(item.item_json);
      return {
        bookId: item.book_id,
        title: snapshot.title || item.book_id,
        author: snapshot.author || '',
        business: snapshot.business || '',
        shopId: item.shop_id,
        quantity: item.quantity,
        unitPrice: item.unit_price,
      };
    }),
    trackingCodes: readSellers.all(order.order_id).map((seller) => seller.tracking_code).filter(Boolean),
    statusHistory: readHistory.all(order.order_id).map((event) => ({
      status: event.status,
      statusLabel: ORDER_STATUS_LABELS[event.status] || 'Status belum tersedia',
      actorRole: event.actor_role,
      note: event.note,
      createdAt: new Date(event.created_at).toISOString(),
    })),
  }));
}

function readBuyerDashboard(database, session) {
  const profile = database.prepare(`
    SELECT phone, address FROM buyer_profiles WHERE email = ?
  `).get(session.email);
  const allBooks = new Map(database.prepare(`
    SELECT book_json FROM shop_books WHERE approval_status = 'approved'
  `).all()
    .map((row) => {
      const book = withoutBookHashes(JSON.parse(row.book_json));
      return [book.id, book];
    }));
  const wishlist = database.prepare(`
    SELECT book_id FROM buyer_wishlist WHERE email = ? ORDER BY created_at DESC
  `).all(session.email).map(({ book_id: bookId }) => ({
    bookId,
    book: allBooks.get(bookId) || null,
  })).filter((item) => item.book);
  const cart = database.prepare(`
    SELECT book_id, quantity FROM buyer_cart WHERE email = ? ORDER BY updated_at DESC
  `).all(session.email).map(({ book_id: bookId, quantity }) => ({
    bookId,
    quantity,
    book: allBooks.get(bookId) || null,
  })).filter((item) => item.book);
  return {
    profile: {
      displayName: session.display_name,
      email: session.email,
      phone: profile?.phone || '',
      address: profile?.address || '',
    },
    wishlist,
    cart,
    orders: readBuyerOrders(database, session.email),
  };
}

function readAdminDashboard(database) {
  const books = database.prepare(`
    SELECT shop_id, book_id, book_json, updated_at, approval_status,
           submitted_by, submitted_at, processed_by, processed_at, rejection_reason
    FROM shop_books
    ORDER BY updated_at DESC, book_id
  `).all().map((row) => {
    const book = withoutBookHashes(JSON.parse(row.book_json));
    const shop = database.prepare(
      'SELECT name, location FROM seller_shops WHERE id = ?',
    ).get(row.shop_id);
    return {
      ...book,
      shopId: row.shop_id,
      business: book.business || shop?.name || row.shop_id,
      businessLocation: book.businessLocation || shop?.location || '',
      updatedAt: new Date(row.updated_at).toISOString(),
      approvalStatus: row.approval_status,
      submittedBy: row.submitted_by,
      submittedAt: row.submitted_at ? new Date(row.submitted_at).toISOString() : null,
      processedBy: row.processed_by,
      processedAt: row.processed_at ? new Date(row.processed_at).toISOString() : null,
      rejectionReason: row.rejection_reason,
    };
  });
  const buyers = database.prepare(`
    SELECT a.email, a.display_name, a.created_at, a.account_status,
           p.phone, p.address,
           (SELECT COUNT(*) FROM buyer_orders o WHERE o.buyer_email = a.email AND o.is_demo = 0) AS order_count,
           (SELECT COUNT(*) FROM buyer_wishlist w WHERE w.email = a.email) AS wishlist_count
    FROM buyer_accounts a
    LEFT JOIN buyer_profiles p ON p.email = a.email
    ORDER BY a.created_at DESC, a.email
  `).all().map((buyer) => ({
    email: buyer.email,
    displayName: buyer.display_name,
    createdAt: new Date(buyer.created_at).toISOString(),
    status: buyer.account_status || 'active',
    phone: buyer.phone || '',
    address: buyer.address || '',
    orderCount: buyer.order_count,
    wishlistCount: buyer.wishlist_count,
  }));
  const sellers = database.prepare(`
    SELECT sh.id AS shop_id, sh.name, sh.location,
           a.email, a.created_at, a.account_status, wb.wallet_address
    FROM seller_shops sh
    LEFT JOIN seller_accounts a ON a.shop_id = sh.id
    LEFT JOIN seller_wallet_bindings wb ON wb.email = a.email
    ORDER BY sh.id, a.created_at
  `).all().map((seller) => ({
    email: seller.email,
    createdAt: seller.created_at ? new Date(seller.created_at).toISOString() : null,
    shopId: seller.shop_id,
    shopName: seller.name,
    location: seller.location,
    status: seller.account_status || 'display_only',
    active: seller.account_status === 'active',
    walletAddress: seller.wallet_address || '',
    recentActivities: seller.email ? database.prepare(`
      SELECT id, actor_email, action, entity_id, details_json, created_at
      FROM admin_audit_events
      WHERE actor_email = ? OR (entity_type = 'seller' AND entity_id = ?)
      ORDER BY created_at DESC, id DESC
      LIMIT 10
    `).all(seller.email, seller.email).map((event) => ({
      id: event.id,
      actor: event.actor_email,
      title: event.action,
      description: `${event.entity_id}${event.details_json && event.details_json !== '{}'
        ? ` · ${JSON.parse(event.details_json).message || ''}`
        : ''}`.trim(),
      createdAt: new Date(event.created_at).toISOString(),
    })) : [],
  }));
  const orderIds = database.prepare(`
    SELECT order_id, buyer_email
    FROM buyer_orders
    WHERE is_demo = 0
    ORDER BY created_at DESC, order_id DESC
  `).all();
  const buyerOrdersCache = new Map();
  const orders = orderIds.map((row) => {
    if (!buyerOrdersCache.has(row.buyer_email)) {
      buyerOrdersCache.set(row.buyer_email, readBuyerOrders(database, row.buyer_email));
    }
    const order = buyerOrdersCache.get(row.buyer_email).find(
      (item) => item.order_id === row.order_id,
    );
    if (!order) return null;
    const buyer = buyers.find((item) => item.email === row.buyer_email);
    return {
      ...order,
      items: order.items.map((item) => withoutBookHashes(item)),
      buyerEmail: row.buyer_email,
      buyerName: buyer?.displayName || row.buyer_email,
      recipientName: order.recipient_name,
      recipientPhone: order.recipient_phone,
      shippingAddress: order.shipping_address,
      shippingCity: order.shipping_city,
      shippingDistrict: order.shipping_district,
      shippingPostalCode: order.shipping_postal_code,
      orderNote: order.order_note,
      paymentMethod: order.payment_method,
      paymentStatus: order.payment_status,
    };
  }).filter(Boolean);
  const deliveredOrders = orders.filter((order) => order.status === 'delivered');
  const inProgressOrders = orders.filter((order) => (
    ['accepted', 'packing', 'shipping'].includes(order.status)
  ));
  const pendingOrders = orders.filter((order) => order.status === 'pending');
  const revenue = deliveredOrders.reduce((total, order) => total + Number(order.total || 0), 0);
  const soldBooks = deliveredOrders.reduce((total, order) => (
    total + order.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0)
  ), 0);
  const bestsellerCounts = new Map();
  for (const order of deliveredOrders) {
    for (const item of order.items) {
      const current = bestsellerCounts.get(item.bookId) || {
        bookId: item.bookId,
        title: item.title,
        quantity: 0,
      };
      current.quantity += Number(item.quantity || 0);
      bestsellerCounts.set(item.bookId, current);
    }
  }
  const activities = [];
  for (const event of database.prepare(`
    SELECT id, actor_email, action, entity_type, entity_id, details_json, created_at
    FROM admin_audit_events
    WHERE entity_type != 'order' AND action != 'Buyer terdaftar'
    ORDER BY created_at DESC, id DESC
    LIMIT 40
  `).all()) {
    activities.push({
      id: `audit-${event.id}`,
      type: event.entity_type,
      title: event.action,
      description: `${event.entity_id}${event.details_json && event.details_json !== '{}' ? ` · ${JSON.parse(event.details_json).message || ''}` : ''}`.trim(),
      actor: event.actor_email,
      createdAt: new Date(event.created_at).toISOString(),
    });
  }
  for (const event of database.prepare(`
    SELECT e.id, e.order_id, e.status, e.actor_role, e.note, e.created_at, o.buyer_email
    FROM buyer_order_status_events e
    JOIN buyer_orders o ON o.order_id = e.order_id
    WHERE o.is_demo = 0
    ORDER BY e.created_at DESC, e.id DESC
    LIMIT 40
  `).all()) {
    activities.push({
      id: `order-${event.id}`,
      type: 'order',
      title: `Status pesanan: ${ORDER_STATUS_LABELS[event.status] || event.status}`,
      description: `${event.order_id}${event.note ? ` · ${event.note}` : ''}`,
      actor: event.actor_role === 'seller' ? 'Seller Simpul Aksara' : event.actor_role,
      createdAt: new Date(event.created_at).toISOString(),
    });
  }
  for (const account of database.prepare(`
    SELECT email, display_name, created_at
    FROM buyer_accounts
    ORDER BY created_at DESC
    LIMIT 20
  `).all()) {
    activities.push({
      id: `buyer-${account.email}`,
      type: 'buyer',
      title: 'Buyer terdaftar',
      description: account.display_name,
      actor: account.email,
      createdAt: new Date(account.created_at).toISOString(),
    });
  }
  activities.sort((left, right) => (
    new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
  ));
  const nowDate = new Date();
  const monthlySales = Array.from({ length: 6 }, (_, index) => {
    const monthDate = new Date(nowDate.getFullYear(), nowDate.getMonth() - (5 - index), 1);
    const key = `${monthDate.getFullYear()}-${String(monthDate.getMonth() + 1).padStart(2, '0')}`;
    const monthOrders = orders.filter((order) => order.createdAt.slice(0, 7) === key);
    return {
      month: key,
      label: new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(monthDate),
      orderCount: monthOrders.length,
      orderValue: monthOrders
        .filter((order) => order.status !== 'rejected')
        .reduce((sum, order) => sum + Number(order.total || 0), 0),
      revenue: monthOrders
        .filter((order) => order.status === 'delivered')
        .reduce((sum, order) => sum + Number(order.total || 0), 0),
    };
  });
  return {
    summary: {
      buyerCount: buyers.length,
      sellerCount: sellers.filter((seller) => Boolean(seller.email)).length,
      bookCount: books.filter((book) => book.approvalStatus === 'approved').length,
      orderCount: orders.length,
      pendingOrderCount: pendingOrders.length,
      inProgressOrderCount: inProgressOrders.length,
      completedOrderCount: deliveredOrders.length,
      rejectedOrderCount: orders.filter((order) => order.status === 'rejected').length,
      revenue,
      soldBooks,
    },
    buyers,
    sellers,
    shops: [...new Map(sellers.map((seller) => [seller.shopId, {
      id: seller.shopId,
      name: seller.shopName,
      location: seller.location,
    }])).values()],
    books,
    orders,
    activities: activities.slice(0, 40),
    monthlySales,
    bestsellers: [...bestsellerCounts.values()]
      .sort((left, right) => right.quantity - left.quantity || left.title.localeCompare(right.title, 'id-ID'))
      .slice(0, 10),
  };
}

function readAdminBookSubmission(database, bookId) {
  const rows = database.prepare(`
    SELECT b.shop_id, b.book_id, b.book_json, b.approval_status,
           b.submitted_by, b.submitted_at, b.processed_by, b.processed_at,
           b.rejection_reason, sh.name AS shop_name, sh.location AS shop_location,
           data.profile_json
    FROM shop_books b
    JOIN seller_shops sh ON sh.id = b.shop_id
    LEFT JOIN seller_shop_data data ON data.shop_id = b.shop_id
    WHERE b.book_id = ?
  `).all(bookId);
  if (!rows.length) return null;
  if (rows.length > 1) {
    const error = new Error('ID buku cocok dengan lebih dari satu toko.');
    error.status = 409;
    throw error;
  }
  const row = rows[0];
  const book = withoutBookHashes(JSON.parse(row.book_json));
  const profile = JSON.parse(row.profile_json || '{}');
  return {
    ...book,
    shopId: row.shop_id,
    business: row.shop_name,
    businessLocation: row.shop_location,
    approvalStatus: row.approval_status,
    submittedBy: row.submitted_by,
    submittedAt: row.submitted_at ? new Date(row.submitted_at).toISOString() : null,
    processedBy: row.processed_by,
    processedAt: row.processed_at ? new Date(row.processed_at).toISOString() : null,
    rejectionReason: row.rejection_reason,
    seller: {
      email: row.submitted_by || '',
      ownerName: profile.ownerName || row.shop_name,
      shopId: row.shop_id,
      shopName: row.shop_name,
    },
  };
}

function readAdminBookSubmissions(database) {
  const ids = database.prepare(`
    SELECT book_id
    FROM shop_books
    WHERE approval_status = 'pending'
    ORDER BY submitted_at ASC, book_id
  `).all();
  return ids.map(({ book_id }) => {
    const submission = readAdminBookSubmission(database, book_id);
    if (!submission) return null;
    const { id, title, author, publisher, year, category, price, stock, condition } = submission;
    return {
      id: id || book_id,
      title,
      author,
      publisher,
      year,
      category,
      price,
      stock,
      condition,
      shopId: submission.shopId,
      business: submission.business,
      submittedAt: submission.submittedAt,
      seller: submission.seller,
    };
  }).filter(Boolean);
}

function legacyOrderStatuses(status) {
  const statuses = {
    pending: ['Menunggu konfirmasi Seller', 'Menunggu pengiriman'],
    accepted: ['Diterima Seller', 'Menunggu pengiriman'],
    rejected: ['Ditolak Seller', 'Tidak dilanjutkan'],
    packing: ['Packing', 'Menunggu pengiriman'],
    shipping: ['Diproses', 'Sedang dikirim'],
    delivered: ['Selesai', 'Terkirim'],
  };
  return statuses[status] || ['Status belum tersedia', 'Status belum tersedia'];
}

function syncSellerOrderProjection(database, orderId, status, rejectionReason, updatedAt) {
  const shopData = database.prepare(`
    SELECT transactions_json FROM seller_shop_data WHERE shop_id = 'simpul-aksara'
  `).get();
  if (!shopData) throw new Error('Data Seller Simpul Aksara untuk pesanan tidak ditemukan.');
  const [processingStatus, shippingStatus] = legacyOrderStatuses(status);
  const transactions = JSON.parse(shopData.transactions_json).map((transaction) => (
    transaction?.buyerOrderId === orderId
      ? {
        ...transaction,
        orderStatus: status,
        rejectionReason,
        processingStatus,
        shippingStatus,
        statusUpdatedAt: new Date(updatedAt).toISOString(),
      }
      : transaction
  ));
  database.prepare(`
    UPDATE seller_shop_data SET transactions_json = ?, updated_at = ?
    WHERE shop_id = 'simpul-aksara'
  `).run(JSON.stringify(transactions), updatedAt);
}

function maoTokenize(value) {
  return String(value || '').toLocaleLowerCase('id-ID').match(/[\p{L}\p{N}]+/gu) || [];
}

function maoPublicText(value, maxLength = 1000) {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLength);
}

function sanitizeMaoHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((item) => item && ['user', 'assistant'].includes(item.role))
    .slice(-MAO_MAX_HISTORY_MESSAGES)
    .map((item) => ({
      role: item.role,
      content: maoPublicText(item.content, MAO_MAX_MESSAGE_LENGTH),
    }))
    .filter((item) => item.content);
}

function readMaoConversation(database, buyerEmail, conversationId) {
  const conversation = database.prepare(`
    SELECT conversation_id, title, created_at, updated_at
    FROM mao_conversations
    WHERE conversation_id = ? AND buyer_email = ?
  `).get(conversationId, buyerEmail);
  if (!conversation) return null;
  const messages = database.prepare(`
    SELECT message_id, role, content, sources_json, created_at
    FROM mao_messages
    WHERE conversation_id = ?
    ORDER BY created_at, message_id
  `).all(conversationId).map((message) => ({
    id: message.message_id,
    role: message.role,
    content: message.content,
    sources: JSON.parse(message.sources_json),
    createdAt: new Date(message.created_at).toISOString(),
  }));
  return {
    id: conversation.conversation_id,
    title: conversation.title,
    createdAt: new Date(conversation.created_at).toISOString(),
    updatedAt: new Date(conversation.updated_at).toISOString(),
    messages,
  };
}

function readMaoConversations(database, buyerEmail) {
  return database.prepare(`
    SELECT c.conversation_id, c.title, c.created_at, c.updated_at,
           (SELECT content FROM mao_messages m
            WHERE m.conversation_id = c.conversation_id
            ORDER BY m.message_id DESC LIMIT 1) AS preview
    FROM mao_conversations c
    WHERE c.buyer_email = ?
    ORDER BY c.updated_at DESC, c.conversation_id DESC
    LIMIT 100
  `).all(buyerEmail).map((conversation) => ({
    id: conversation.conversation_id,
    title: conversation.title,
    preview: conversation.preview || '',
    createdAt: new Date(conversation.created_at).toISOString(),
    updatedAt: new Date(conversation.updated_at).toISOString(),
  }));
}

function saveMaoConversationTurn(database, {
  conversationId,
  buyerEmail,
  message,
  answer,
  sources,
  timestamp,
}) {
  database.exec('BEGIN IMMEDIATE');
  try {
    const conversation = database.prepare(`
      SELECT conversation_id FROM mao_conversations
      WHERE conversation_id = ? AND buyer_email = ?
    `).get(conversationId, buyerEmail);
    if (!conversation) {
      const error = new Error('Percakapan Mao tidak ditemukan.');
      error.status = 404;
      throw error;
    }
    const count = database.prepare(
      'SELECT COUNT(*) AS count FROM mao_messages WHERE conversation_id = ?',
    ).get(conversationId).count;
    database.prepare(`
      INSERT INTO mao_messages (conversation_id, role, content, sources_json, created_at)
      VALUES (?, 'user', ?, '[]', ?), (?, 'assistant', ?, ?, ?)
    `).run(
      conversationId,
      message,
      timestamp,
      conversationId,
      answer,
      JSON.stringify(sources),
      timestamp,
    );
    database.prepare(`
      UPDATE mao_conversations
      SET title = ?, updated_at = ?
      WHERE conversation_id = ? AND buyer_email = ?
    `).run(
      count === 0 ? message.slice(0, 80) : database.prepare(
        'SELECT title FROM mao_conversations WHERE conversation_id = ?',
      ).get(conversationId).title,
      timestamp,
      conversationId,
      buyerEmail,
    );
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
  return readMaoConversation(database, buyerEmail, conversationId);
}

function retrieveMaoContext(database, question) {
  const { books, shops } = readCatalog(database);
  const documents = [
    ...books.map((book) => ({
      source: `Buku: ${maoPublicText(book.title, 160)}`,
      text: [
        `Judul: ${maoPublicText(book.title, 160)}`,
        `Penulis: ${maoPublicText(book.author, 160)}`,
        `Penerbit: ${maoPublicText(book.publisher, 160)}`,
        `ISBN: ${maoPublicText(book.isbn, 100) || 'tidak tercatat'}`,
        `Kategori: ${maoPublicText(book.category, 100)}`,
        `Tahun terbit: ${Number(book.year) || 'tidak tercatat'}`,
        `Harga: Rp ${Number(book.price) || 0}`,
        `Stok: ${Number(book.stock) || 0}`,
        `Kondisi: ${maoPublicText(book.condition, 100)}`,
        `Toko: ${maoPublicText(book.business, 120)}`,
        `Lokasi toko: ${maoPublicText(book.businessLocation, 160)}`,
        `Deskripsi katalog: ${maoPublicText(book.description, 500)}`,
      ].join('\n'),
    })),
    ...shops.map((shop) => ({
      source: `Toko: ${maoPublicText(shop.name, 120)}`,
      text: `Nama toko: ${maoPublicText(shop.name, 120)}\nLokasi toko: ${maoPublicText(shop.location, 160)}`,
    })),
    {
      source: 'Panduan BookLoop: katalog dan checkout',
      text: 'BookLoop menyediakan katalog buku preloved untuk dijelajahi. Pengunjung dapat mencari buku dan membuka detail buku. Pembeli yang masuk dapat menyimpan favorit, menggunakan keranjang, dan membuat checkout simulasi. Pembayaran checkout bersifat simulasi dan tidak memproses pembayaran nyata.',
    },
    {
      source: 'Panduan BookLoop: status pesanan',
      text: 'Pesanan checkout diproses oleh Seller Simpul Aksara. Status pesanan dapat berupa menunggu konfirmasi Seller, diterima Seller, ditolak Seller, Packing, Pengiriman, atau Sampai. Buyer melihat pelacakan pesanan di dashboard masing-masing.',
    },
  ];
  const stopWords = new Set([
    'apa', 'apakah', 'bagaimana', 'berapa', 'buku', 'dan', 'dari', 'di',
    'ini', 'itu', 'ke', 'yang', 'untuk', 'saya', 'dengan', 'ada', 'kah',
  ]);
  const aliasTerms = {
    novel: ['cerita', 'fiksi'],
    cerpen: ['cerita', 'pendek', 'fiksi'],
    rekomendasi: ['pilihan', 'rekomendasi', 'saran'],
    romance: ['romansa'],
    romantis: ['romansa'],
    misteri: ['thriller', 'detektif'],
    thriller: ['misteri', 'tegang'],
    psikologi: ['psikologi', 'pemahaman', 'diri'],
    sejarah: ['sejarah', 'masa', 'lampau'],
    sains: ['sains', 'logika', 'ilmiah'],
  };
  const expandedTerms = [];
  for (const term of maoTokenize(question)) {
    expandedTerms.push(term);
    if (aliasTerms[term]) expandedTerms.push(...aliasTerms[term]);
  }
  const terms = [...new Set(expandedTerms.filter((term) => (
    term.length > 2 && !stopWords.has(term)
  )))];
  const askingRecommendation = /\b(rekomend|saran|pilih|baca\s+apa|buku\s+apa|gue\s+bosen|lagi\s+bosen|minat)\w*\b/i.test(question);
  const recommendationStopWords = new Set([
    ...stopWords,
    'rekomendasi', 'rekomendasikan', 'tolong', 'carikan', 'sarankan',
    'saran', 'pilihan', 'genre', 'kategori', 'beberapa', 'dong',
  ]);
  const recommendationTerms = terms.filter((term) => !recommendationStopWords.has(term));
  const bookDocuments = documents.filter((document) => /^Buku:/.test(document.source));
  const categories = [...new Set(bookDocuments.map((document) => {
    const category = document.text.match(/^Kategori:\s*(.+)$/m);
    return category?.[1]?.toLocaleLowerCase('id-ID');
  }).filter(Boolean))];
  const normalizedQuestion = question.toLocaleLowerCase('id-ID');
  const requestedCategories = askingRecommendation
    ? categories.filter((category) => (
      normalizedQuestion.includes(category)
      || maoTokenize(category).some((term) => recommendationTerms.includes(term))
    ))
    : [];
  const searchTerms = askingRecommendation ? recommendationTerms : terms;
  if (askingRecommendation && !searchTerms.length && !requestedCategories.length) {
    return bookDocuments.slice(0, 8);
  }
  if (!searchTerms.length && !requestedCategories.length) return [];
  const candidates = askingRecommendation ? bookDocuments : documents;
  return candidates.map((document) => {
    const searchable = new Set(maoTokenize(`${document.source} ${document.text}`));
    const documentText = `${document.source} ${document.text}`.toLocaleLowerCase('id-ID');
    const sourceName = document.source
      .replace(/^Buku:\s*/i, '')
      .replace(/^Toko:\s*/i, '')
      .toLocaleLowerCase('id-ID');
    const category = document.text.match(/^Kategori:\s*(.+)$/m)?.[1]?.toLocaleLowerCase('id-ID');
    const categoryMatch = Boolean(
      askingRecommendation
      && requestedCategories.length
      && requestedCategories.includes(category),
    );
    if (askingRecommendation && requestedCategories.length && !categoryMatch) {
      return { ...document, score: 0 };
    }
    const exactEntityMatch = (
      sourceName.length > 3
      && normalizedQuestion.includes(sourceName)
    ) ? 20 : 0;
    const score = searchTerms.reduce((total, term) => (
      total
      + (searchable.has(term) ? (term.length > 5 ? 3 : 1) : 0)
      + (documentText.includes(term) ? 1 : 0)
    ), exactEntityMatch + (categoryMatch ? 12 : 0));
    return { ...document, score };
  }).filter((document) => document.score > 1)
    .sort((left, right) => right.score - left.score || left.source.localeCompare(right.source, 'id-ID'))
    .slice(0, 8);
}

export function createPhantomAuthServer({
  config = {
    sellerEmail: process.env.BOOKLOOP_SELLER_EMAIL || '',
    sellerPasswordHash: process.env.BOOKLOOP_SELLER_PASSWORD_HASH || '',
    sellerWalletAddress: process.env.BOOKLOOP_SELLER_WALLET_ADDRESS || '',
    sellers: [
      {
        email: process.env.BOOKLOOP_SELLER_EMAIL || '',
        passwordHash: process.env.BOOKLOOP_SELLER_PASSWORD_HASH || '',
        walletAddress: process.env.BOOKLOOP_SELLER_WALLET_ADDRESS || '',
        shopId: 'simpul-aksara',
      },
    ],
    network: process.env.BOOKLOOP_SOLANA_NETWORK || 'devnet',
    solanaRpcUrl: process.env.BOOKLOOP_SOLANA_RPC_URL || (
      (process.env.BOOKLOOP_SOLANA_NETWORK || 'devnet') === 'mainnet-beta'
        ? 'https://api.mainnet-beta.solana.com'
        : 'https://api.devnet.solana.com'
    ),
    solanaIdrPerSol: Number(process.env.BOOKLOOP_SOLANA_IDR_PER_SOL || 0),
    appOrigin: process.env.BOOKLOOP_APP_ORIGIN || 'http://localhost:5173',
    cookieSameSite: (process.env.BOOKLOOP_COOKIE_SAME_SITE || 'strict').toLowerCase(),
    cookieSecure: process.env.BOOKLOOP_COOKIE_SECURE === 'true',
    trustProxy: process.env.BOOKLOOP_TRUST_PROXY === 'true',
    groqApiKey: process.env.GROQ_API_KEY || '',
    groqModel: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
    groqTemperature: Number(process.env.GROQ_TEMPERATURE ?? 0.7),
    groqMaxTokens: Number(process.env.GROQ_MAX_TOKENS ?? 650),
    admin: {
      email: process.env.BOOKLOOP_ADMIN_EMAIL || '',
      passwordHash: process.env.BOOKLOOP_ADMIN_PASSWORD_HASH || '',
      displayName: process.env.BOOKLOOP_ADMIN_NAME || 'BookLoop Admin',
    },
    buyerDemo: {
      email: process.env.BOOKLOOP_BUYER_DEMO_EMAIL || '',
      passwordHash: process.env.BOOKLOOP_BUYER_DEMO_PASSWORD_HASH || '',
      displayName: process.env.BOOKLOOP_BUYER_DEMO_NAME || '',
      bookIds: (process.env.BOOKLOOP_BUYER_DEMO_BOOK_IDS || '')
        .split(',')
        .map((bookId) => bookId.trim())
        .filter(Boolean),
    },
  },
  now = () => Date.now(),
  groqFetch = globalThis.fetch,
  databasePath = process.env.BOOKLOOP_AUTH_DB_PATH || resolve('data/bookloop-auth.sqlite'),
} = {}) {
  config = {
    ...config,
    cookieSameSite: (config.cookieSameSite || 'strict').toLowerCase(),
    cookieSecure: config.cookieSecure === true,
    trustProxy: config.trustProxy === true,
  };
  const database = openDatabase(databasePath);
  for (const seller of validSellerAccounts(config)) {
    const email = normalizeEmail(seller.email);
    database.prepare(`
      INSERT INTO seller_accounts (
        email, password_hash, wallet_address, created_at, shop_id
      ) VALUES (?, ?, NULL, ?, ?)
      ON CONFLICT(email) DO UPDATE SET
        password_hash = excluded.password_hash,
        shop_id = ?
    `).run(
      email,
      seller.passwordHash,
      now(),
      seller.shopId,
      seller.shopId,
    );
    if (seller.walletAddress) {
      database.prepare(`
        INSERT OR IGNORE INTO seller_wallet_bindings (email, wallet_address, created_at)
        VALUES (?, ?, ?)
      `).run(email, seller.walletAddress, now());
    }
  }
  const configuredAdmin = validAdminAccount(config);
  if (configuredAdmin) {
    database.prepare(`
      INSERT INTO admin_accounts (email, password_hash, display_name, created_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(email) DO UPDATE SET
        password_hash = excluded.password_hash,
        display_name = excluded.display_name
    `).run(
      configuredAdmin.email,
      configuredAdmin.passwordHash,
      configuredAdmin.displayName,
      now(),
    );
  }
  seedConfiguredBuyerDemo(database, config, now());

  function removeExpiredEntries() {
    const timestamp = now();
    database.prepare('DELETE FROM pending_logins WHERE expires_at <= ?').run(timestamp);
    database.prepare('DELETE FROM wallet_challenges WHERE expires_at <= ?')
      .run(timestamp - NONCE_TTL_MS);
    database.prepare('DELETE FROM seller_sessions WHERE expires_at <= ?').run(timestamp);
    database.prepare('DELETE FROM wallet_change_intents WHERE expires_at <= ?').run(timestamp);
    database.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').run(timestamp);
  }

  function getSession(request) {
    const rawSessionId = readCookie(request, SESSION_COOKIE);
    if (!rawSessionId) return null;
    const idHash = tokenHash(rawSessionId);
    const session = database.prepare(`
      SELECT s.id_hash, s.email, s.wallet_address, s.created_at, s.expires_at,
             a.account_status,
             wb.wallet_address AS account_wallet, a.shop_id, sh.name AS shop_name,
             sh.location AS shop_location
      FROM seller_sessions s
      JOIN seller_accounts a ON a.email = s.email
      JOIN seller_wallet_bindings wb ON wb.email = a.email
      JOIN seller_shops sh ON sh.id = a.shop_id
      WHERE s.id_hash = ?
    `).get(idHash);
    if (
      !session
      || session.expires_at <= now()
      || session.account_status !== 'active'
      || session.account_wallet !== session.wallet_address
    ) {
      database.prepare('DELETE FROM seller_sessions WHERE id_hash = ?').run(idHash);
      return null;
    }
    return session;
  }

  function getBuyerSession(request) {
    const rawSessionId = readCookie(request, BUYER_SESSION_COOKIE);
    if (!rawSessionId) return null;
    const idHash = tokenHash(rawSessionId);
    const session = database.prepare(`
      SELECT s.id_hash, s.email, s.created_at, s.expires_at, a.display_name
      FROM buyer_sessions s
      JOIN buyer_accounts a ON a.email = s.email
      WHERE s.id_hash = ? AND a.account_status = 'active'
    `).get(idHash);
    if (!session || session.expires_at <= now()) {
      database.prepare('DELETE FROM buyer_sessions WHERE id_hash = ?').run(idHash);
      return null;
    }
    return session;
  }

  function getAdminSession(request) {
    const rawSessionId = readCookie(request, ADMIN_SESSION_COOKIE);
    if (!rawSessionId) return null;
    const idHash = tokenHash(rawSessionId);
    const configuredAdmin = validAdminAccount(config);
    const session = database.prepare(`
      SELECT s.id_hash, s.email, s.created_at, s.expires_at, a.display_name
      FROM admin_sessions s
      JOIN admin_accounts a ON a.email = s.email
      WHERE s.id_hash = ?
    `).get(idHash);
    if (
      !configuredAdmin
      || !session
      || session.expires_at <= now()
      || session.email !== configuredAdmin.email
    ) {
      database.prepare('DELETE FROM admin_sessions WHERE id_hash = ?').run(idHash);
      return null;
    }
    return session;
  }

  function recordAdminActivity(actorEmail, action, entityType, entityId, details = {}) {
    database.prepare(`
      INSERT INTO admin_audit_events (
        actor_email, action, entity_type, entity_id, details_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      actorEmail,
      action,
      entityType,
      entityId,
      JSON.stringify(details),
      now(),
    );
  }

  const server = createServer(async (request, response) => {
    removeExpiredEntries();
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    const respond = (status, data, headers) => (
      sendJson(response, status, data, request, config, headers)
    );
    const rejectOrigin = () => {
      if (
        request.headers.origin !== config.appOrigin
        || request.headers[REQUEST_HEADER] !== '1'
      ) {
        responseError(
          response,
          request,
          config,
          403,
          'origin_not_allowed',
          'Permintaan aplikasi tidak diizinkan.',
        );
        return true;
      }
      return false;
    };
    const rejectConfiguration = () => {
      if (!configuredSeller(config)) {
        responseError(
          response,
          request,
          config,
          503,
          'seller_auth_not_configured',
          'Verifikasi wallet Penjual belum dikonfigurasi di backend.',
        );
        return true;
      }
      return false;
    };

    if (request.method === 'POST' && pathname === '/api/admin/login') {
      if (rejectOrigin()) return;
      try {
        const body = await readJson(request);
        const email = normalizeEmail(body?.email);
        const configuredAdmin = validAdminAccount(config);
        const account = configuredAdmin?.email === email
          ? database.prepare(`
            SELECT email, password_hash, display_name
            FROM admin_accounts WHERE email = ?
          `).get(email)
          : null;
        if (!configuredAdmin) {
          responseError(
            response,
            request,
            config,
            503,
            'admin_auth_not_configured',
            'Akun Admin belum dikonfigurasi di backend.',
          );
          return;
        }
        if (!account || !passwordMatches(body?.password, account.password_hash)) {
          responseError(
            response,
            request,
            config,
            401,
            'admin_invalid_credentials',
            'Email atau password Admin tidak cocok.',
          );
          return;
        }
        const sessionId = token();
        const createdAt = now();
        const expiresAt = createdAt + SESSION_TTL_MS;
        database.prepare(`
          INSERT INTO admin_sessions (id_hash, email, created_at, expires_at)
          VALUES (?, ?, ?, ?)
        `).run(tokenHash(sessionId), account.email, createdAt, expiresAt);
        respond(200, {
          email: account.email,
          displayName: account.display_name,
          role: 'admin',
          expiresAt: new Date(expiresAt).toISOString(),
        }, {
          'Set-Cookie': cookieHeader(ADMIN_SESSION_COOKIE, sessionId, SESSION_TTL_MS, request, config),
        });
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 400,
          'admin_login_failed',
          error.status ? error.message : 'Login Admin tidak dapat diproses.',
        );
      }
      return;
    }

    if (request.method === 'GET' && pathname === '/api/admin/session') {
      const session = getAdminSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'admin_session_invalid', 'Sesi Admin tidak valid.');
        return;
      }
      respond(200, {
        email: session.email,
        displayName: session.display_name,
        role: 'admin',
        expiresAt: new Date(session.expires_at).toISOString(),
      });
      return;
    }

    if (request.method === 'POST' && pathname === '/api/admin/logout') {
      if (rejectOrigin()) return;
      const rawSessionId = readCookie(request, ADMIN_SESSION_COOKIE);
      database.prepare('DELETE FROM admin_sessions WHERE id_hash = ?').run(
        rawSessionId ? tokenHash(rawSessionId) : '',
      );
      respond(200, { ok: true }, {
        'Set-Cookie': cookieHeader(ADMIN_SESSION_COOKIE, '', 0, request, config),
      });
      return;
    }

    if (request.method === 'GET' && pathname === '/api/admin/dashboard') {
      const session = getAdminSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'admin_session_invalid', 'Sesi Admin tidak valid.');
        return;
      }
      try {
        respond(200, {
          admin: {
            email: session.email,
            displayName: session.display_name,
          },
          ...readAdminDashboard(database),
        });
      } catch (error) {
        console.error('BookLoop Admin dashboard could not be read.', error);
        responseError(response, request, config, 500, 'admin_dashboard_unavailable', 'Data Admin tidak dapat dimuat.');
      }
      return;
    }

    if (request.method === 'POST' && pathname === '/api/admin/sellers') {
      if (rejectOrigin()) return;
      const session = getAdminSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'admin_session_invalid', 'Sesi Admin tidak valid.');
        return;
      }
      let transactionStarted = false;
      try {
        const body = await readJson(request);
        const email = normalizeEmail(body?.email);
        const password = typeof body?.password === 'string' ? body.password : '';
        const shopId = typeof body?.shopId === 'string' ? body.shopId : '';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          responseError(response, request, config, 400, 'admin_seller_email_invalid', 'Email Seller tidak valid.');
          return;
        }
        if (password.length < 12 || password.length > 128) {
          responseError(response, request, config, 400, 'admin_seller_password_invalid', 'Password awal Seller harus 12 sampai 128 karakter.');
          return;
        }
        if (shopId !== 'simpul-aksara') {
          responseError(
            response,
            request,
            config,
            409,
            'admin_seller_shop_unavailable',
            'Pembuatan Seller untuk toko lain ditunda; status pesanan multi-toko belum dipisahkan.',
          );
          return;
        }
        if (!database.prepare('SELECT id FROM seller_shops WHERE id = ?').get(shopId)) {
          responseError(response, request, config, 404, 'admin_seller_shop_not_found', 'Toko tidak ditemukan.');
          return;
        }
        const salt = randomBytes(16);
        const passwordHash = `${salt.toString('hex')}:${scryptSync(password, salt, 32).toString('hex')}`;
        const timestamp = now();
        database.exec('BEGIN IMMEDIATE');
        transactionStarted = true;
        if (database.prepare('SELECT email FROM seller_accounts WHERE email = ?').get(email)) {
          const error = new Error('Akun Seller dengan email tersebut sudah ada.');
          error.status = 409;
          error.code = 'admin_seller_exists';
          throw error;
        }
        database.prepare(`
          INSERT INTO seller_accounts (
            email, password_hash, wallet_address, created_at, shop_id, account_status
          ) VALUES (?, ?, NULL, ?, ?, 'active')
        `).run(email, passwordHash, timestamp, shopId);
        recordAdminActivity(
          session.email,
          'Akun Seller dibuat',
          'seller',
          email,
          { message: `Akun ditautkan ke toko ${shopId}.` },
        );
        database.exec('COMMIT');
        transactionStarted = false;
        respond(201, {
          seller: {
            email,
            createdAt: new Date(timestamp).toISOString(),
            shopId,
            status: 'active',
            walletAddress: '',
          },
        });
      } catch (error) {
        if (transactionStarted) database.exec('ROLLBACK');
        if (!error.status) console.error('BookLoop Admin could not create a Seller account.', error);
        responseError(
          response,
          request,
          config,
          error.status || 500,
          error.code || 'admin_seller_create_failed',
          error.status ? error.message : 'Akun Seller tidak dapat dibuat.',
        );
      }
      return;
    }

    const adminSellerStatusMatch = pathname.match(/^\/api\/admin\/sellers\/([^/]+)\/status$/);
    if (request.method === 'POST' && adminSellerStatusMatch) {
      if (rejectOrigin()) return;
      const session = getAdminSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'admin_session_invalid', 'Sesi Admin tidak valid.');
        return;
      }
      let transactionStarted = false;
      try {
        const email = normalizeEmail(decodeURIComponent(adminSellerStatusMatch[1]));
        const body = await readJson(request);
        const status = body?.status;
        if (!['active', 'suspended'].includes(status)) {
          responseError(response, request, config, 400, 'admin_seller_status_invalid', 'Status akun Seller tidak valid.');
          return;
        }
        const seller = database.prepare(
          'SELECT email, shop_id, account_status FROM seller_accounts WHERE email = ?',
        ).get(email);
        if (!seller || seller.shop_id !== 'simpul-aksara') {
          responseError(response, request, config, 404, 'admin_seller_not_found', 'Akun Seller tidak ditemukan atau belum dapat dikelola.');
          return;
        }
        if (seller.account_status !== status) {
          const timestamp = now();
          database.exec('BEGIN IMMEDIATE');
          transactionStarted = true;
          database.prepare('UPDATE seller_accounts SET account_status = ? WHERE email = ?')
            .run(status, email);
          if (status === 'suspended') {
            database.prepare('DELETE FROM seller_sessions WHERE email = ?').run(email);
            database.prepare('DELETE FROM pending_logins WHERE email = ?').run(email);
            database.prepare('DELETE FROM wallet_challenges WHERE email = ?').run(email);
            database.prepare('DELETE FROM wallet_change_intents WHERE email = ?').run(email);
          }
          recordAdminActivity(
            session.email,
            status === 'suspended' ? 'Akun Seller ditangguhkan' : 'Akun Seller diaktifkan',
            'seller',
            email,
            { message: `Status akun berubah dari ${seller.account_status} menjadi ${status}.` },
          );
          database.exec('COMMIT');
          transactionStarted = false;
        }
        respond(200, { email, status });
      } catch (error) {
        if (transactionStarted) database.exec('ROLLBACK');
        if (!error.status) console.error('BookLoop Admin could not update a Seller status.', error);
        responseError(
          response,
          request,
          config,
          error.status || 500,
          'admin_seller_status_update_failed',
          error.status ? error.message : 'Status akun Seller tidak dapat diperbarui.',
        );
      }
      return;
    }

    if (request.method === 'GET' && pathname === '/api/admin/book-submissions') {
      const session = getAdminSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'admin_session_invalid', 'Sesi Admin tidak valid.');
        return;
      }
      try {
        respond(200, { submissions: readAdminBookSubmissions(database) });
      } catch (error) {
        console.error('BookLoop Admin book submissions could not be read.', error);
        responseError(response, request, config, 500, 'admin_book_submissions_unavailable', 'Pengajuan buku tidak dapat dimuat.');
      }
      return;
    }

    const adminBookSubmissionMediaMatch = pathname.match(
      /^\/api\/admin\/book-submissions\/([^/]+)\/documents$/,
    );
    if (request.method === 'GET' && adminBookSubmissionMediaMatch) {
      const session = getAdminSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'admin_session_invalid', 'Sesi Admin tidak valid.');
        return;
      }
      try {
        const bookId = decodeURIComponent(adminBookSubmissionMediaMatch[1]);
        const submission = readAdminBookSubmission(database, bookId);
        if (!submission) {
          responseError(response, request, config, 404, 'admin_book_submission_not_found', 'Pengajuan buku tidak ditemukan.');
          return;
        }
        respond(200, {
          documents: readBookSubmissionMedia(database, submission.shopId, bookId),
        });
      } catch (error) {
        if (!error.status) console.error('BookLoop Admin submission documents could not be read.', error);
        responseError(
          response,
          request,
          config,
          error.status || 500,
          'admin_book_submission_documents_unavailable',
          error.status ? error.message : 'Dokumentasi pengajuan tidak dapat dimuat.',
        );
      }
      return;
    }

    const adminBookSubmissionDetailMatch = pathname.match(
      /^\/api\/admin\/book-submissions\/([^/]+)$/,
    );
    if (request.method === 'GET' && adminBookSubmissionDetailMatch) {
      const session = getAdminSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'admin_session_invalid', 'Sesi Admin tidak valid.');
        return;
      }
      try {
        const bookId = decodeURIComponent(adminBookSubmissionDetailMatch[1]);
        const submission = readAdminBookSubmission(database, bookId);
        if (!submission) {
          responseError(response, request, config, 404, 'admin_book_submission_not_found', 'Pengajuan buku tidak ditemukan.');
          return;
        }
        respond(200, { submission });
      } catch (error) {
        if (!error.status) console.error('BookLoop Admin book submission detail could not be read.', error);
        responseError(
          response,
          request,
          config,
          error.status || 500,
          'admin_book_submission_unavailable',
          error.status ? error.message : 'Detail pengajuan buku tidak dapat dimuat.',
        );
      }
      return;
    }

    const adminBookSubmissionDecisionMatch = pathname.match(
      /^\/api\/admin\/book-submissions\/([^/]+)\/(approve|reject)$/,
    );
    if (request.method === 'POST' && adminBookSubmissionDecisionMatch) {
      if (rejectOrigin()) return;
      const session = getAdminSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'admin_session_invalid', 'Sesi Admin tidak valid.');
        return;
      }
      let transactionStarted = false;
      try {
        const bookId = decodeURIComponent(adminBookSubmissionDecisionMatch[1]);
        const decision = adminBookSubmissionDecisionMatch[2];
        const body = await readJson(request);
        const rejectionReason = typeof body?.reason === 'string' ? body.reason.trim() : '';
        if (decision === 'reject' && (!rejectionReason || rejectionReason.length > 1000)) {
          responseError(
            response,
            request,
            config,
            400,
            'admin_book_rejection_reason_invalid',
            'Alasan penolakan wajib diisi dan maksimal 1000 karakter.',
          );
          return;
        }
        const matches = database.prepare(
          'SELECT shop_id FROM shop_books WHERE book_id = ?',
        ).all(bookId);
        if (!matches.length) {
          responseError(response, request, config, 404, 'admin_book_submission_not_found', 'Pengajuan buku tidak ditemukan.');
          return;
        }
        if (matches.length > 1) {
          responseError(response, request, config, 409, 'admin_book_submission_ambiguous', 'ID buku tidak unik di katalog.');
          return;
        }
        const timestamp = now();
        database.exec('BEGIN IMMEDIATE');
        transactionStarted = true;
        const current = database.prepare(`
          SELECT approval_status FROM shop_books
          WHERE shop_id = ? AND book_id = ?
        `).get(matches[0].shop_id, bookId);
        if (current?.approval_status !== 'pending') {
          const error = new Error('Pengajuan buku ini sudah diproses atau tidak sedang menunggu.');
          error.status = 409;
          throw error;
        }
        if (decision === 'approve') {
          const hasFrontCover = database.prepare(`
            SELECT 1 FROM book_submission_media
            WHERE shop_id = ? AND book_id = ? AND kind = 'cover_front'
            LIMIT 1
          `).get(matches[0].shop_id, bookId);
          if (!hasFrontCover) {
            const error = new Error('Pengajuan belum memiliki foto cover depan.');
            error.status = 409;
            throw error;
          }
        }
        const status = decision === 'approve' ? 'approved' : 'rejected';
        database.prepare(`
          UPDATE shop_books
          SET approval_status = ?, processed_by = ?, processed_at = ?,
              rejection_reason = ?
          WHERE shop_id = ? AND book_id = ? AND approval_status = 'pending'
        `).run(
          status,
          session.email,
          timestamp,
          decision === 'reject' ? rejectionReason : '',
          matches[0].shop_id,
          bookId,
        );
        recordAdminActivity(
          session.email,
          decision === 'approve' ? 'Pengajuan buku disetujui' : 'Pengajuan buku ditolak',
          'book_submission',
          bookId,
          decision === 'reject' ? { message: rejectionReason } : {},
        );
        database.exec('COMMIT');
        transactionStarted = false;
        respond(200, {
          bookId,
          approvalStatus: status,
          processedAt: new Date(timestamp).toISOString(),
          ...(decision === 'reject' ? { rejectionReason } : {}),
        });
      } catch (error) {
        if (transactionStarted) database.exec('ROLLBACK');
        if (!error.status) console.error('BookLoop Admin book submission decision could not be saved.', error);
        responseError(
          response,
          request,
          config,
          error.status || 500,
          'admin_book_submission_decision_failed',
          error.status ? error.message : 'Keputusan pengajuan buku tidak dapat disimpan.',
        );
      }
      return;
    }

    const adminBuyerStatusMatch = pathname.match(/^\/api\/admin\/buyers\/([^/]+)\/status$/);
    if (request.method === 'POST' && adminBuyerStatusMatch) {
      if (rejectOrigin()) return;
      const session = getAdminSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'admin_session_invalid', 'Sesi Admin tidak valid.');
        return;
      }
      try {
        const email = normalizeEmail(decodeURIComponent(adminBuyerStatusMatch[1]));
        const body = await readJson(request);
        const status = body?.status;
        if (!['active', 'suspended'].includes(status)) {
          responseError(response, request, config, 400, 'admin_buyer_status_invalid', 'Status akun tidak valid.');
          return;
        }
        const buyer = database.prepare(
          'SELECT email, account_status FROM buyer_accounts WHERE email = ?',
        ).get(email);
        if (!buyer) {
          responseError(response, request, config, 404, 'admin_buyer_not_found', 'Akun Buyer tidak ditemukan.');
          return;
        }
        if (buyer.account_status !== status) {
          database.exec('BEGIN IMMEDIATE');
          try {
            database.prepare('UPDATE buyer_accounts SET account_status = ? WHERE email = ?')
              .run(status, email);
            if (status === 'suspended') {
              database.prepare('DELETE FROM buyer_sessions WHERE email = ?').run(email);
            }
            recordAdminActivity(
              session.email,
              status === 'suspended' ? 'Akun Buyer ditangguhkan' : 'Akun Buyer diaktifkan',
              'buyer',
              email,
              { message: `Status akun berubah dari ${buyer.account_status} menjadi ${status}.` },
            );
            database.exec('COMMIT');
          } catch (error) {
            database.exec('ROLLBACK');
            throw error;
          }
        }
        respond(200, { email, status });
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 400,
          'admin_buyer_status_update_failed',
          error.status ? error.message : 'Status akun Buyer tidak dapat diperbarui.',
        );
      }
      return;
    }

    const adminBookVisibilityMatch = pathname.match(/^\/api\/admin\/books\/([^/]+)\/visibility$/);
    if (request.method === 'POST' && adminBookVisibilityMatch) {
      if (rejectOrigin()) return;
      const session = getAdminSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'admin_session_invalid', 'Sesi Admin tidak valid.');
        return;
      }
      try {
        const bookId = decodeURIComponent(adminBookVisibilityMatch[1]);
        const body = await readJson(request);
        if (typeof body?.visible !== 'boolean') {
          responseError(response, request, config, 400, 'admin_book_visibility_invalid', 'Status visibilitas tidak valid.');
          return;
        }
        const matchingBooks = database.prepare(
          'SELECT shop_id, book_json, approval_status FROM shop_books WHERE book_id = ?',
        ).all(bookId);
        if (!matchingBooks.length) {
          responseError(response, request, config, 404, 'admin_book_not_found', 'Buku tidak ditemukan.');
          return;
        }
        if (matchingBooks.some((row) => row.approval_status !== 'approved')) {
          responseError(
            response,
            request,
            config,
            409,
            'admin_book_not_approved',
            'Buku harus disetujui sebelum visibilitas katalog dapat diubah.',
          );
          return;
        }
        const timestamp = now();
        database.exec('BEGIN IMMEDIATE');
        try {
          for (const row of matchingBooks) {
            const book = JSON.parse(row.book_json);
            book.isPublic = body.visible;
            if (body.visible) book.archived = false;
            database.prepare(`
              UPDATE shop_books SET book_json = ?, updated_at = ?
              WHERE shop_id = ? AND book_id = ?
            `).run(JSON.stringify(book), timestamp, row.shop_id, bookId);
          }
          recordAdminActivity(
            session.email,
            body.visible ? 'Buku ditampilkan di katalog publik' : 'Buku disembunyikan dari katalog publik',
            'catalog',
            bookId,
          );
          database.exec('COMMIT');
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
        respond(200, { bookId, visible: body.visible });
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 400,
          'admin_book_visibility_update_failed',
          error.status ? error.message : 'Visibilitas buku tidak dapat diperbarui.',
        );
      }
      return;
    }

    if (
      request.method === 'OPTIONS'
      && (
        pathname.startsWith('/api/phantom/seller/')
        || pathname.startsWith('/api/buyer/')
        || pathname.startsWith('/api/admin/')
        || pathname.startsWith('/api/mao/')
      )
    ) {
      if (request.headers.origin !== config.appOrigin) {
        sendEmpty(response, 403, request, config);
      } else {
        sendEmpty(response, 204, request, config);
      }
      return;
    }

    if (request.method === 'GET' && pathname === '/api/health') {
      respond(200, { ok: true });
      return;
    }

    if (request.method === 'GET' && pathname === '/api/catalog') {
      try {
        const searchParams = new URL(request.url || '/', 'http://localhost').searchParams;
        respond(200, readCatalog(database, searchParams));
      } catch (error) {
        if (!error.status) console.error('BookLoop public catalog could not be read.', error);
        responseError(
          response,
          request,
          config,
          error.status || 500,
          error.status ? 'catalog_filter_invalid' : 'catalog_unavailable',
          error.status ? error.message : 'Katalog BookLoop tidak dapat dimuat.',
        );
      }
      return;
    }

    if (request.method === 'GET' && pathname === '/api/mao/status') {
      const configured = typeof config.groqApiKey === 'string' && config.groqApiKey.trim().length > 0;
      respond(200, {
        configured,
        message: configured
          ? 'Mao siap menjawab berdasarkan informasi publik BookLoop.'
          : 'Mao belum dikonfigurasi. Admin perlu mengisi GROQ_API_KEY di backend.',
      });
      return;
    }

    if (request.method === 'GET' && pathname === '/api/mao/conversations') {
      const buyer = getBuyerSession(request);
      if (!buyer) {
        responseError(response, request, config, 401, 'buyer_session_invalid', 'Sesi Buyer tidak valid.');
        return;
      }
      respond(200, { conversations: readMaoConversations(database, buyer.email) });
      return;
    }

    if (request.method === 'POST' && pathname === '/api/mao/conversations') {
      if (rejectOrigin()) return;
      const buyer = getBuyerSession(request);
      if (!buyer) {
        responseError(response, request, config, 401, 'buyer_session_invalid', 'Sesi Buyer tidak valid.');
        return;
      }
      const timestamp = now();
      const conversationId = randomUUID();
      database.prepare(`
        INSERT INTO mao_conversations (
          conversation_id, buyer_email, title, created_at, updated_at
        ) VALUES (?, ?, 'Percakapan baru', ?, ?)
      `).run(conversationId, buyer.email, timestamp, timestamp);
      respond(201, {
        conversation: readMaoConversation(database, buyer.email, conversationId),
      });
      return;
    }

    const maoConversationMatch = pathname.match(/^\/api\/mao\/conversations\/([^/]+)$/);
    if (
      (request.method === 'GET' || request.method === 'DELETE')
      && maoConversationMatch
    ) {
      if (request.method === 'DELETE' && rejectOrigin()) return;
      const buyer = getBuyerSession(request);
      if (!buyer) {
        responseError(response, request, config, 401, 'buyer_session_invalid', 'Sesi Buyer tidak valid.');
        return;
      }
      let conversationId;
      try {
        conversationId = decodeURIComponent(maoConversationMatch[1]);
      } catch {
        responseError(response, request, config, 400, 'mao_conversation_id_invalid', 'ID percakapan tidak valid.');
        return;
      }
      if (request.method === 'GET') {
        const conversation = readMaoConversation(database, buyer.email, conversationId);
        if (!conversation) {
          responseError(response, request, config, 404, 'mao_conversation_not_found', 'Percakapan Mao tidak ditemukan.');
          return;
        }
        respond(200, { conversation });
        return;
      }
      const deleted = database.prepare(`
        DELETE FROM mao_conversations
        WHERE conversation_id = ? AND buyer_email = ?
      `).run(conversationId, buyer.email);
      if (!deleted.changes) {
        responseError(response, request, config, 404, 'mao_conversation_not_found', 'Percakapan Mao tidak ditemukan.');
        return;
      }
      respond(200, { ok: true });
      return;
    }

    if (request.method === 'POST' && pathname === '/api/mao/chat') {
      if (rejectOrigin()) return;
      const apiKey = typeof config.groqApiKey === 'string' ? config.groqApiKey.trim() : '';
      if (!apiKey) {
        responseError(
          response,
          request,
          config,
          503,
          'mao_not_configured',
          'Mao belum dikonfigurasi. Admin perlu mengisi GROQ_API_KEY di backend.',
        );
        return;
      }
      const buyer = getBuyerSession(request);
      if (!buyer) {
        responseError(response, request, config, 401, 'buyer_session_invalid', 'Sesi Buyer tidak valid.');
        return;
      }
      try {
        const body = await readJson(request, 4096);
        const message = typeof body?.message === 'string' ? body.message.trim() : '';
        const conversationId = typeof body?.conversationId === 'string'
          ? body.conversationId
          : '';
        if (!message || message.length > MAO_MAX_MESSAGE_LENGTH) {
          responseError(
            response,
            request,
            config,
            400,
            'mao_message_invalid',
            `Pesan Mao harus berisi 1 sampai ${MAO_MAX_MESSAGE_LENGTH} karakter.`,
          );
          return;
        }
        const conversation = database.prepare(`
          SELECT conversation_id FROM mao_conversations
          WHERE conversation_id = ? AND buyer_email = ?
        `).get(conversationId, buyer.email);
        if (!conversation) {
          responseError(response, request, config, 404, 'mao_conversation_not_found', 'Percakapan Mao tidak ditemukan.');
          return;
        }
        const storedHistory = database.prepare(`
          SELECT role, content FROM mao_messages
          WHERE conversation_id = ?
          ORDER BY message_id DESC
          LIMIT ?
        `).all(conversationId, MAO_MAX_HISTORY_MESSAGES).reverse();
        const history = sanitizeMaoHistory(storedHistory);
        const safeHistory = history.filter((item) => (
          item.role !== 'user' || !MAO_PRIVATE_REQUEST_PATTERN.test(item.content)
        ));
        if (MAO_PRIVATE_REQUEST_PATTERN.test(message)) {
          const answer = 'Maaf, Mao tidak dapat mengakses atau membagikan data pribadi, akun, maupun detail pesanan. Informasi tersebut hanya tersedia di dashboard pemilik akun.';
          saveMaoConversationTurn(database, {
            conversationId,
            buyerEmail: buyer.email,
            message,
            answer,
            sources: [],
            timestamp: now(),
          });
          respond(200, {
            answer,
            sources: [],
          });
          return;
        }
        const retrievalQuestion = safeHistory.length && maoTokenize(message).length <= 4
          ? `${safeHistory.slice(-4).map((item) => item.content).join('\n')}\n${message}`
          : message;
        const retrieved = retrieveMaoContext(database, retrievalQuestion);
        const catalogQuestion = /\b(buku|novel|cerpen|penulis|pengarang|penerbit|genre|kategori|sinopsis|stok|harga|isbn|rekomendas|banding|toko|katalog)\b/i.test(message);
        if (!retrieved.length && catalogQuestion) {
          const answer = 'Informasi tersebut belum tersedia di sumber publik BookLoop.';
          saveMaoConversationTurn(database, {
            conversationId,
            buyerEmail: buyer.email,
            message,
            answer,
            sources: [],
            timestamp: now(),
          });
          respond(200, {
            answer,
            sources: [],
          });
          return;
        }
        const contextText = retrieved.length
          ? retrieved.map((document) => `[${document.source}]\n${document.text}`).join('\n\n')
          : 'Tidak ada sumber katalog BookLoop yang cocok untuk pertanyaan ini. Jangan mengarang data katalog, toko, stok, harga, atau transaksi.';
        const model = typeof config.groqModel === 'string' && config.groqModel.trim()
          ? config.groqModel.trim()
          : 'openai/gpt-oss-20b';
        const temperature = Number.isFinite(config.groqTemperature)
          ? Math.min(1, Math.max(0, config.groqTemperature))
          : 0.7;
        const maxTokens = Number.isFinite(config.groqMaxTokens)
          ? Math.min(1000, Math.max(100, Math.floor(config.groqMaxTokens)))
          : 650;
        const groqMessages = [
          {
            role: 'system',
            content: 'Kamu Mao, teman ngobrol dan asisten literasi BookLoop. Berkepribadian ramah, cerdas, ekspresif, santai, dan natural dalam Bahasa Indonesia. Pahami bahasa gaul, singkatan, typo, dan bahasa campuran. Variasikan respons dan boleh memberi reaksi, humor ringan, atau bertanya balik yang relevan. Fokus pada buku, literasi, rekomendasi, dunia cerita, katalog, dan penggunaan BookLoop. Jangan bersikap kasar atau menghina. Gunakan hanya fakta katalog dari KONTEKS PUBLIK untuk informasi judul, penulis, penerbit, ISBN, genre, deskripsi, kondisi, harga, stok, toko, dan status pesanan. Jangan mengarang detail katalog atau klaim sudah membaca isi buku yang tidak tersedia. Bedakan pengetahuan umum dengan data BookLoop. Jika pengguna meminta informasi yang tidak tersedia di konteks, katakan dengan jelas. Jangan meminta atau membocorkan data pribadi, alamat, akun, pesanan, atau detail transaksi pengguna lain. Mao tidak dapat mengubah akun, keranjang, pesanan, katalog, atau tindakan Seller.',
          },
          ...safeHistory.map((item) => ({
            role: item.role,
            content: item.content,
          })),
          {
            role: 'user',
            content: `KONTEKS PUBLIK BOOKLOOP:\n${contextText}\n\nPERTANYAAN TERBARU:\n${message}`,
          },
        ];
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), MAO_REQUEST_TIMEOUT_MS);
        let groqResponse;
        try {
          groqResponse = await groqFetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
            signal: controller.signal,
            body: JSON.stringify({
              model,
              temperature,
              max_tokens: maxTokens,
              messages: groqMessages,
            }),
          });
        } catch (error) {
          clearTimeout(timeout);
          console.error('Mao could not reach the Groq API.', error);
          responseError(
            response,
            request,
            config,
            502,
            'mao_upstream_unavailable',
            error?.name === 'AbortError'
              ? 'Mao sedang butuh waktu lebih lama untuk menjawab. Coba lagi sebentar ya.'
              : 'Mao tidak dapat menghubungi layanan AI saat ini. Coba lagi nanti.',
          );
          return;
        } finally {
          clearTimeout(timeout);
        }
        if (!groqResponse.ok) {
          console.error(`Groq API returned HTTP ${groqResponse.status}.`);
          if (groqResponse.status === 429) {
            responseError(
              response,
              request,
              config,
              429,
              'mao_rate_limited',
              'Mao lagi ramai dipakai. Tunggu sebentar lalu coba lagi ya.',
            );
            return;
          }
          responseError(
            response,
            request,
            config,
            502,
            'mao_upstream_rejected',
            'Layanan AI Mao menolak permintaan. Coba lagi nanti.',
          );
          return;
        }
        let completion;
        try {
          completion = await groqResponse.json();
        } catch (error) {
          console.error('Mao received an invalid response from the Groq API.', error);
          responseError(
            response,
            request,
            config,
            502,
            'mao_upstream_invalid',
            'Respons layanan AI Mao tidak dapat dibaca.',
          );
          return;
        }
        const answer = completion?.choices?.[0]?.message?.content;
        if (typeof answer !== 'string' || !answer.trim()) {
          responseError(
            response,
            request,
            config,
            502,
            'mao_answer_missing',
            'Layanan AI Mao tidak mengembalikan jawaban.',
          );
          return;
        }
        const safeAnswer = answer.trim().slice(0, 4000);
        const sources = retrieved.map((document) => document.source);
        saveMaoConversationTurn(database, {
          conversationId,
          buyerEmail: buyer.email,
          message,
          answer: safeAnswer,
          sources,
          timestamp: now(),
        });
        respond(200, { answer: safeAnswer, sources });
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 500,
          'mao_request_failed',
          error.status ? error.message : 'Permintaan Mao tidak dapat diproses.',
        );
      }
      return;
    }

    const publicBookMatch = pathname.match(/^\/api\/catalog\/([^/]+)$/);
    if (request.method === 'GET' && publicBookMatch) {
      let bookId;
      try {
        bookId = decodeURIComponent(publicBookMatch[1]);
      } catch {
        responseError(response, request, config, 400, 'book_id_invalid', 'ID buku tidak valid.');
        return;
      }
      try {
        const book = findPublicBook(database, bookId);
        if (!book) {
          responseError(
            response,
            request,
            config,
            404,
            'book_not_found',
            'Buku tidak ditemukan di katalog publik.',
          );
          return;
        }
        respond(200, book);
      } catch (error) {
        console.error('BookLoop public book detail could not be read.', error);
        responseError(
          response,
          request,
          config,
          500,
          'book_unavailable',
          'Detail buku tidak dapat dimuat.',
        );
      }
      return;
    }

    if (request.method === 'POST' && pathname === '/api/buyer/register') {
      if (rejectOrigin()) return;
      try {
        const body = await readJson(request);
        const email = normalizeEmail(body?.email);
        const displayName = typeof body?.displayName === 'string' ? body.displayName.trim() : '';
        const password = body?.password;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
          responseError(response, request, config, 400, 'buyer_email_invalid', 'Masukkan alamat email yang valid.');
          return;
        }
        if (displayName.length < 2 || displayName.length > 80) {
          responseError(response, request, config, 400, 'buyer_name_invalid', 'Nama harus terdiri dari 2 hingga 80 karakter.');
          return;
        }
        if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
          responseError(response, request, config, 400, 'buyer_password_invalid', 'Password harus terdiri dari 8 hingga 128 karakter.');
          return;
        }
        if (database.prepare('SELECT email FROM seller_accounts WHERE email = ?').get(email)) {
          responseError(response, request, config, 409, 'buyer_email_reserved', 'Email ini digunakan untuk akun Penjual.');
          return;
        }
        if (database.prepare('SELECT email FROM buyer_accounts WHERE email = ?').get(email)) {
          responseError(response, request, config, 409, 'buyer_email_exists', 'Email sudah terdaftar. Silakan masuk.');
          return;
        }
        const salt = randomBytes(16);
        const passwordHash = `${salt.toString('hex')}:${scryptSync(password, salt, 32).toString('hex')}`;
        const createdAt = now();
        const sessionId = token();
        const expiresAt = createdAt + SESSION_TTL_MS;
        database.exec('BEGIN IMMEDIATE');
        try {
          database.prepare(`
            INSERT INTO buyer_accounts (email, password_hash, display_name, created_at)
            VALUES (?, ?, ?, ?)
          `).run(email, passwordHash, displayName, createdAt);
          database.prepare(`
            INSERT INTO buyer_profiles (email, phone, address, updated_at)
            VALUES (?, '', '', ?)
          `).run(email, createdAt);
          database.prepare(`
            INSERT INTO admin_audit_events (
              actor_email, action, entity_type, entity_id, details_json, created_at
            ) VALUES ('system', 'Buyer terdaftar', 'buyer', ?, '{}', ?)
          `).run(email, createdAt);
          database.prepare(`
            INSERT INTO buyer_sessions (id_hash, email, created_at, expires_at)
            VALUES (?, ?, ?, ?)
          `).run(tokenHash(sessionId), email, createdAt, expiresAt);
          database.exec('COMMIT');
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
        respond(201, {
          email,
          displayName,
          role: 'buyer',
          expiresAt: new Date(expiresAt).toISOString(),
        }, {
          'Set-Cookie': cookieHeader(BUYER_SESSION_COOKIE, sessionId, SESSION_TTL_MS, request, config),
        });
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 400,
          'buyer_registration_failed',
          error.status ? error.message : 'Akun Pembeli tidak dapat dibuat.',
        );
      }
      return;
    }

    if (request.method === 'POST' && pathname === '/api/buyer/login') {
      if (rejectOrigin()) return;
      try {
        const body = await readJson(request);
        const email = normalizeEmail(body?.email);
        const account = database.prepare(`
          SELECT email, password_hash, display_name, account_status
          FROM buyer_accounts
          WHERE email = ?
        `).get(email);
        if (
          !account
          || account.account_status !== 'active'
          || !passwordMatches(body?.password, account.password_hash)
        ) {
          responseError(response, request, config, 401, 'buyer_invalid_credentials', 'Email atau password tidak cocok.');
          return;
        }
        const sessionId = token();
        const createdAt = now();
        const expiresAt = createdAt + SESSION_TTL_MS;
        database.prepare(`
          INSERT INTO buyer_sessions (id_hash, email, created_at, expires_at)
          VALUES (?, ?, ?, ?)
        `).run(tokenHash(sessionId), email, createdAt, expiresAt);
        respond(200, {
          email: account.email,
          displayName: account.display_name,
          role: 'buyer',
          expiresAt: new Date(expiresAt).toISOString(),
        }, {
          'Set-Cookie': cookieHeader(BUYER_SESSION_COOKIE, sessionId, SESSION_TTL_MS, request, config),
        });
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 400,
          'buyer_login_failed',
          error.status ? error.message : 'Login Pembeli tidak dapat diproses.',
        );
      }
      return;
    }

    if (request.method === 'GET' && pathname === '/api/buyer/session') {
      const session = getBuyerSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'buyer_session_invalid', 'Sesi Pembeli sudah berakhir. Silakan masuk kembali.');
        return;
      }
      respond(200, {
        email: session.email,
        displayName: session.display_name,
        role: 'buyer',
        expiresAt: new Date(session.expires_at).toISOString(),
      });
      return;
    }

    if (request.method === 'POST' && pathname === '/api/buyer/logout') {
      if (rejectOrigin()) return;
      const rawSessionId = readCookie(request, BUYER_SESSION_COOKIE);
      database.prepare('DELETE FROM buyer_sessions WHERE id_hash = ?').run(
        rawSessionId ? tokenHash(rawSessionId) : '',
      );
      respond(200, { ok: true }, {
        'Set-Cookie': cookieHeader(BUYER_SESSION_COOKIE, '', 0, request, config),
      });
      return;
    }

    if (request.method === 'GET' && pathname === '/api/buyer/dashboard') {
      const session = getBuyerSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'buyer_session_invalid', 'Sesi Pembeli sudah berakhir. Silakan masuk kembali.');
        return;
      }
      try {
        respond(200, readBuyerDashboard(database, session));
      } catch (error) {
        console.error('BookLoop Buyer dashboard could not be read.', error);
        responseError(response, request, config, 500, 'buyer_dashboard_unavailable', 'Data dashboard Pembeli tidak dapat dimuat.');
      }
      return;
    }

    if (request.method === 'PUT' && pathname === '/api/buyer/profile') {
      if (rejectOrigin()) return;
      const session = getBuyerSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'buyer_session_invalid', 'Sesi Pembeli sudah berakhir. Silakan masuk kembali.');
        return;
      }
      try {
        const body = await readJson(request);
        const displayName = typeof body?.displayName === 'string' ? body.displayName.trim() : '';
        const phone = typeof body?.phone === 'string' ? body.phone.trim() : '';
        const address = typeof body?.address === 'string' ? body.address.trim() : '';
        if (displayName.length < 2 || displayName.length > 80) {
          responseError(response, request, config, 400, 'buyer_name_invalid', 'Nama harus terdiri dari 2 hingga 80 karakter.');
          return;
        }
        if (phone.length > 32 || (phone && !/^[+()\d .-]{6,32}$/.test(phone))) {
          responseError(response, request, config, 400, 'buyer_phone_invalid', 'Nomor telepon tidak valid.');
          return;
        }
        if (address.length > 300) {
          responseError(response, request, config, 400, 'buyer_address_invalid', 'Alamat maksimal 300 karakter.');
          return;
        }
        database.exec('BEGIN IMMEDIATE');
        try {
          database.prepare('UPDATE buyer_accounts SET display_name = ? WHERE email = ?')
            .run(displayName, session.email);
          database.prepare(`
            UPDATE buyer_profiles SET phone = ?, address = ?, updated_at = ?
            WHERE email = ?
          `).run(phone, address, now(), session.email);
          database.prepare(`
            INSERT INTO admin_audit_events (
              actor_email, action, entity_type, entity_id, details_json, created_at
            ) VALUES (?, 'Profil Buyer diperbarui', 'buyer', ?, '{}', ?)
          `).run(session.email, session.email, now());
          database.exec('COMMIT');
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
        respond(200, {
          displayName,
          email: session.email,
          phone,
          address,
        });
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 400,
          'buyer_profile_save_failed',
          error.status ? error.message : 'Profil Pembeli tidak dapat disimpan.',
        );
      }
      return;
    }

    if (request.method === 'POST' && pathname === '/api/buyer/wishlist') {
      if (rejectOrigin()) return;
      const session = getBuyerSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'buyer_session_invalid', 'Sesi Pembeli sudah berakhir. Silakan masuk kembali.');
        return;
      }
      try {
        const body = await readJson(request);
        const bookId = typeof body?.bookId === 'string' ? body.bookId.trim() : '';
        const bookRow = database.prepare(`
          SELECT book_json, approval_status FROM shop_books WHERE book_id = ?
        `)
          .all(bookId)
          [0];
        if (
          !bookId
          || !bookRow
          || (body.saved === true && bookRow.approval_status !== 'approved')
        ) {
          responseError(response, request, config, 404, 'buyer_book_not_found', 'Buku tidak ditemukan di katalog.');
          return;
        }
        if (body.saved === true) {
          database.prepare(`
            INSERT OR IGNORE INTO buyer_wishlist (email, book_id, created_at)
            VALUES (?, ?, ?)
          `).run(session.email, bookId, now());
        } else if (body.saved === false) {
          database.prepare('DELETE FROM buyer_wishlist WHERE email = ? AND book_id = ?')
            .run(session.email, bookId);
        } else {
          responseError(response, request, config, 400, 'buyer_wishlist_action_invalid', 'Aksi wishlist tidak valid.');
          return;
        }
        respond(200, { bookId, saved: body.saved });
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 400,
          'buyer_wishlist_failed',
          error.status ? error.message : 'Wishlist tidak dapat diperbarui.',
        );
      }
      return;
    }

    if (request.method === 'POST' && pathname === '/api/buyer/cart') {
      if (rejectOrigin()) return;
      const session = getBuyerSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'buyer_session_invalid', 'Sesi Pembeli sudah berakhir. Silakan masuk kembali.');
        return;
      }
      try {
        const body = await readJson(request);
        const bookId = typeof body?.bookId === 'string' ? body.bookId.trim() : '';
        const quantity = Number(body?.quantity);
        const bookRow = database.prepare(`
          SELECT book_json, approval_status FROM shop_books WHERE book_id = ?
        `)
          .all(bookId)
          [0];
        const book = bookRow ? JSON.parse(bookRow.book_json) : null;
        if (
          !bookId
          || !bookRow
          || bookRow.approval_status !== 'approved'
          || book.archived
          || book.isPublic === false
        ) {
          responseError(response, request, config, 404, 'buyer_book_not_found', 'Buku tidak tersedia di katalog.');
          return;
        }
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
          responseError(response, request, config, 400, 'buyer_quantity_invalid', 'Jumlah buku harus berupa bilangan bulat antara 1 dan 99.');
          return;
        }
        const current = database.prepare(`
          SELECT quantity FROM buyer_cart WHERE email = ? AND book_id = ?
        `).get(session.email, bookId);
        const nextQuantity = (current?.quantity || 0) + quantity;
        const stock = Number(book.stock);
        if (book.status !== 'available' || !Number.isInteger(stock) || nextQuantity > stock) {
          responseError(response, request, config, 409, 'buyer_stock_unavailable', 'Jumlah melebihi stok buku yang tersedia.');
          return;
        }
        database.prepare(`
          INSERT INTO buyer_cart (email, book_id, quantity, updated_at)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(email, book_id) DO UPDATE SET
            quantity = excluded.quantity,
            updated_at = excluded.updated_at
        `).run(session.email, bookId, nextQuantity, now());
        respond(200, { bookId, quantity: nextQuantity });
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 400,
          'buyer_cart_failed',
          error.status ? error.message : 'Keranjang tidak dapat diperbarui.',
        );
      }
      return;
    }

    const buyerCartItemMatch = pathname.match(/^\/api\/buyer\/cart\/([^/]+)$/);
    if (request.method === 'DELETE' && buyerCartItemMatch) {
      if (rejectOrigin()) return;
      const session = getBuyerSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'buyer_session_invalid', 'Sesi Pembeli sudah berakhir. Silakan masuk kembali.');
        return;
      }
      let bookId;
      try {
        bookId = decodeURIComponent(buyerCartItemMatch[1]);
      } catch {
        responseError(response, request, config, 400, 'buyer_book_id_invalid', 'ID buku tidak valid.');
        return;
      }
      database.prepare('DELETE FROM buyer_cart WHERE email = ? AND book_id = ?')
        .run(session.email, bookId);
      respond(200, { bookId, removed: true });
      return;
    }

    const guestQuoteMatch = (
      (request.method === 'POST' && pathname === '/api/buyer/guest/quote')
      || (request.method === 'POST' && pathname === '/api/checkout/quote')
    );
    if (guestQuoteMatch) {
      if (rejectOrigin()) return;
      try {
        const body = await readJson(request);
        const walletAddress = typeof body?.walletAddress === 'string' ? body.walletAddress.trim() : '';
        if (!decodeBase58(walletAddress)) {
          responseError(response, request, config, 400, 'buyer_wallet_invalid', 'Alamat wallet pembeli tidak valid.');
          return;
        }
        const shipping = {
          recipientName: typeof body.recipientName === 'string' ? body.recipientName.trim() : '',
          recipientPhone: typeof body.recipientPhone === 'string' ? body.recipientPhone.trim() : '',
          shippingAddress: typeof body.shippingAddress === 'string' ? body.shippingAddress.trim() : '',
          shippingCity: typeof body.shippingCity === 'string' ? body.shippingCity.trim() : '',
          shippingDistrict: typeof body.shippingDistrict === 'string' ? body.shippingDistrict.trim() : '',
          shippingPostalCode: typeof body.shippingPostalCode === 'string' ? body.shippingPostalCode.trim() : '',
          orderNote: typeof body.orderNote === 'string' ? body.orderNote.trim() : '',
        };
        if (
          shipping.recipientName.length < 2
          || !/^[+()\d .-]{6,32}$/.test(shipping.recipientPhone)
          || shipping.shippingAddress.length < 8
          || shipping.shippingCity.length < 2
          || shipping.shippingDistrict.length < 2
          || !/^\d{5}$/.test(shipping.shippingPostalCode)
          || shipping.orderNote.length > 300
        ) {
          responseError(response, request, config, 400, 'buyer_shipping_invalid', 'Informasi pengiriman checkout tidak lengkap atau tidak valid.');
          return;
        }
        const itemInput = Array.isArray(body.items) ? body.items : (
          Array.isArray(body.bookIds) ? body.bookIds.map((bookId) => ({ bookId, quantity: 1 })) : []
        );
        if (!itemInput.length || itemInput.length > 100) {
          responseError(response, request, config, 400, 'buyer_checkout_books_invalid', 'Daftar buku checkout tidak valid.');
          return;
        }
        const prepared = [];
        const shopIds = new Set();
        for (const input of itemInput) {
          const bookId = typeof input === 'string' ? input : input?.bookId;
          const quantity = typeof input === 'string' ? 1 : Number(input?.quantity);
          if (typeof bookId !== 'string' || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
            responseError(response, request, config, 400, 'buyer_checkout_books_invalid', 'Buku atau jumlah checkout tidak valid.');
            return;
          }
          const rows = database.prepare('SELECT shop_id, book_json, approval_status FROM shop_books WHERE book_id = ?').all(bookId);
          const row = rows[0];
          const book = row ? JSON.parse(row.book_json) : null;
          const stock = Number(book?.stock);
          const price = Number(book?.price);
          if (!row || row.approval_status !== 'approved' || !book || book.archived || book.status !== 'available' || stock < quantity || !Number.isSafeInteger(price) || price < 0) {
            responseError(response, request, config, 409, 'buyer_checkout_stock_changed', `Stok atau data buku "${book?.title || bookId}" sudah berubah.`);
            return;
          }
          shopIds.add(row.shop_id);
          prepared.push({ book, quantity, unitPrice: price, shopId: row.shop_id });
        }
        if (shopIds.size !== 1) {
          responseError(response, request, config, 409, 'multi_seller_checkout_unsupported', 'Keranjang saat ini berisi buku dari beberapa Seller. Pembelian aman untuk banyak Seller belum didukung dan belum diproses.');
          return;
        }
        const shopId = [...shopIds][0];
        const recipient = database.prepare(`
          SELECT sa.wallet_address
          FROM seller_accounts sa
          LEFT JOIN seller_wallet_bindings wb ON wb.email = sa.email
          WHERE sa.shop_id = ? AND sa.account_status = 'active'
          ORDER BY sa.email
          LIMIT 1
        `).get(shopId);
        const recipientAddress = recipient?.wallet_address
          || (shopId === 'simpul-aksara' ? config.sellerWalletAddress : '');
        if (!decodeBase58(recipientAddress)) {
          responseError(response, request, config, 503, 'seller_wallet_not_configured', 'Wallet penerima Seller belum dikonfigurasi dengan benar.');
          return;
        }
        const subtotal = prepared.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
        if (!Number.isSafeInteger(subtotal)) {
          responseError(response, request, config, 400, 'buyer_checkout_total_invalid', 'Total pembayaran tidak valid.');
          return;
        }
        if (!Number.isFinite(config.solanaIdrPerSol) || config.solanaIdrPerSol <= 0) {
          responseError(response, request, config, 503, 'solana_price_not_configured', 'Nilai konversi IDR/SOL belum dikonfigurasi. Pembayaran nyata belum dapat diproses.');
          return;
        }
        const shippingFee = 0;
        const total = subtotal + shippingFee;
        const lamports = Math.round((total / config.solanaIdrPerSol) * 1_000_000_000);
        if (!Number.isSafeInteger(lamports) || lamports <= 0) {
          responseError(response, request, config, 400, 'buyer_checkout_total_invalid', 'Nominal blockchain tidak valid.');
          return;
        }
        respond(200, {
          network: config.network,
          walletBuyer: walletAddress,
          walletRecipient: recipientAddress,
          shopId,
          items: prepared.map(({ book, quantity, unitPrice, shopId: itemShopId }) => ({
            bookId: book.id,
            title: book.title,
            coverVariant: book.coverVariant,
            shopId: itemShopId,
            quantity,
            unitPrice,
            lineTotal: unitPrice * quantity,
          })),
          subtotal,
          shippingFee,
          total,
          lamports,
          shipping,
          memo: `BOOKLOOP:${randomUUID()}`,
        });
      } catch (error) {
        console.error('Guest checkout quote could not be created.', error);
        responseError(response, request, config, 500, 'buyer_checkout_quote_failed', 'Ringkasan pembayaran tidak dapat dibuat.');
      }
      return;
    }

    const guestPrepareMatch = (
      (request.method === 'POST' && pathname === '/api/buyer/guest/checkout/prepare')
      || (request.method === 'POST' && pathname === '/api/checkout/prepare')
    );
    if (guestPrepareMatch) {
      if (rejectOrigin()) return;
      try {
        const body = await readJson(request);
        const idempotencyKey = typeof body?.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
        if (!/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey)) {
          responseError(response, request, config, 400, 'idempotency_key_invalid', 'Kunci idempotency checkout tidak valid.');
          return;
        }
        const existing = database.prepare('SELECT order_id FROM guest_orders WHERE idempotency_key = ?').get(idempotencyKey);
        if (existing) {
          const tracking = database.prepare('SELECT tracking_token_hash FROM guest_orders WHERE order_id = ?').get(existing.order_id);
          respond(200, { orderId: existing.order_id, reused: true, trackingToken: null });
          return;
        }
        const quote = body.quote;
        const walletAddress = typeof quote?.walletBuyer === 'string' ? quote.walletBuyer : '';
        const recipientAddress = typeof quote?.walletRecipient === 'string' ? quote.walletRecipient : '';
        if (!decodeBase58(walletAddress) || !decodeBase58(recipientAddress)) {
          responseError(response, request, config, 400, 'buyer_wallet_invalid', 'Identitas wallet pada ringkasan tidak valid.');
          return;
        }
        const shipping = quote?.shipping || {};
        const requiredShipping = [
          shipping.recipientName,
          shipping.recipientPhone,
          shipping.shippingAddress,
          shipping.shippingCity,
          shipping.shippingDistrict,
          shipping.shippingPostalCode,
        ].every((value) => typeof value === 'string' && value.trim());
        if (!requiredShipping || !Array.isArray(quote?.items) || !quote.items.length) {
          responseError(response, request, config, 400, 'buyer_checkout_quote_invalid', 'Ringkasan checkout tidak lengkap.');
          return;
        }
        const shopIds = new Set(quote.items.map((item) => item.shopId));
        if (shopIds.size !== 1) {
          responseError(response, request, config, 409, 'multi_seller_checkout_unsupported', 'Checkout multi-Seller tidak diproses.');
          return;
        }
        const expectedRecipient = database.prepare(`
          SELECT sa.wallet_address
          FROM seller_accounts sa
          LEFT JOIN seller_wallet_bindings wb ON wb.email = sa.email
          WHERE sa.shop_id = ? AND sa.account_status = 'active'
          LIMIT 1
        `).get([...shopIds][0]);
        const serverRecipient = expectedRecipient?.wallet_address
          || (quote.items[0].shopId === 'simpul-aksara' ? config.sellerWalletAddress : '');
        if (serverRecipient !== recipientAddress) {
          responseError(response, request, config, 409, 'seller_wallet_changed', 'Wallet penerima Seller berubah. Buat ringkasan baru.');
          return;
        }
        let subtotal = 0;
        const preparedItems = [];
        for (const quoteItem of quote.items) {
          const row = database.prepare('SELECT shop_id, book_json, approval_status FROM shop_books WHERE book_id = ?').get(quoteItem.bookId);
          const book = row ? JSON.parse(row.book_json) : null;
          const quantity = Number(quoteItem.quantity);
          const price = Number(book?.price);
          if (!row || row.approval_status !== 'approved' || !book || Number(book.stock) < quantity
            || !Number.isInteger(quantity) || quantity < 1
            || !Number.isSafeInteger(price) || price !== Number(quoteItem.unitPrice)) {
            responseError(response, request, config, 409, 'buyer_checkout_quote_changed', 'Harga atau stok berubah. Buat ringkasan baru.');
            return;
          }
          subtotal += price * quantity;
          preparedItems.push({ book, quantity, price, shopId: row.shop_id });
        }
        if (subtotal !== Number(quote.subtotal) || subtotal + 0 !== Number(quote.total)) {
          responseError(response, request, config, 409, 'buyer_checkout_total_changed', 'Nominal pembayaran berubah. Buat ringkasan baru.');
          return;
        }
        if (!Number.isFinite(config.solanaIdrPerSol) || config.solanaIdrPerSol <= 0) {
          responseError(response, request, config, 503, 'solana_price_not_configured', 'Konfigurasi nilai SOL belum tersedia.');
          return;
        }
        const serverLamports = Math.round((subtotal / config.solanaIdrPerSol) * 1_000_000_000);
        if (serverLamports !== Number(quote.lamports)) {
          responseError(response, request, config, 409, 'buyer_checkout_lamports_changed', 'Nominal blockchain tidak sesuai dengan backend.');
          return;
        }
        const timestamp = now();
        const orderId = `BLG-${timestamp}-${randomBytes(4).toString('hex').toUpperCase()}`;
        const trackingToken = token();
        database.exec('BEGIN IMMEDIATE');
        try {
          database.prepare(`
            INSERT INTO guest_orders (
              order_id, tracking_token_hash, wallet_address, recipient_name, recipient_phone,
              shipping_address, shipping_city, shipping_district, shipping_postal_code, order_note,
              subtotal, shipping_fee, total, payment_status, payment_method, network,
              transaction_signature, confirmed_at, status, rejection_reason, refund_status,
              refund_signature, refund_confirmed_at, idempotency_key, created_at, status_updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'Pending', 'solana', ?, NULL, NULL,
              'Awaiting Seller Approval', '', '', NULL, NULL, ?, ?, ?)
          `).run(
            orderId, tokenHash(trackingToken), walletAddress,
            shipping.recipientName.trim(), shipping.recipientPhone.trim(),
            shipping.shippingAddress.trim(), shipping.shippingCity.trim(),
            shipping.shippingDistrict.trim(), shipping.shippingPostalCode.trim(),
            typeof shipping.orderNote === 'string' ? shipping.orderNote.trim() : '',
            Number(subtotal), Number(subtotal), String(config.network || 'devnet'),
            String(idempotencyKey), Number(timestamp), Number(timestamp),
          );
          const insertItem = database.prepare(`
            INSERT INTO guest_order_items (order_id, book_id, shop_id, item_json, unit_price, quantity)
            VALUES (?, ?, ?, ?, ?, ?)
          `);
          for (const item of preparedItems) {
            insertItem.run(
              orderId, item.book.id, item.shopId,
              JSON.stringify({ ...item.book, price: item.price }),
              item.price, item.quantity,
            );
          }
          database.prepare(`
            INSERT INTO guest_order_status_history (order_id, status, actor_role, note, created_at)
            VALUES (?, 'Awaiting Seller Approval', 'buyer', 'Pesanan ditunggu konfirmasi pembayaran.', ?)
          `).run(orderId, timestamp);
          database.exec('COMMIT');
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
        respond(201, {
          orderId,
          trackingToken,
          network: config.network,
          walletRecipient: recipientAddress,
          lamports: serverLamports,
          memo: typeof quote.memo === 'string' ? quote.memo : `BOOKLOOP:${orderId}`,
          paymentStatus: 'Pending',
          orderStatus: 'Awaiting Seller Approval',
        });
      } catch (error) {
        if (error.status) {
          responseError(response, request, config, error.status, error.code || 'buyer_checkout_prepare_failed', error.message);
        } else {
          console.error('Guest checkout could not be prepared.', error);
          responseError(response, request, config, 500, 'buyer_checkout_prepare_failed', 'Pesanan checkout tidak dapat disiapkan.');
        }
      }
      return;
    }

    const guestConfirmMatch = (
      (request.method === 'POST' && pathname === '/api/buyer/guest/checkout/confirm')
      || (request.method === 'POST' && pathname === '/api/checkout/confirm')
    );
    if (guestConfirmMatch) {
      if (rejectOrigin()) return;
      try {
        const body = await readJson(request);
        const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';
        const trackingToken = typeof body?.trackingToken === 'string' ? body.trackingToken.trim() : '';
        const signature = typeof body?.signature === 'string' ? body.signature.trim() : '';
        if (!orderId || !trackingToken || !signature) {
          responseError(response, request, config, 400, 'buyer_payment_confirmation_invalid', 'ID pesanan, token pelacakan, dan signature wajib diisi.');
          return;
        }
        const order = database.prepare(`
          SELECT * FROM guest_orders
          WHERE order_id = ? AND tracking_token_hash = ?
        `).get(orderId, tokenHash(trackingToken));
        if (!order) {
          responseError(response, request, config, 404, 'guest_order_not_found', 'Pesanan atau token pelacakan tidak valid.');
          return;
        }
        if (order.payment_status === 'Confirmed') {
          respond(200, {
            orderId,
            paymentStatus: 'Confirmed',
            orderStatus: order.status,
            signature: order.transaction_signature,
            reused: true,
          });
          return;
        }
        const lamports = Math.round((Number(order.total) / config.solanaIdrPerSol) * 1_000_000_000);
        const verification = await verifySolanaPayment(
          config,
          signature,
          order.wallet_address,
          database.prepare(`
            SELECT sa.wallet_address
            FROM seller_accounts sa
            JOIN guest_order_items i ON i.shop_id = sa.shop_id
            WHERE i.order_id = ?
            LIMIT 1
          `).get(orderId)?.wallet_address || config.sellerWalletAddress,
          lamports,
        );
        if (!verification.ok) {
          const status = verification.status;
          database.prepare(`
            UPDATE guest_orders SET payment_status = ?,
              transaction_signature = CASE WHEN ? <> '' THEN ? ELSE transaction_signature END,
              status_updated_at = ?
            WHERE order_id = ?
          `).run(status, signature, signature, now(), orderId);
          database.prepare(`
            INSERT OR REPLACE INTO payment_transactions (
              signature, order_id, direction, wallet_from, wallet_to, network, nominal,
              status, confirmed_at, raw_result_json, created_at, updated_at
            ) VALUES (?, ?, 'payment', ?, ?, ?, ?, ?, NULL, ?, ?, ?)
          `).run(
            signature, orderId, order.wallet_address,
            config.sellerWalletAddress, config.network, lamports,
            status, JSON.stringify({ reason: verification.reason }),
            now(), now(),
          );
          respond(status === 'Pending' ? 202 : 422, {
            orderId,
            paymentStatus: status,
            orderStatus: order.status,
            signature,
            reason: verification.reason,
          });
          return;
        }
        const timestamp = now();
        database.exec('BEGIN IMMEDIATE');
        try {
          const items = database.prepare(`
            SELECT book_id, shop_id, quantity FROM guest_order_items WHERE order_id = ?
          `).all(orderId);
          for (const item of items) {
            const row = database.prepare(`
              SELECT book_json FROM shop_books WHERE shop_id = ? AND book_id = ?
              AND approval_status = 'approved'
            `).get(item.shop_id, item.book_id);
            if (!row) throw Object.assign(new Error('Buku pesanan tidak tersedia.'), { status: 409 });
            const book = JSON.parse(row.book_json);
            if (Number(book.stock) < item.quantity) {
              throw Object.assign(new Error(`Stok buku "${book.title}" tidak mencukupi.`), { status: 409 });
            }
            const updated = { ...book, stock: Number(book.stock) - item.quantity };
            database.prepare(`
              UPDATE shop_books SET book_json = ?, updated_at = ? WHERE shop_id = ? AND book_id = ?
            `).run(JSON.stringify(updated), timestamp, item.shop_id, item.book_id);
          }
          database.prepare(`
            UPDATE guest_orders
            SET payment_status = 'Confirmed', transaction_signature = ?, confirmed_at = ?,
                status_updated_at = ?
            WHERE order_id = ? AND payment_status != 'Confirmed'
          `).run(signature, timestamp, timestamp, orderId);
          database.prepare(`
            INSERT OR REPLACE INTO payment_transactions (
              signature, order_id, direction, wallet_from, wallet_to, network, nominal,
              status, confirmed_at, raw_result_json, created_at, updated_at
            ) VALUES (?, ?, 'payment', ?, ?, ?, ?, 'Confirmed', ?, ?, ?, ?)
          `).run(
            signature, orderId, order.wallet_address,
            database.prepare(`
              SELECT sa.wallet_address
              FROM seller_accounts sa
              JOIN guest_order_items i ON i.shop_id = sa.shop_id
              WHERE i.order_id = ?
              LIMIT 1
            `).get(orderId)?.wallet_address || config.sellerWalletAddress,
            config.network, lamports, timestamp,
            JSON.stringify({ verified: true, reason: verification.reason }),
            timestamp, timestamp,
          );
          database.prepare(`
            INSERT INTO guest_order_status_history (order_id, status, actor_role, note, created_at)
            VALUES (?, 'Awaiting Seller Approval', 'system', 'Pembayaran Solana terverifikasi.', ?)
          `).run(orderId, timestamp);
          database.exec('COMMIT');
        } catch (error) {
          database.exec('ROLLBACK');
          if (error.status) {
            responseError(response, request, config, error.status, 'guest_stock_confirm_failed', error.message);
          } else {
            console.error('Guest payment confirmation could not reserve stock.', error);
            responseError(response, request, config, 500, 'guest_payment_confirm_failed', 'Konfirmasi pembayaran tidak dapat disimpan.');
          }
          return;
        }
        respond(200, {
          orderId,
          paymentStatus: 'Confirmed',
          orderStatus: 'Awaiting Seller Approval',
          signature,
          reason: verification.reason,
        });
      } catch (error) {
        console.error('Guest payment confirmation failed.', error);
        responseError(response, request, config, 500, 'guest_payment_confirm_failed', 'Verifikasi pembayaran gagal.');
      }
      return;
    }

    const guestTrackMatch = pathname.match(/^\/api\/buyer\/track\/([^/]+)$/);
    if (guestTrackMatch && request.method === 'POST') {
      try {
        const body = await readJson(request);
        const trackingToken = typeof body?.trackingToken === 'string' ? body.trackingToken.trim() : '';
        const orderId = decodeURIComponent(guestTrackMatch[1]);
        if (!trackingToken) {
          responseError(response, request, config, 400, 'tracking_token_required', 'Token pelacakan diperlukan.');
          return;
        }
        const order = database.prepare(`
          SELECT * FROM guest_orders
          WHERE order_id = ? AND tracking_token_hash = ?
        `).get(orderId, tokenHash(trackingToken));
        if (!order) {
          responseError(response, request, config, 404, 'guest_order_not_found', 'Pesanan tidak ditemukan atau token tidak valid.');
          return;
        }
        const items = database.prepare(`
          SELECT book_id, shop_id, item_json, unit_price, quantity
          FROM guest_order_items WHERE order_id = ? ORDER BY id
        `).all(orderId).map((item) => {
          const snapshot = JSON.parse(item.item_json);
          return {
            bookId: item.book_id,
            title: snapshot.title || item.book_id,
            shopId: item.shop_id,
            quantity: item.quantity,
            unitPrice: item.unit_price,
          };
        });
        const history = database.prepare(`
          SELECT status, actor_role, note, created_at
          FROM guest_order_status_history
          WHERE order_id = ? ORDER BY created_at, id
        `).all(orderId);
        respond(200, {
          orderId: order.order_id,
          recipientName: order.recipient_name,
          recipientPhone: order.recipient_phone,
          shippingAddress: order.shipping_address,
          shippingCity: order.shipping_city,
          shippingDistrict: order.shipping_district,
          shippingPostalCode: order.shipping_postal_code,
          orderNote: order.order_note,
          walletBuyer: order.wallet_address,
          subtotal: order.subtotal,
          shippingFee: order.shipping_fee,
          total: order.total,
          network: order.network,
          transactionSignature: order.transaction_signature,
          paymentStatus: order.payment_status,
          status: order.status,
          rejectionReason: order.rejection_reason,
          refundStatus: order.refund_status,
          refundSignature: order.refund_signature,
          createdAt: new Date(order.created_at).toISOString(),
          statusUpdatedAt: new Date(order.status_updated_at).toISOString(),
          items,
          statusHistory: history.map((event) => ({
            status: event.status,
            actorRole: event.actor_role,
            note: event.note,
            createdAt: new Date(event.created_at).toISOString(),
          })),
        });
      } catch (error) {
        console.error('Guest tracking request failed.', error);
        responseError(response, request, config, 500, 'guest_tracking_failed', 'Pelacakan pesanan tidak dapat dimuat.');
      }
      return;
    }

    const guestRefundMatch = pathname.match(/^\/api\/buyer\/track\/([^/]+)\/refund\/confirm$/);
    if (guestRefundMatch && request.method === 'POST') {
      if (rejectOrigin()) return;
      try {
        const orderId = decodeURIComponent(guestRefundMatch[1]);
        const body = await readJson(request);
        const trackingToken = typeof body?.trackingToken === 'string' ? body.trackingToken.trim() : '';
        const signature = typeof body?.signature === 'string' ? body.signature.trim() : '';
        if (!trackingToken || !signature) {
          responseError(response, request, config, 400, 'refund_confirmation_invalid', 'Token pelacakan dan signature refund wajib diisi.');
          return;
        }
        const order = database.prepare(`
          SELECT * FROM guest_orders
          WHERE order_id = ? AND tracking_token_hash = ?
        `).get(orderId, tokenHash(trackingToken));
        if (!order) {
          responseError(response, request, config, 404, 'guest_order_not_found', 'Pesanan atau token pelacakan tidak valid.');
          return;
        }
        if (order.status !== 'Rejected' || order.refund_status !== 'Refund Pending') {
          responseError(response, request, config, 409, 'refund_not_required', 'Refund tidak tersedia untuk status pesanan saat ini.');
          return;
        }
        const sellerAddress = database.prepare(`
          SELECT sa.wallet_address
          FROM seller_accounts sa
          JOIN guest_order_items i ON i.shop_id = sa.shop_id
          WHERE i.order_id = ? LIMIT 1
        `).get(orderId)?.wallet_address || config.sellerWalletAddress;
        const lamports = Math.round((Number(order.total) / config.solanaIdrPerSol) * 1_000_000_000);
        const verification = await verifySolanaPayment(
          config,
          signature,
          sellerAddress,
          order.wallet_address,
          lamports,
        );
        if (!verification.ok) {
          respond(verification.status === 'Pending' ? 202 : 422, {
            refundStatus: verification.status === 'Pending' ? 'Refund Pending' : order.refund_status,
            signature,
            reason: verification.reason,
          });
          return;
        }
        const timestamp = now();
        database.exec('BEGIN IMMEDIATE');
        try {
          database.prepare(`
            UPDATE guest_orders
            SET refund_status = 'Refunded', refund_signature = ?, refund_confirmed_at = ?, status_updated_at = ?
            WHERE order_id = ?
          `).run(signature, timestamp, timestamp, orderId);
          database.prepare(`
            INSERT OR REPLACE INTO payment_transactions (
              signature, order_id, direction, wallet_from, wallet_to, network, nominal,
              status, confirmed_at, raw_result_json, created_at, updated_at
            ) VALUES (?, ?, 'refund', ?, ?, ?, ?, 'Refunded', ?, ?, ?, ?)
          `).run(
            signature, orderId, sellerAddress, order.wallet_address, config.network,
            lamports, timestamp, JSON.stringify({ verified: true }),
            timestamp, timestamp,
          );
          database.exec('COMMIT');
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
        respond(200, {
          refundStatus: 'Refunded',
          refundSignature: signature,
          reason: verification.reason,
        });
      } catch (error) {
        console.error('Guest refund verification failed.', error);
        responseError(response, request, config, 500, 'refund_verification_failed', 'Verifikasi refund gagal.');
      }
      return;
    }

    if (request.method === 'POST' && pathname === '/api/buyer/checkout') {
      if (rejectOrigin()) return;
      const session = getBuyerSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'buyer_session_invalid', 'Sesi Pembeli sudah berakhir. Silakan masuk kembali.');
        return;
      }
      try {
        const body = await readJson(request);
        const recipientName = typeof body?.recipientName === 'string' ? body.recipientName.trim() : '';
        const recipientPhone = typeof body?.recipientPhone === 'string' ? body.recipientPhone.trim() : '';
        const shippingAddress = typeof body?.shippingAddress === 'string' ? body.shippingAddress.trim() : '';
        const shippingCity = typeof body?.shippingCity === 'string' ? body.shippingCity.trim() : '';
        const shippingDistrict = typeof body?.shippingDistrict === 'string' ? body.shippingDistrict.trim() : '';
        const shippingPostalCode = typeof body?.shippingPostalCode === 'string'
          ? body.shippingPostalCode.trim()
          : '';
        const orderNote = typeof body?.orderNote === 'string' ? body.orderNote.trim() : '';
        const paymentMethod = body?.paymentMethod;
        const selectedBookIds = body?.bookIds;
        if (
          selectedBookIds !== undefined
          && (
            !Array.isArray(selectedBookIds)
            || selectedBookIds.length === 0
            || selectedBookIds.some((bookId) => (
              typeof bookId !== 'string' || !bookId.trim() || bookId.length > 128
            ))
            || new Set(selectedBookIds).size !== selectedBookIds.length
          )
        ) {
          responseError(response, request, config, 400, 'buyer_checkout_books_invalid', 'Pilihan buku untuk checkout tidak valid.');
          return;
        }
        if (
          recipientName.length < 2
          || recipientName.length > 80
          || !/^[+()\d .-]{6,32}$/.test(recipientPhone)
          || shippingAddress.length < 8
          || shippingAddress.length > 300
          || shippingCity.length < 2
          || shippingCity.length > 80
          || shippingDistrict.length < 2
          || shippingDistrict.length > 100
          || !/^\d{5}$/.test(shippingPostalCode)
          || orderNote.length > 300
        ) {
          responseError(response, request, config, 400, 'buyer_shipping_invalid', 'Nama, nomor telepon, alamat, kota, kecamatan, atau kode pos pengiriman tidak valid.');
          return;
        }
        if (paymentMethod !== 'simulasi') {
          responseError(response, request, config, 400, 'buyer_payment_method_invalid', 'Metode pembayaran tidak valid.');
          return;
        }
        const orderId = `BL-${now()}-${randomBytes(3).toString('hex').toUpperCase()}`;
        const createdAt = now();
        const groupedItems = new Map();
        database.exec('BEGIN IMMEDIATE');
        try {
          const cart = database.prepare(`
            SELECT book_id, quantity FROM buyer_cart WHERE email = ? ORDER BY book_id
          `).all(session.email);
          if (!cart.length) {
            const error = new Error('Keranjang masih kosong.');
            error.status = 409;
            throw error;
          }
          const cartToCheckout = selectedBookIds === undefined
            ? cart
            : cart.filter((cartItem) => selectedBookIds.includes(cartItem.book_id));
          if (
            selectedBookIds !== undefined
            && cartToCheckout.length !== selectedBookIds.length
          ) {
            const error = new Error('Pilihan buku berubah. Perbarui keranjang sebelum checkout.');
            error.status = 409;
            throw error;
          }
          const preparedItems = cartToCheckout.map((cartItem) => {
            const rows = database.prepare(`
              SELECT book_json, approval_status FROM shop_books WHERE book_id = ?
            `)
              .all(cartItem.book_id);
            const bookRow = rows[0];
            const book = bookRow ? JSON.parse(bookRow.book_json) : null;
            const stock = Number(book?.stock);
            const price = Number(book?.price);
            if (
              !book
              || bookRow.approval_status !== 'approved'
              || book.archived
              || book.isPublic === false
              || book.status !== 'available'
              || !Number.isInteger(stock)
              || cartItem.quantity > stock
              || !Number.isSafeInteger(price)
              || price < 0
            ) {
              const error = new Error(`Stok atau harga buku "${book?.title || cartItem.book_id}" sudah berubah. Perbarui keranjang sebelum checkout.`);
              error.status = 409;
              throw error;
            }
            const shopItems = groupedItems.get(book.shopId) || [];
            const purchaseCopies = readPurchasableBookCopies(
              database,
              book,
              cartItem.quantity,
            );
            shopItems.push({
              ...book,
              quantity: cartItem.quantity,
              unitPrice: price,
              purchaseCopies,
            });
            groupedItems.set(book.shopId, shopItems);
            return { book, quantity: cartItem.quantity, price, purchaseCopies };
          });
          const total = preparedItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
          if (!Number.isSafeInteger(total)) {
            const error = new Error('Total pembayaran melebihi batas yang didukung.');
            error.status = 400;
            throw error;
          }
          database.prepare(`
            INSERT INTO buyer_orders (
              order_id, buyer_email, recipient_name, recipient_phone, shipping_address,
              shipping_city, shipping_district, shipping_postal_code, order_note,
              payment_method, payment_status, total, is_demo, created_at, status,
              rejection_reason, status_updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'simulasi', ?, 0, ?, 'pending', '', ?)
          `).run(
            orderId,
            session.email,
            recipientName,
            recipientPhone,
            shippingAddress,
            shippingCity,
            shippingDistrict,
            shippingPostalCode,
            orderNote,
            paymentMethod,
            total,
            createdAt,
            createdAt,
          );
          database.prepare(`
            INSERT INTO buyer_order_status_events (order_id, status, actor_role, note, created_at)
            VALUES (?, 'pending', 'buyer', 'Pesanan dibuat.', ?)
          `).run(orderId, createdAt);
            database.prepare(`
              INSERT INTO admin_audit_events (
                actor_email, action, entity_type, entity_id, details_json, created_at
              ) VALUES (?, 'Pesanan dibuat', 'order', ?, ?, ?)
            `).run(
              session.email,
              orderId,
              JSON.stringify({ message: `Total Rp ${total.toLocaleString('id-ID')}.` }),
              createdAt,
            );
          const insertItem = database.prepare(`
            INSERT INTO buyer_order_items (
              order_id, book_id, shop_id, item_json, unit_price, quantity
            ) VALUES (?, ?, ?, ?, ?, ?)
          `);
          const updateBook = database.prepare(`
            UPDATE shop_books SET book_json = ?, updated_at = ?
            WHERE shop_id = ? AND book_id = ?
          `);
          const insertOwnershipEvent = database.prepare(`
            INSERT INTO book_ownership_events (
              order_id, order_item_id, book_id, digital_id, shop_id, buyer_email,
              buyer_name_snapshot, transaction_id, hash, quantity, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'reserved', ?)
          `);
          const buyerAccount = database.prepare(`
            SELECT display_name FROM buyer_accounts WHERE email = ?
          `).get(session.email);
          for (const item of preparedItems) {
            const purchaseCopies = item.purchaseCopies;
            const snapshot = {
              ...item.book,
              digitalId: purchaseCopies[0]?.digitalId || '',
              ownershipHistory: [],
              stock: Number(item.book.stock),
              price: item.price,
              copies: purchaseCopies,
              purchasedCopies: purchaseCopies,
            };
            const insertedItem = insertItem.run(
              orderId,
              item.book.id,
              item.book.shopId,
              JSON.stringify(snapshot),
              item.price,
              item.quantity,
            );
            const orderItemId = insertedItem.lastInsertRowid;
            const ownershipCopies = purchaseCopies.length
              ? purchaseCopies.map((copy) => ({
                digitalId: copy.digitalId,
                hash: copy.hash,
                quantity: 1,
              }))
              : [{ digitalId: '', hash: '', quantity: item.quantity }];
            for (const copy of ownershipCopies) {
              insertOwnershipEvent.run(
                orderId,
                orderItemId,
                item.book.id,
                copy.digitalId,
                item.book.shopId,
                session.email,
                buyerAccount?.display_name || '',
                `${orderId}-${item.book.shopId}`,
                copy.hash,
                copy.quantity,
                createdAt,
              );
            }
            const updatedBook = {
              ...item.book,
              stock: Number(item.book.stock) - item.quantity,
            };
            if (purchaseCopies.length && Array.isArray(item.book.copies)) {
              const purchasedCopyIds = new Set(purchaseCopies.map((copy) => copy.digitalId));
              updatedBook.copies = item.book.copies.filter(
                (copy) => !purchasedCopyIds.has(copy.digitalId),
              );
              updatedBook.digitalId = updatedBook.copies[0]?.digitalId || '';
            }
            updateBook.run(
              JSON.stringify(updatedBook),
              createdAt,
              item.book.shopId,
              item.book.id,
            );
          }
          const insertSeller = database.prepare(`
            INSERT INTO buyer_order_sellers (
              order_id, shop_id, transaction_id, processing_status,
              shipping_status, tracking_code
            ) VALUES (?, ?, ?, ?, ?, ?)
          `);
          for (const [shopId, items] of groupedItems) {
            const transactionId = `${orderId}-${shopId}`;
            const trackingCode = `BL-${randomBytes(5).toString('hex').toUpperCase()}`;
            insertSeller.run(
              orderId,
              shopId,
              transactionId,
              'Menunggu diproses',
              'Menunggu pengiriman',
              trackingCode,
            );
          }
          const simpulData = database.prepare(`
            SELECT transactions_json FROM seller_shop_data WHERE shop_id = 'simpul-aksara'
          `).get();
          if (!simpulData) throw new Error('Data Seller Simpul Aksara untuk pesanan tidak ditemukan.');
          const simpulTransactions = JSON.parse(simpulData.transactions_json);
          const trackingCodes = database.prepare(`
            SELECT tracking_code FROM buyer_order_sellers WHERE order_id = ? ORDER BY shop_id
          `).all(orderId).map((seller) => seller.tracking_code);
          simpulTransactions.unshift({
            id: `${orderId}-simpul-aksara`,
            buyerOrderId: orderId,
            buyerName: recipientName,
            buyerPhone: recipientPhone,
            shippingAddress,
            shippingCity,
            shippingDistrict,
            shippingPostalCode,
            orderNote,
            createdAt: new Date(createdAt).toISOString(),
            paymentStatus: 'simulasi',
            orderStatus: 'pending',
            processingStatus: 'Menunggu konfirmasi Seller',
            shippingStatus: 'Menunggu pengiriman',
            trackingCode: trackingCodes.join(', '),
            paymentMethod,
            isSimulated: true,
            items: preparedItems.map((item) => ({
              bookId: item.book.id,
              title: item.book.title,
              business: item.book.business,
              quantity: item.quantity,
              price: item.price,
            })),
            total,
          });
          database.prepare(`
            UPDATE seller_shop_data SET transactions_json = ?, updated_at = ?
            WHERE shop_id = 'simpul-aksara'
          `).run(JSON.stringify(simpulTransactions), createdAt);
          if (selectedBookIds === undefined) {
            database.prepare('DELETE FROM buyer_cart WHERE email = ?').run(session.email);
          } else {
            const removeCheckedOutItem = database.prepare(
              'DELETE FROM buyer_cart WHERE email = ? AND book_id = ?',
            );
            for (const bookId of selectedBookIds) {
              removeCheckedOutItem.run(session.email, bookId);
            }
          }
          database.prepare(`
            UPDATE buyer_profiles SET phone = ?, address = ?, updated_at = ?
            WHERE email = ?
          `).run(recipientPhone, shippingAddress, createdAt, session.email);
          database.exec('COMMIT');
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
        const order = readBuyerOrders(database, session.email)
          .find((entry) => entry.order_id === orderId);
        respond(201, {
          order,
          message: 'Pesanan simulasi berhasil dibuat. Tidak ada pembayaran nyata yang diproses.',
        });
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 400,
          'buyer_checkout_failed',
          error.status ? error.message : 'Checkout tidak dapat diselesaikan.',
        );
      }
      return;
    }

    if (request.method === 'GET' && pathname === '/api/phantom/seller/orders') {
      const session = getSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'session_invalid', 'Sesi wallet tidak valid.');
        return;
      }
      if (session.shop_id !== 'simpul-aksara') {
        responseError(
          response,
          request,
          config,
          403,
          'seller_order_access_denied',
          'Hanya Seller Simpul Aksara yang dapat mengelola pesanan.',
        );
        return;
      }
      const legacyOrders = readSellerOrders(database);
      const guestRows = database.prepare(`
        SELECT o.* FROM guest_orders o
        JOIN guest_order_items i ON i.order_id = o.order_id
        WHERE i.shop_id = ?
        GROUP BY o.order_id
        ORDER BY o.created_at DESC, o.order_id DESC
      `).all(session.shop_id);
      const guestOrders = guestRows.map((order) => ({
        orderId: order.order_id,
        isGuest: true,
        buyerWalletAddress: order.wallet_address,
        recipientName: order.recipient_name,
        recipientPhone: order.recipient_phone,
        shippingAddress: order.shipping_address,
        shippingCity: order.shipping_city,
        shippingDistrict: order.shipping_district,
        shippingPostalCode: order.shipping_postal_code,
        orderNote: order.order_note,
        paymentMethod: order.payment_method,
        paymentStatus: order.payment_status,
        transactionSignature: order.transaction_signature,
        network: order.network,
        total: order.total,
        subtotal: order.subtotal,
        shippingFee: order.shipping_fee,
        status: order.status,
        statusLabel: order.status,
        rejectionReason: order.rejection_reason,
        refundStatus: order.refund_status,
        createdAt: new Date(order.created_at).toISOString(),
        statusUpdatedAt: new Date(order.status_updated_at).toISOString(),
        items: database.prepare(`
          SELECT book_id, shop_id, item_json, unit_price, quantity
          FROM guest_order_items WHERE order_id = ? AND shop_id = ? ORDER BY id
        `).all(order.order_id, session.shop_id).map((item) => {
          const snapshot = JSON.parse(item.item_json);
          return {
            bookId: item.book_id,
            title: snapshot.title || item.book_id,
            author: snapshot.author || '',
            business: snapshot.business || '',
            shopId: item.shop_id,
            quantity: item.quantity,
            unitPrice: item.unit_price,
          };
        }),
        trackingCodes: [],
        statusHistory: database.prepare(`
          SELECT status, actor_role, note, created_at
          FROM guest_order_status_history
          WHERE order_id = ? ORDER BY created_at, id
        `).all(order.order_id).map((event) => ({
          status: event.status,
          statusLabel: event.status,
          actorRole: event.actor_role,
          note: event.note,
          createdAt: new Date(event.created_at).toISOString(),
        })),
      }));
      respond(200, { orders: [...legacyOrders, ...guestOrders] });
      return;
    }

    const sellerOrderActionMatch = pathname.match(
      /^\/api\/phantom\/seller\/orders\/([^/]+)\/actions$/,
    );
    if (request.method === 'POST' && sellerOrderActionMatch) {
      if (rejectOrigin()) return;
      const session = getSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'session_invalid', 'Sesi wallet tidak valid.');
        return;
      }
      if (session.shop_id !== 'simpul-aksara') {
        responseError(
          response,
          request,
          config,
          403,
          'seller_order_access_denied',
          'Hanya Seller Simpul Aksara yang dapat mengelola pesanan.',
        );
        return;
      }
      let transactionStarted = false;
      try {
        const orderId = decodeURIComponent(sellerOrderActionMatch[1]);
        const body = await readJson(request);
        const action = typeof body?.action === 'string' ? body.action : '';
        const actionTransitions = {
          accept: { from: 'pending', to: 'accepted', note: 'Seller menerima pesanan.' },
          reject: { from: 'pending', to: 'rejected', note: '' },
          pack: { from: 'accepted', to: 'packing', note: 'Seller mulai menyiapkan pesanan.' },
          ship: { from: 'packing', to: 'shipping', note: 'Pesanan diserahkan untuk pengiriman.' },
          deliver: { from: 'shipping', to: 'delivered', note: 'Seller mengonfirmasi pesanan telah sampai.' },
        };
        const transition = actionTransitions[action];
        if (!transition) {
          const error = new Error('Tindakan status pesanan tidak valid.');
          error.status = 400;
          throw error;
        }
        const rejectionReason = action === 'reject'
          ? (typeof body.reason === 'string' ? body.reason.trim() : '')
          : '';
        if (action === 'reject' && (rejectionReason.length < 3 || rejectionReason.length > 300)) {
          const error = new Error('Alasan penolakan harus berisi 3 sampai 300 karakter.');
          error.status = 400;
          throw error;
        }
        const guestOrder = database.prepare(`
          SELECT order_id, payment_status, status, transaction_signature
          FROM guest_orders WHERE order_id = ?
        `).get(orderId);
        if (guestOrder) {
          const guestTransitions = {
            accept: { from: 'Awaiting Seller Approval', to: 'Accepted', note: 'Seller menerima pesanan.' },
            reject: { from: 'Awaiting Seller Approval', to: 'Rejected', note: `Seller menolak pesanan. Alasan: ${rejectionReason}` },
            pack: { from: 'Accepted', to: 'Packing', note: 'Seller mulai menyiapkan pesanan.' },
            ship: { from: 'Packing', to: 'Pengiriman', note: 'Pesanan diserahkan untuk pengiriman.' },
            deliver: { from: 'Pengiriman', to: 'Sampai', note: 'Pesanan telah sampai.' },
          };
          const guestTransition = guestTransitions[action];
          if (!guestTransition) {
            throw Object.assign(new Error('Tindakan status pesanan tidak valid.'), { status: 400 });
          }
          if (guestTransition.from !== guestOrder.status) {
            throw Object.assign(new Error(`Tindakan ini tidak sesuai urutan. Status pesanan saat ini: ${guestOrder.status}.`), { status: 409 });
          }
          if (guestOrder.payment_status !== 'Confirmed') {
            throw Object.assign(new Error('Pesanan hanya dapat diproses setelah pembayaran terverifikasi confirmed.'), { status: 409 });
          }
          const timestamp = now();
          database.exec('BEGIN IMMEDIATE');
          try {
            const refundStatus = guestTransition.to === 'Rejected' ? 'Refund Pending' : guestOrder.refund_status;
            database.prepare(`
              UPDATE guest_orders
              SET status = ?, rejection_reason = ?, refund_status = ?, status_updated_at = ?
              WHERE order_id = ? AND status = ?
            `).run(guestTransition.to, rejectionReason, refundStatus, timestamp, orderId, guestTransition.from);
            database.prepare(`
              INSERT INTO guest_order_status_history (order_id, status, actor_role, note, created_at)
              VALUES (?, ?, 'seller', ?, ?)
            `).run(orderId, guestTransition.to, guestTransition.note, timestamp);
            if (guestTransition.to === 'Rejected') {
              const items = database.prepare(`
                SELECT book_id, shop_id, quantity FROM guest_order_items WHERE order_id = ?
              `).all(orderId);
              for (const item of items) {
                const row = database.prepare(`
                  SELECT book_json FROM shop_books WHERE shop_id = ? AND book_id = ?
                `).get(item.shop_id, item.book_id);
                if (row) {
                  const book = JSON.parse(row.book_json);
                  database.prepare(`
                    UPDATE shop_books SET book_json = ?, updated_at = ? WHERE shop_id = ? AND book_id = ?
                  `).run(JSON.stringify({ ...book, stock: Number(book.stock) + item.quantity }), timestamp, item.shop_id, item.book_id);
                }
              }
              database.prepare(`
                UPDATE payment_transactions SET status = 'Refund Pending', updated_at = ?
                WHERE order_id = ? AND direction = 'payment'
              `).run(timestamp, orderId);
            }
            database.exec('COMMIT');
          } catch (error) {
            database.exec('ROLLBACK');
            throw error;
          }
          const updated = database.prepare('SELECT * FROM guest_orders WHERE order_id = ?').get(orderId);
          respond(200, {
            order: {
              orderId: updated.order_id,
              isGuest: true,
              paymentStatus: updated.payment_status,
              transactionSignature: updated.transaction_signature,
              status: updated.status,
              statusLabel: updated.status,
              rejectionReason: updated.rejection_reason,
              refundStatus: updated.refund_status,
              statusUpdatedAt: new Date(updated.status_updated_at).toISOString(),
            },
          });
          return;
        }
        const timestamp = now();
        database.exec('BEGIN IMMEDIATE');
        transactionStarted = true;
        const order = database.prepare(`
          SELECT status FROM buyer_orders WHERE order_id = ? AND is_demo = 0
        `).get(orderId);
        if (!order) {
          const error = new Error('Pesanan tidak ditemukan.');
          error.status = 404;
          throw error;
        }
        if (order.status !== transition.from) {
          const error = new Error(
            `Tindakan ini tidak sesuai urutan. Status pesanan saat ini: ${ORDER_STATUS_LABELS[order.status] || order.status}.`,
          );
          error.status = 409;
          throw error;
        }
        const updated = database.prepare(`
          UPDATE buyer_orders
          SET status = ?, rejection_reason = ?, status_updated_at = ?
          WHERE order_id = ? AND status = ?
        `).run(
          transition.to,
          rejectionReason,
          timestamp,
          orderId,
          transition.from,
        );
        if (updated.changes !== 1) {
          const error = new Error('Status pesanan berubah. Muat ulang daftar sebelum mencoba lagi.');
          error.status = 409;
          throw error;
        }
        const note = action === 'reject'
          ? `Seller menolak pesanan. Alasan: ${rejectionReason}`
          : transition.note;
        database.prepare(`
          INSERT INTO buyer_order_status_events (order_id, status, actor_role, note, created_at)
          VALUES (?, ?, 'seller', ?, ?)
        `).run(orderId, transition.to, note, timestamp);
        if (transition.to === 'delivered') {
          database.prepare(`
            UPDATE book_ownership_events
            SET status = 'completed', acquired_at = ?
            WHERE order_id = ? AND status = 'reserved'
          `).run(timestamp, orderId);
        } else if (transition.to === 'rejected') {
          database.prepare(`
            UPDATE book_ownership_events
            SET status = 'cancelled'
            WHERE order_id = ? AND status = 'reserved'
          `).run(orderId);
        }
        database.prepare(`
          INSERT INTO admin_audit_events (
            actor_email, action, entity_type, entity_id, details_json, created_at
          ) VALUES (?, ?, 'order', ?, ?, ?)
        `).run(
          session.email,
          `Seller memperbarui status: ${ORDER_STATUS_LABELS[transition.to]}`,
          orderId,
          JSON.stringify({ message: note }),
          timestamp,
        );
        const [processingStatus, shippingStatus] = legacyOrderStatuses(transition.to);
        database.prepare(`
          UPDATE buyer_order_sellers
          SET processing_status = ?, shipping_status = ?
          WHERE order_id = ?
        `).run(processingStatus, shippingStatus, orderId);
        syncSellerOrderProjection(database, orderId, transition.to, rejectionReason, timestamp);
        database.exec('COMMIT');
        transactionStarted = false;
        const updatedOrder = readSellerOrders(database).find((entry) => entry.orderId === orderId);
        respond(200, {
          order: updatedOrder,
          message: `Status pesanan diperbarui menjadi ${ORDER_STATUS_LABELS[transition.to]}.`,
        });
      } catch (error) {
        if (transactionStarted) database.exec('ROLLBACK');
        responseError(
          response,
          request,
          config,
          error.status || 500,
          'seller_order_transition_failed',
          error.status ? error.message : 'Status pesanan tidak dapat diperbarui.',
        );
      }
      return;
    }

    if (request.method === 'GET' && pathname === '/api/phantom/seller/catalog') {
      const session = getSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'session_invalid', 'Sesi wallet tidak valid.');
        return;
      }
      try {
        respond(200, readShopState(database, session.shop_id));
      } catch {
        responseError(
          response,
          request,
          config,
          500,
          'seller_catalog_unavailable',
          'Data toko tidak dapat dimuat.',
        );
      }
      return;
    }

    const sellerBookSubmissionMediaMatch = pathname.match(
      /^\/api\/phantom\/seller\/books\/([^/]+)\/documents$/,
    );
    if (request.method === 'GET' && sellerBookSubmissionMediaMatch) {
      const session = getSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'session_invalid', 'Sesi wallet tidak valid.');
        return;
      }
      try {
        const bookId = decodeURIComponent(sellerBookSubmissionMediaMatch[1]);
        const book = database.prepare(`
          SELECT approval_status FROM shop_books WHERE shop_id = ? AND book_id = ?
        `).get(session.shop_id, bookId);
        if (!book) {
          responseError(response, request, config, 404, 'seller_book_not_found', 'Buku tidak ditemukan di toko Anda.');
          return;
        }
        respond(200, {
          documents: readBookSubmissionMedia(database, session.shop_id, bookId),
        });
      } catch (error) {
        if (!error.status) console.error('BookLoop Seller book documents could not be read.', error);
        responseError(
          response,
          request,
          config,
          error.status || 500,
          'seller_book_documents_unavailable',
          error.status ? error.message : 'Dokumentasi buku tidak dapat dimuat.',
        );
      }
      return;
    }

    if (request.method === 'POST' && pathname === '/api/phantom/seller/catalog/bootstrap') {
      if (rejectOrigin()) return;
      const session = getSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'session_invalid', 'Sesi wallet tidak valid.');
        return;
      }
      try {
        const body = await readJson(request, CATALOG_BODY_LIMIT);
        const imported = database.prepare(
          'SELECT shop_id FROM seller_shop_imports WHERE shop_id = ?',
        ).get(session.shop_id);
        if (session.shop_id !== 'simpul-aksara' || imported) {
          responseError(
            response,
            request,
            config,
            409,
            'legacy_import_not_available',
            'Migrasi data lama sudah selesai atau tidak tersedia untuk toko ini.',
          );
          return;
        }
        const shop = database.prepare(
          'SELECT id, name, location FROM seller_shops WHERE id = ?',
        ).get(session.shop_id);
        const state = body.legacyState === undefined || body.legacyState === null
          ? null
          : normalizeShopState(body.legacyState, shop, now(), database, session.email);
        completeShopImport(database, session.shop_id, state, now());
        respond(200, readShopState(database, session.shop_id));
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 500,
          'seller_catalog_import_failed',
          error.status ? error.message : 'Data lama toko tidak dapat dipindahkan.',
        );
      }
      return;
    }

    if (request.method === 'POST' && pathname === '/api/phantom/seller/catalog/submission') {
      if (rejectOrigin()) return;
      const session = getSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'session_invalid', 'Sesi wallet tidak valid.');
        return;
      }
      try {
        const body = await readJson(request, BOOK_SUBMISSION_BODY_LIMIT);
        const shop = database.prepare(
          'SELECT id, name, location FROM seller_shops WHERE id = ?',
        ).get(session.shop_id);
        if (!shop) {
          responseError(response, request, config, 404, 'shop_not_found', 'Toko tidak ditemukan.');
          return;
        }
        if (typeof body.bookId !== 'string' || !body.bookId.trim()) {
          const error = new Error('ID buku pengajuan tidak valid.');
          error.status = 400;
          throw error;
        }

        const timestamp = now();
        const documents = normalizeIncomingBookDocuments(body.documents);
        const state = normalizeShopState(body.catalog, shop, timestamp, database, session.email);
        const book = state.books.find((candidate) => candidate.id === body.bookId);
        if (!book) {
          const error = new Error('Buku pengajuan tidak ditemukan dalam katalog toko.');
          error.status = 400;
          throw error;
        }
        if (book._approval?.approvalStatus === 'pending'
          && book._approval.submittedBy
          && normalizeEmail(book._approval.submittedBy) !== session.email) {
          const error = new Error('Pengajuan ini bukan milik akun Seller Anda.');
          error.status = 403;
          throw error;
        }
        if (
          documents.files.length
          || documents.removeIds.length
        ) {
          if (['approved', 'rejected'].includes(book._approval?.approvalStatus)) {
            book._approval = {
              approvalStatus: 'pending',
              submittedBy: session.email,
              submittedAt: timestamp,
              processedBy: null,
              processedAt: null,
              rejectionReason: '',
            };
          }
        }
        const simultaneousSubmissions = state.books.filter((candidate) => (
          candidate.id !== book.id
          && candidate._approval?.approvalStatus === 'pending'
          && candidate._approval.submittedAt === timestamp
        ));
        if (simultaneousSubmissions.length) {
          const error = new Error('Kirim satu pengajuan buku dalam satu waktu.');
          error.status = 400;
          throw error;
        }

        persistShopSubmission(
          database,
          session.shop_id,
          state,
          timestamp,
          book.id,
          documents,
        );
        database.prepare(`
          INSERT INTO admin_audit_events (
            actor_email, action, entity_type, entity_id, details_json, created_at
          ) VALUES (?, 'Seller mengajukan buku dengan dokumentasi', 'book_submission', ?, '{}', ?)
        `).run(session.email, book.id, timestamp);
        respond(200, readShopState(database, session.shop_id));
      } catch (error) {
        if (!error.status) console.error('BookLoop Seller book submission could not be saved.', error);
        responseError(
          response,
          request,
          config,
          error.status || 500,
          'seller_book_submission_failed',
          error.status ? error.message : 'Pengajuan buku tidak dapat disimpan.',
        );
      }
      return;
    }

    if (request.method === 'PUT' && pathname === '/api/phantom/seller/catalog') {
      if (rejectOrigin()) return;
      const session = getSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'session_invalid', 'Sesi wallet tidak valid.');
        return;
      }
      try {
        const body = await readJson(request, CATALOG_BODY_LIMIT);
        const shop = database.prepare(
          'SELECT id, name, location FROM seller_shops WHERE id = ?',
        ).get(session.shop_id);
        if (!shop) {
          responseError(response, request, config, 404, 'shop_not_found', 'Toko tidak ditemukan.');
          return;
        }
        const timestamp = now();
        const state = normalizeShopState(body, shop, timestamp, database, session.email);
        ensureSubmittedBooksHaveCover(database, session.shop_id, state, timestamp);
        persistShopState(database, session.shop_id, state, timestamp);
        database.prepare(`
          INSERT INTO admin_audit_events (
            actor_email, action, entity_type, entity_id, details_json, created_at
          ) VALUES (?, 'Seller memperbarui katalog atau profil toko', 'seller', ?, '{}', ?)
        `).run(session.email, session.shop_id, now());
        respond(200, readShopState(database, session.shop_id));
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 500,
          'seller_catalog_save_failed',
          error.status ? error.message : 'Perubahan data toko tidak dapat disimpan.',
        );
      }
      return;
    }

    if (request.method === 'POST' && pathname === '/api/phantom/seller/login') {
      if (rejectConfiguration() || rejectOrigin()) return;
      try {
        const body = await readJson(request);
        const email = normalizeEmail(body?.email);
        const account = database.prepare(
          'SELECT email, password_hash, shop_id, account_status FROM seller_accounts WHERE email = ?',
        ).get(email);
        if (
          !account
          || account.shop_id !== 'simpul-aksara'
          || account.account_status !== 'active'
          || !passwordMatches(body?.password, account.password_hash)
        ) {
          responseError(
            response,
            request,
            config,
            401,
            'invalid_credentials',
            'Email atau password Penjual tidak cocok.',
          );
          return;
        }

        const loginId = token();
        const expiresAt = now() + LOGIN_TTL_MS;
        database.prepare(
          'INSERT INTO pending_logins (id_hash, email, expires_at) VALUES (?, ?, ?)',
        ).run(tokenHash(loginId), email, expiresAt);
        respond(200, { expiresAt: new Date(expiresAt).toISOString() }, {
          'Set-Cookie': cookieHeader(LOGIN_COOKIE, loginId, LOGIN_TTL_MS, request, config),
        });
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 400,
          'invalid_request',
          error.message,
        );
      }
      return;
    }

    if (request.method === 'POST' && pathname === '/api/phantom/seller/nonce') {
      if (rejectConfiguration() || rejectOrigin()) return;
      const loginId = readCookie(request, LOGIN_COOKIE);
      const loginHash = loginId ? tokenHash(loginId) : '';
      const login = database.prepare(`
        SELECT p.email, p.expires_at, a.account_status
        FROM pending_logins p
        JOIN seller_accounts a ON a.email = p.email
        WHERE p.id_hash = ?
      `).get(loginHash);
      if (!login || login.expires_at <= now()) {
        responseError(
          response,
          request,
          config,
          401,
          'login_expired',
          'Tahap login berakhir. Silakan masukkan kembali kredensial.',
        );
        return;
      }
      if (login.account_status !== 'active') {
        responseError(response, request, config, 403, 'seller_account_suspended', 'Akun Seller sedang ditangguhkan.');
        return;
      }

      try {
        const body = await readJson(request);
        const publicKey = typeof body?.publicKey === 'string' ? body.publicKey : '';
        if (!decodeBase58(publicKey)) {
          responseError(response, request, config, 400, 'wallet_invalid', 'Alamat wallet tidak valid.');
          return;
        }
        const account = database.prepare(
          'SELECT wallet_address FROM seller_wallet_bindings WHERE email = ?',
        ).get(login.email);
        if (account?.wallet_address && account.wallet_address !== publicKey) {
          responseError(
            response,
            request,
            config,
            403,
            'wallet_mismatch',
            'Wallet tidak sesuai dengan akun UMKM.',
          );
          return;
        }

        const issuedAt = now();
        const expiresAt = issuedAt + NONCE_TTL_MS;
        const nonce = token();
        const message = [
          'BookLoop UMKM Wallet Login',
          `Domain: ${new URL(config.appOrigin).host}`,
          `Email: ${login.email}`,
          `Wallet: ${publicKey}`,
          `Nonce: ${nonce}`,
          `Issued At: ${new Date(issuedAt).toISOString()}`,
          `Expires At: ${new Date(expiresAt).toISOString()}`,
        ].join('\n');
        database.prepare(`
          INSERT INTO wallet_challenges (
            nonce, purpose, login_id_hash, email, public_key, message, expires_at
          ) VALUES (?, 'login', ?, ?, ?, ?, ?)
        `).run(nonce, loginHash, login.email, publicKey, message, expiresAt);
        respond(200, {
          nonce,
          message,
          expiresAt: new Date(expiresAt).toISOString(),
          network: config.network,
        });
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 400,
          'invalid_request',
          error.message,
        );
      }
      return;
    }

    if (request.method === 'POST' && pathname === '/api/phantom/seller/verify') {
      if (rejectConfiguration() || rejectOrigin()) return;
      const loginId = readCookie(request, LOGIN_COOKIE);
      const loginHash = loginId ? tokenHash(loginId) : '';
      try {
        const body = await readJson(request);
        const challenge = database.prepare(
          'SELECT * FROM wallet_challenges WHERE nonce = ? AND purpose = ?',
        ).get(body?.nonce, 'login');
        if (!challenge || challenge.login_id_hash !== loginHash) {
          responseError(
            response,
            request,
            config,
            409,
            'nonce_invalid_or_used',
            'Nonce tidak valid atau sudah digunakan. Minta verifikasi baru.',
          );
          return;
        }
        database.prepare('DELETE FROM wallet_challenges WHERE nonce = ?').run(challenge.nonce);
        if (challenge.expires_at <= now()) {
          responseError(response, request, config, 410, 'nonce_expired', 'Nonce kedaluwarsa. Minta verifikasi baru.');
          return;
        }
        const login = database.prepare(
          'SELECT email, expires_at FROM pending_logins WHERE id_hash = ?',
        ).get(loginHash);
        if (!login || login.expires_at <= now()) {
          responseError(
            response,
            request,
            config,
            401,
            'login_expired',
            'Tahap login berakhir. Silakan mulai kembali.',
          );
          return;
        }
        if (
          body?.message !== challenge.message
          || body?.publicKey !== challenge.public_key
          || !verifyProof(body.publicKey, challenge.message, body.signature)
        ) {
          responseError(
            response,
            request,
            config,
            401,
            'signature_invalid',
            'Verifikasi wallet gagal.',
          );
          return;
        }

        const sessionId = token();
        const sessionHash = tokenHash(sessionId);
        const expiresAt = now() + SESSION_TTL_MS;
        database.exec('BEGIN IMMEDIATE');
        try {
          const account = database.prepare(
            'SELECT wallet_address FROM seller_wallet_bindings WHERE email = ?',
          ).get(login.email);
          const sellerAccount = database.prepare(
            'SELECT account_status FROM seller_accounts WHERE email = ?',
          ).get(login.email);
          if (!sellerAccount || sellerAccount.account_status !== 'active') {
            const error = new Error('Akun Seller sedang ditangguhkan.');
            error.status = 403;
            error.code = 'seller_account_suspended';
            throw error;
          }
          if (account && account.wallet_address !== challenge.public_key) {
            const error = new Error('Wallet tidak sesuai dengan akun UMKM.');
            error.code = 'wallet_mismatch';
            throw error;
          }
          database.prepare(`
            INSERT OR IGNORE INTO seller_wallet_bindings (email, wallet_address, created_at)
            VALUES (?, ?, ?)
          `).run(login.email, challenge.public_key, now());
          database.prepare(`
            INSERT INTO seller_sessions (id_hash, email, wallet_address, created_at, expires_at)
            VALUES (?, ?, ?, ?, ?)
          `).run(sessionHash, login.email, challenge.public_key, now(), expiresAt);
          database.prepare('DELETE FROM pending_logins WHERE id_hash = ?').run(loginHash);
          database.exec('COMMIT');
        } catch (error) {
          database.exec('ROLLBACK');
          const mismatch = error.code === 'wallet_mismatch';
          const linked = error.code === 'wallet_already_linked';
          const suspended = error.code === 'seller_account_suspended';
          responseError(
            response,
            request,
            config,
            mismatch || linked || suspended ? 403 : 500,
            error.code || 'session_create_failed',
            mismatch || linked ? error.message : 'Sesi wallet gagal dibuat.',
          );
          return;
        }

        const sellerAccount = database.prepare(`
          SELECT a.shop_id, sh.name AS shop_name, sh.location AS shop_location
          FROM seller_accounts a
          JOIN seller_shops sh ON sh.id = a.shop_id
          WHERE a.email = ?
        `).get(login.email);
        respond(200, {
          email: login.email,
          role: 'seller',
          shopId: sellerAccount.shop_id,
          shopName: sellerAccount.shop_name,
          shopLocation: sellerAccount.shop_location,
          walletAddress: challenge.public_key,
          network: config.network,
          expiresAt: new Date(expiresAt).toISOString(),
        }, {
          'Set-Cookie': [
            cookieHeader(SESSION_COOKIE, sessionId, SESSION_TTL_MS, request, config),
            cookieHeader(LOGIN_COOKIE, '', 0, request, config),
            cookieHeader(CHANGE_COOKIE, '', 0, request, config),
          ],
        });
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 400,
          'invalid_request',
          error.message,
        );
      }
      return;
    }

    if (request.method === 'GET' && pathname === '/api/phantom/seller/session') {
      const session = getSession(request);
      if (!session) {
        responseError(
          response,
          request,
          config,
          401,
          'session_invalid',
          'Sesi wallet sudah berakhir. Login kembali untuk melanjutkan.',
        );
        return;
      }
      respond(200, {
        email: session.email,
        role: 'seller',
        shopId: session.shop_id,
        shopName: session.shop_name,
        shopLocation: session.shop_location,
        walletAddress: session.wallet_address,
        network: config.network,
        expiresAt: new Date(session.expires_at).toISOString(),
      });
      return;
    }

    if (request.method === 'POST' && pathname === '/api/phantom/seller/logout') {
      if (rejectOrigin()) return;
      const sessionId = readCookie(request, SESSION_COOKIE);
      const sessionHash = sessionId ? tokenHash(sessionId) : '';
      const changeId = readCookie(request, CHANGE_COOKIE);
      database.prepare('DELETE FROM seller_sessions WHERE id_hash = ?').run(sessionHash);
      database.prepare('DELETE FROM wallet_change_intents WHERE id_hash = ?').run(
        changeId ? tokenHash(changeId) : '',
      );
      respond(200, { ok: true }, { 'Set-Cookie': clearCookieHeaders(request, config) });
      return;
    }

    if (request.method === 'POST' && pathname === '/api/phantom/seller/wallet/change/login') {
      if (rejectConfiguration() || rejectOrigin()) return;
      const session = getSession(request);
      if (!session) {
        responseError(response, request, config, 401, 'session_invalid', 'Sesi wallet tidak valid.');
        return;
      }
      try {
        const body = await readJson(request);
        const email = normalizeEmail(body?.email);
        const account = database.prepare(
          'SELECT password_hash FROM seller_accounts WHERE email = ?',
        ).get(session.email);
        if (
          email !== session.email
          || !account
          || !passwordMatches(body?.password, account.password_hash)
        ) {
          responseError(
            response,
            request,
            config,
            401,
            'reauthentication_failed',
            'Autentikasi ulang gagal. Periksa kembali kredensial.',
          );
          return;
        }
        const changeId = token();
        const expiresAt = now() + CHANGE_TTL_MS;
        database.prepare('DELETE FROM wallet_change_intents WHERE session_id_hash = ?').run(session.id_hash);
        database.prepare(`
          INSERT INTO wallet_change_intents (id_hash, session_id_hash, email, expires_at)
          VALUES (?, ?, ?, ?)
        `).run(tokenHash(changeId), session.id_hash, session.email, expiresAt);
        respond(200, { expiresAt: new Date(expiresAt).toISOString() }, {
          'Set-Cookie': cookieHeader(CHANGE_COOKIE, changeId, CHANGE_TTL_MS, request, config),
        });
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 400,
          'invalid_request',
          error.message,
        );
      }
      return;
    }

    if (request.method === 'POST' && pathname === '/api/phantom/seller/wallet/change/nonce') {
      if (rejectOrigin()) return;
      const session = getSession(request);
      const changeId = readCookie(request, CHANGE_COOKIE);
      const changeHash = changeId ? tokenHash(changeId) : '';
      const intent = database.prepare(
        'SELECT * FROM wallet_change_intents WHERE id_hash = ?',
      ).get(changeHash);
      if (
        !session
        || !intent
        || intent.session_id_hash !== session.id_hash
        || intent.expires_at <= now()
      ) {
        responseError(response, request, config, 401, 'wallet_change_expired', 'Sesi penggantian wallet berakhir.');
        return;
      }
      try {
        const body = await readJson(request);
        const publicKey = typeof body?.publicKey === 'string' ? body.publicKey : '';
        if (!decodeBase58(publicKey)) {
          responseError(response, request, config, 400, 'wallet_invalid', 'Alamat wallet tidak valid.');
          return;
        }
        if (publicKey === session.wallet_address) {
          responseError(response, request, config, 400, 'wallet_unchanged', 'Pilih wallet yang berbeda untuk melanjutkan.');
          return;
        }
        const issuedAt = now();
        const expiresAt = Math.min(issuedAt + NONCE_TTL_MS, intent.expires_at);
        const nonce = token();
        const message = [
          'BookLoop UMKM Wallet Replacement',
          `Domain: ${new URL(config.appOrigin).host}`,
          `Email: ${session.email}`,
          `Current Wallet: ${session.wallet_address}`,
          `New Wallet: ${publicKey}`,
          `Nonce: ${nonce}`,
          `Issued At: ${new Date(issuedAt).toISOString()}`,
          `Expires At: ${new Date(expiresAt).toISOString()}`,
        ].join('\n');
        database.prepare(`
          INSERT INTO wallet_challenges (
            nonce, purpose, change_id_hash, session_id_hash, email, old_wallet,
            public_key, message, expires_at
          ) VALUES (?, 'change', ?, ?, ?, ?, ?, ?, ?)
        `).run(
          nonce,
          changeHash,
          session.id_hash,
          session.email,
          session.wallet_address,
          publicKey,
          message,
          expiresAt,
        );
        respond(200, { nonce, message, expiresAt: new Date(expiresAt).toISOString() });
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 400,
          'invalid_request',
          error.message,
        );
      }
      return;
    }

    if (request.method === 'POST' && pathname === '/api/phantom/seller/wallet/change/verify') {
      if (rejectOrigin()) return;
      const session = getSession(request);
      const changeId = readCookie(request, CHANGE_COOKIE);
      const changeHash = changeId ? tokenHash(changeId) : '';
      try {
        const body = await readJson(request);
        const challenge = database.prepare(
          'SELECT * FROM wallet_challenges WHERE nonce = ? AND purpose = ?',
        ).get(body?.nonce, 'change');
        if (
          !session
          || !challenge
          || challenge.change_id_hash !== changeHash
          || challenge.session_id_hash !== session.id_hash
        ) {
          responseError(
            response,
            request,
            config,
            409,
            'wallet_change_invalid',
            'Proses penggantian wallet tidak valid atau telah berakhir.',
          );
          return;
        }
        database.prepare('DELETE FROM wallet_challenges WHERE nonce = ?').run(challenge.nonce);
        const intent = database.prepare(
          'SELECT * FROM wallet_change_intents WHERE id_hash = ?',
        ).get(changeHash);
        if (!intent || intent.expires_at <= now() || challenge.expires_at <= now()) {
          responseError(response, request, config, 410, 'nonce_expired', 'Permintaan penggantian wallet kedaluwarsa.');
          return;
        }
        if (
          body?.message !== challenge.message
          || body?.publicKey !== challenge.public_key
          || !verifyProof(body.publicKey, challenge.message, body.signature)
        ) {
          responseError(response, request, config, 401, 'signature_invalid', 'Verifikasi wallet baru gagal.');
          return;
        }

        database.exec('BEGIN IMMEDIATE');
        try {
          const account = database.prepare(
            'SELECT wallet_address FROM seller_wallet_bindings WHERE email = ?',
          ).get(session.email);
          if (!account || account.wallet_address !== challenge.old_wallet) {
            const error = new Error('Wallet akun telah berubah. Login kembali.');
            error.code = 'wallet_mismatch';
            throw error;
          }
          database.prepare('UPDATE seller_wallet_bindings SET wallet_address = ?, created_at = ? WHERE email = ?')
            .run(challenge.public_key, now(), session.email);
          database.prepare('DELETE FROM seller_sessions WHERE email = ?').run(session.email);
          database.prepare('DELETE FROM pending_logins WHERE email = ?').run(session.email);
          database.prepare('DELETE FROM wallet_change_intents WHERE email = ?').run(session.email);
          database.exec('COMMIT');
        } catch (error) {
          database.exec('ROLLBACK');
          responseError(
            response,
            request,
            config,
            409,
            error.code || 'wallet_change_failed',
            error.message || 'Penggantian wallet gagal.',
          );
          return;
        }
        respond(200, { ok: true, walletAddress: challenge.public_key }, {
          'Set-Cookie': clearCookieHeaders(request, config),
        });
      } catch (error) {
        responseError(
          response,
          request,
          config,
          error.status || 400,
          'invalid_request',
          error.message,
        );
      }
      return;
    }

    if (request.method === 'POST' && pathname === '/api/phantom/seller/wallet/change/cancel') {
      if (rejectOrigin()) return;
      const changeId = readCookie(request, CHANGE_COOKIE);
      if (changeId) {
        database.prepare('DELETE FROM wallet_change_intents WHERE id_hash = ?')
          .run(tokenHash(changeId));
      }
      respond(200, { ok: true }, {
        'Set-Cookie': cookieHeader(CHANGE_COOKIE, '', 0, request, config),
      });
      return;
    }

    if (pathname.startsWith('/api/phantom/seller/')) {
      responseError(response, request, config, 404, 'not_found', 'Endpoint tidak ditemukan.');
      return;
    }
    respond(404, { message: 'Endpoint tidak ditemukan.' });
  });

  server.on('close', () => database.close());
  return server;
}

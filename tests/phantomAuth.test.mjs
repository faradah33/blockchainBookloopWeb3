import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, scryptSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { createPhantomAuthServer } from '../server/phantomAuth.mjs';
import { INITIAL_CATALOG_BOOKS } from '../src/data/marketplaceSeed.js';

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const APP_ORIGIN = 'http://localhost:5173';
const TEST_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/S0cAAAAASUVORK5CYII=';

function coverDocument() {
  return {
    files: [{
      kind: 'cover_front',
      fileName: 'cover-front.png',
      contentType: 'image/png',
      dataBase64: TEST_PNG_BASE64,
    }],
    removeIds: [],
  };
}

function completeBookDocuments() {
  const videoBytes = Buffer.from('0000ftyp0000');
  return {
    files: [
      ...coverDocument().files,
      {
        kind: 'interior',
        fileName: 'interior.png',
        contentType: 'image/png',
        dataBase64: TEST_PNG_BASE64,
      },
      {
        kind: 'video',
        fileName: 'condition.mp4',
        contentType: 'video/mp4',
        dataBase64: videoBytes.toString('base64'),
      },
    ],
    removeIds: [],
  };
}

function encodeBase58(bytes) {
  let value = BigInt(`0x${Buffer.from(bytes).toString('hex')}`);
  let encoded = '';
  while (value > 0n) {
    const remainder = Number(value % 58n);
    encoded = BASE58_ALPHABET[remainder] + encoded;
    value /= 58n;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    encoded = `1${encoded}`;
  }
  return encoded || '1';
}

function makeHash(password) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(password, salt, 32).toString('hex')}`;
}

function containsHashField(value) {
  if (Array.isArray(value)) return value.some(containsHashField);
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([key, entry]) => (
    /hash/i.test(key) || containsHashField(entry)
  ));
}

function makeWallet() {
  const keyPair = generateKeyPairSync('ed25519');
  const rawPublicKey = keyPair.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return { keyPair, address: encodeBase58(rawPublicKey) };
}

function storeResponseCookies(response, jar) {
  for (const header of response.headers.getSetCookie()) {
    const [cookie, ...attributes] = header.split(';');
    const separator = cookie.indexOf('=');
    if (separator < 0) continue;
    const name = cookie.slice(0, separator);
    const value = cookie.slice(separator + 1);
    if (attributes.some((attribute) => attribute.trim().toLowerCase() === 'max-age=0')) {
      delete jar[name];
    } else {
      jar[name] = value;
    }
  }
}

async function request(baseUrl, path, {
  method = 'POST',
  body,
  jar,
  origin = APP_ORIGIN,
  csrf = true,
} = {}) {
  const headers = { Origin: origin };
  if (method !== 'GET' && csrf) headers['X-BookLoop-Request'] = '1';
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (jar && Object.keys(jar).length) {
    headers.Cookie = Object.entries(jar).map(([name, value]) => `${name}=${value}`).join('; ');
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (jar) storeResponseCookies(response, jar);
  return {
    status: response.status,
    headers: response.headers,
    body: response.status === 204 ? null : await response.json(),
  };
}

async function createMaoTestConversation(baseUrl, email = `mao-${randomBytes(4).toString('hex')}@example.test`) {
  const jar = {};
  const registered = await request(baseUrl, '/api/buyer/register', {
    jar,
    body: {
      displayName: 'Mao Test Buyer',
      email,
      password: 'mao-test-password-123',
    },
  });
  assert.equal(registered.status, 201);
  const created = await request(baseUrl, '/api/mao/conversations', { jar, body: {} });
  assert.equal(created.status, 201);
  return { jar, conversationId: created.body.conversation.id };
}

async function startServer(
  config,
  databasePath = ':memory:',
  now = () => Date.now(),
  groqFetch = globalThis.fetch,
) {
  const server = createPhantomAuthServer({ config, databasePath, now, groqFetch });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    }),
  };
}

const password = 'test-only-password';
const firstWallet = makeWallet();
const secondWallet = makeWallet();
const config = {
  sellerEmail: 'seller@example.test',
  sellerPasswordHash: makeHash(password),
  sellerWalletAddress: '',
  network: 'devnet',
  appOrigin: APP_ORIGIN,
  cookieSameSite: 'strict',
};
let now = Date.now();
let baseUrl = '';
let server;

before(async () => {
  const started = await startServer(config, ':memory:', () => now);
  server = started.server;
  baseUrl = started.baseUrl;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function beginLogin(jar = {}) {
  const response = await request(baseUrl, '/api/phantom/seller/login', {
    jar,
    body: { email: config.sellerEmail, password },
  });
  return { ...response, jar };
}

async function requestNonce(jar, address = firstWallet.address) {
  return request(baseUrl, '/api/phantom/seller/nonce', {
    jar,
    body: { publicKey: address },
  });
}

async function signChallenge(challenge, wallet = firstWallet) {
  const signature = sign(null, Buffer.from(challenge.body.message), wallet.keyPair.privateKey);
  return {
    nonce: challenge.body.nonce,
    message: challenge.body.message,
    publicKey: wallet.address,
    signature: signature.toString('base64'),
  };
}

test('requires valid server-side seller credentials', async () => {
  const response = await request(baseUrl, '/api/phantom/seller/login', {
    body: { email: config.sellerEmail, password: 'wrong-password' },
    jar: {},
  });
  assert.equal(response.status, 401);
  assert.equal(response.body.code, 'invalid_credentials');
});

test('fails closed when seller authentication is not configured', async () => {
  const unconfiguredServer = await startServer({
    ...config,
    sellerEmail: '',
    sellerPasswordHash: '',
  });
  try {
    const response = await request(unconfiguredServer.baseUrl, '/api/phantom/seller/login', {
      body: { email: config.sellerEmail, password },
      jar: {},
    });
    assert.equal(response.status, 503);
    assert.equal(response.body.code, 'seller_auth_not_configured');
  } finally {
    await unconfiguredServer.close();
  }
});

test('Admin Seller statistics count registered database accounts and refresh after an account is added', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'bookloop-admin-seller-count-'));
  const databasePath = join(directory, 'auth.sqlite');
  const adminEmail = 'seller-count-admin@example.test';
  const adminPassword = 'seller-count-admin-password';
  const adminServer = await startServer({
    ...config,
    admin: {
      email: adminEmail,
      passwordHash: makeHash(adminPassword),
      displayName: 'Seller Count QA',
    },
  }, databasePath);
  const adminJar = {};

  try {
    const login = await request(adminServer.baseUrl, '/api/admin/login', {
      jar: adminJar,
      body: { email: adminEmail, password: adminPassword },
    });
    assert.equal(login.status, 200);

    const initialDashboard = await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: adminJar,
    });
    assert.equal(initialDashboard.body.summary.sellerCount, 1);
    assert.equal(initialDashboard.body.sellers.filter((seller) => seller.active).length, 1);

    const database = new DatabaseSync(databasePath);
    database.prepare(`
      INSERT INTO seller_accounts (email, password_hash, wallet_address, created_at, shop_id)
      VALUES (?, ?, NULL, ?, 'simpul-aksara')
    `).run('additional-seller@example.test', makeHash('additional-seller-password'), now);
    database.close();

    const refreshedDashboard = await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: adminJar,
    });
    assert.equal(refreshedDashboard.body.summary.sellerCount, 2);
    assert.equal(refreshedDashboard.body.sellers.filter((seller) => seller.active).length, 2);
  } finally {
    await adminServer.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('Admin creates, suspends, and reactivates Seller accounts with backend session revocation and audit history', async () => {
  const adminEmail = 'seller-manager-admin@example.test';
  const adminPassword = 'seller-manager-admin-password';
  const sellerEmail = 'new-simpul-seller@example.test';
  const sellerPassword = 'seller-initial-password-123';
  const adminServer = await startServer({
    ...config,
    admin: {
      email: adminEmail,
      passwordHash: makeHash(adminPassword),
      displayName: 'Seller Manager QA',
    },
  });
  const adminJar = {};
  const sellerJar = {};

  try {
    const anonymousCreate = await request(adminServer.baseUrl, '/api/admin/sellers', {
      body: { email: sellerEmail, password: sellerPassword, shopId: 'simpul-aksara' },
      jar: {},
    });
    assert.equal(anonymousCreate.status, 401);

    const adminLogin = await request(adminServer.baseUrl, '/api/admin/login', {
      body: { email: adminEmail, password: adminPassword },
      jar: adminJar,
    });
    assert.equal(adminLogin.status, 200);
    const unsupportedShop = await request(adminServer.baseUrl, '/api/admin/sellers', {
      body: { email: sellerEmail, password: sellerPassword, shopId: 'ruang-baca' },
      jar: adminJar,
    });
    assert.equal(unsupportedShop.status, 409);

    const created = await request(adminServer.baseUrl, '/api/admin/sellers', {
      body: { email: sellerEmail, password: sellerPassword, shopId: 'simpul-aksara' },
      jar: adminJar,
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.seller.status, 'active');
    assert.equal(containsHashField(created.body), false);
    assert.equal(JSON.stringify(created.body).includes(sellerPassword), false);

    const sellerLogin = await request(adminServer.baseUrl, '/api/phantom/seller/login', {
      body: { email: sellerEmail, password: sellerPassword },
      jar: sellerJar,
    });
    assert.equal(sellerLogin.status, 200);
    const nonce = await request(adminServer.baseUrl, '/api/phantom/seller/nonce', {
      body: { publicKey: secondWallet.address },
      jar: sellerJar,
    });
    assert.equal(nonce.status, 200);
    const verified = await request(adminServer.baseUrl, '/api/phantom/seller/verify', {
      body: await signChallenge(nonce, secondWallet),
      jar: sellerJar,
    });
    assert.equal(verified.status, 200);
    assert.equal(verified.body.shopId, 'simpul-aksara');

    const suspended = await request(
      adminServer.baseUrl,
      `/api/admin/sellers/${encodeURIComponent(sellerEmail)}/status`,
      { body: { status: 'suspended' }, jar: adminJar },
    );
    assert.equal(suspended.status, 200);
    assert.equal((await request(adminServer.baseUrl, '/api/phantom/seller/session', {
      method: 'GET',
      jar: sellerJar,
    })).status, 401);
    assert.equal((await request(adminServer.baseUrl, '/api/phantom/seller/login', {
      body: { email: sellerEmail, password: sellerPassword },
      jar: {},
    })).status, 401);

    const reactivated = await request(
      adminServer.baseUrl,
      `/api/admin/sellers/${encodeURIComponent(sellerEmail)}/status`,
      { body: { status: 'active' }, jar: adminJar },
    );
    assert.equal(reactivated.status, 200);
    const dashboard = await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: adminJar,
    });
    assert.equal(dashboard.body.sellers.find((seller) => seller.email === sellerEmail).status, 'active');
    assert.ok(dashboard.body.activities.some((activity) => (
      activity.actor === adminEmail && activity.description.includes(sellerEmail)
    )));
  } finally {
    await adminServer.close();
  }
});

test('migrates existing Seller accounts to the active status without replacing credentials', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'bookloop-seller-status-migration-'));
  const databasePath = join(directory, 'auth.sqlite');
  const legacyDatabase = new DatabaseSync(databasePath);
  legacyDatabase.exec(`
    CREATE TABLE seller_accounts (
      email TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      wallet_address TEXT UNIQUE,
      created_at INTEGER NOT NULL,
      shop_id TEXT NOT NULL DEFAULT 'simpul-aksara'
    )
  `);
  legacyDatabase.prepare(`
    INSERT INTO seller_accounts (email, password_hash, wallet_address, created_at, shop_id)
    VALUES (?, ?, NULL, ?, 'simpul-aksara')
  `).run(config.sellerEmail, config.sellerPasswordHash, now);
  legacyDatabase.close();

  let migratedServer;
  try {
    migratedServer = await startServer(config, databasePath);
    const database = new DatabaseSync(databasePath);
    const seller = database.prepare(
      'SELECT password_hash, account_status FROM seller_accounts WHERE email = ?',
    ).get(config.sellerEmail);
    database.close();
    assert.equal(seller.password_hash, config.sellerPasswordHash);
    assert.equal(seller.account_status, 'active');
  } finally {
    if (migratedServer) await migratedServer.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('protects the real Admin dashboard and integrates Buyer, Seller, orders, and catalog data', async () => {
  const adminEmail = 'bookloop-admin@example.test';
  const adminPassword = 'admin-password-for-tests';
  const unconfiguredServer = await startServer(config);
  try {
    const unconfiguredLogin = await request(unconfiguredServer.baseUrl, '/api/admin/login', {
      jar: {},
      body: { email: adminEmail, password: adminPassword },
    });
    assert.equal(unconfiguredLogin.status, 503);
    assert.equal(unconfiguredLogin.body.code, 'admin_auth_not_configured');
  } finally {
    await unconfiguredServer.close();
  }

  const adminServer = await startServer({
    ...config,
    sellerWalletAddress: firstWallet.address,
    admin: {
      email: adminEmail,
      passwordHash: makeHash(adminPassword),
      displayName: 'BookLoop Test Admin',
    },
  });
  const adminJar = {};
  const buyerJar = {};
  const buyerEmail = `admin-target-${randomBytes(4).toString('hex')}@example.test`;
  try {
    const anonymousDashboard = await request(
      adminServer.baseUrl,
      '/api/admin/dashboard',
      { method: 'GET', jar: {} },
    );
    assert.equal(anonymousDashboard.status, 401);

    const invalidLogin = await request(adminServer.baseUrl, '/api/admin/login', {
      jar: adminJar,
      body: { email: adminEmail, password: 'wrong-password' },
    });
    assert.equal(invalidLogin.status, 401);
    const adminLogin = await request(adminServer.baseUrl, '/api/admin/login', {
      jar: adminJar,
      body: { email: adminEmail, password: adminPassword },
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.body.role, 'admin');
    assert.equal(containsHashField(adminLogin.body), false);
    assert.equal((await request(adminServer.baseUrl, '/api/phantom/seller/orders', {
      method: 'GET',
      jar: adminJar,
    })).status, 401);

    const registration = await request(adminServer.baseUrl, '/api/buyer/register', {
      jar: buyerJar,
      body: {
        displayName: 'Buyer Admin QA',
        email: buyerEmail,
        password: 'buyer-admin-test-password',
      },
    });
    assert.equal(registration.status, 201);
    assert.equal((await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: buyerJar,
    })).status, 401);

    let dashboard = await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: adminJar,
    });
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.body.summary.buyerCount, 1);
    assert.equal(dashboard.body.summary.sellerCount, 1);
    assert.equal(dashboard.body.summary.bookCount, 84);
    assert.equal(dashboard.body.shops.length, 4);
    assert.equal(dashboard.body.sellers.filter((seller) => seller.active).length, 1);
    assert.equal(dashboard.body.sellers.find((seller) => seller.shopId === 'simpul-aksara').active, true);
    assert.equal(dashboard.body.sellers.find((seller) => seller.shopId === 'ruang-baca').active, false);
    assert.equal(containsHashField(dashboard.body), false);
    assert.ok(dashboard.body.activities.some((activity) => activity.title === 'Buyer terdaftar'));

    const orderBook = INITIAL_CATALOG_BOOKS[0];
    const addToCart = await request(adminServer.baseUrl, '/api/buyer/cart', {
      jar: buyerJar,
      body: { bookId: orderBook.id, quantity: 1 },
    });
    assert.equal(addToCart.status, 200);
    const checkout = await request(adminServer.baseUrl, '/api/buyer/checkout', {
      jar: buyerJar,
      body: {
        recipientName: 'Buyer Admin QA',
        recipientPhone: '+6281234567890',
        shippingAddress: 'Jalan Admin QA Nomor 12',
        shippingCity: 'Semarang',
        shippingDistrict: 'Tembalang',
        shippingPostalCode: '50275',
        orderNote: 'Test sinkronisasi Admin',
        paymentMethod: 'simulasi',
        bookIds: [orderBook.id],
      },
    });
    assert.equal(checkout.status, 201);
    const checkoutOrderId = checkout.body.order.order_id;
    dashboard = await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: adminJar,
    });
    const checkoutMonth = dashboard.body.monthlySales.find(
      (month) => month.month === checkout.body.order.createdAt.slice(0, 7),
    );
    assert.equal(dashboard.body.summary.orderCount, 1);
    assert.equal(checkoutMonth.orderCount, 1);
    assert.equal(checkoutMonth.orderValue, orderBook.price);
    assert.equal(checkoutMonth.revenue, 0);
    const sellerJar = {};
    const sellerLogin = await request(adminServer.baseUrl, '/api/phantom/seller/login', {
      jar: sellerJar,
      body: { email: config.sellerEmail, password },
    });
    assert.equal(sellerLogin.status, 200);
    const sellerChallenge = await request(adminServer.baseUrl, '/api/phantom/seller/nonce', {
      jar: sellerJar,
      body: { publicKey: firstWallet.address },
    });
    assert.equal(sellerChallenge.status, 200);
    const sellerVerified = await request(adminServer.baseUrl, '/api/phantom/seller/verify', {
      jar: sellerJar,
      body: await signChallenge(sellerChallenge, firstWallet),
    });
    assert.equal(sellerVerified.status, 200);
    const sellerCatalog = await request(adminServer.baseUrl, '/api/phantom/seller/catalog', {
      method: 'GET',
      jar: sellerJar,
    });
    assert.equal(sellerCatalog.status, 200);
    const newBookId = `seller-added-${randomBytes(4).toString('hex')}`;
    const newBookTitle = `Buku Integrasi ${newBookId}`;
    const newBook = {
      id: newBookId,
      shopId: 'simpul-aksara',
      title: newBookTitle,
      author: 'Penulis Pengujian',
      category: 'Sains & Logika',
      year: 2025,
      publisher: 'Penerbit Pengujian',
      price: 42000,
      condition: 'Baik',
      description: 'Data fixture hanya untuk tes integrasi sementara.',
      stock: 2,
      status: 'available',
      isPublic: true,
      archived: false,
      approvalStatus: 'approved',
      processedBy: adminEmail,
      business: 'Simpul Aksara',
      businessLocation: sellerCatalog.body.shop.location,
      coverData: '',
      coverVariant: 4,
      copies: [1, 2].map((copyNumber) => ({
        digitalId: `BL-SA-${newBookId}-${copyNumber}`,
        hash: '',
        hashPayload: '',
        hashVersion: 0,
        hashHistory: [],
        blockchainStatus: 'Belum terintegrasi',
        transactionSignature: '',
        ownershipHistory: [],
      })),
    };
    const incompleteSubmission = await request(
      adminServer.baseUrl,
      '/api/phantom/seller/catalog',
      {
        method: 'PUT',
        jar: sellerJar,
        body: {
          ...sellerCatalog.body,
          books: [
            { ...newBook, id: `${newBookId}-incomplete`, category: '' },
            ...sellerCatalog.body.books,
          ],
        },
      },
    );
    assert.equal(incompleteSubmission.status, 400);
    const missingCoverSubmission = await request(
      adminServer.baseUrl,
      '/api/phantom/seller/catalog',
      {
        method: 'PUT',
        jar: sellerJar,
        body: {
          ...sellerCatalog.body,
          books: [newBook, ...sellerCatalog.body.books],
        },
      },
    );
    assert.equal(missingCoverSubmission.status, 400);
    const invalidMediaSubmission = await request(
      adminServer.baseUrl,
      '/api/phantom/seller/catalog/submission',
      {
        jar: sellerJar,
        body: {
          catalog: {
            ...sellerCatalog.body,
            books: [newBook, ...sellerCatalog.body.books],
          },
          bookId: newBookId,
          documents: {
            files: [{
              ...coverDocument().files[0],
              dataBase64: Buffer.from('not a png').toString('base64'),
            }],
            removeIds: [],
          },
        },
      },
    );
    assert.equal(invalidMediaSubmission.status, 400);
    const savedNewBook = await request(
      adminServer.baseUrl,
      '/api/phantom/seller/catalog/submission',
      {
        jar: sellerJar,
        body: {
          catalog: {
            ...sellerCatalog.body,
            books: [newBook, ...sellerCatalog.body.books],
          },
          bookId: newBookId,
          documents: completeBookDocuments(),
        },
      },
    );
    assert.equal(savedNewBook.status, 200, JSON.stringify(savedNewBook.body));
    const sellerBook = savedNewBook.body.books.find((book) => book.id === newBookId);
    assert.equal(sellerBook.shopId, 'simpul-aksara');
    assert.equal(sellerBook.stock, 2);
    assert.equal(sellerBook.copies.length, 2);
    assert.ok(sellerBook.copies.every((copy) => copy.hash));
    assert.equal(sellerBook.approvalStatus, 'pending');
    assert.equal(sellerBook.submittedBy, config.sellerEmail);
    assert.ok(sellerBook.submittedAt);

    const sellerDocuments = await request(
      adminServer.baseUrl,
      `/api/phantom/seller/books/${encodeURIComponent(newBookId)}/documents`,
      { method: 'GET', jar: sellerJar },
    );
    assert.equal(sellerDocuments.status, 200);
    assert.equal(sellerDocuments.body.documents.length, 3);
    const frontDocument = sellerDocuments.body.documents.find((document) => document.kind === 'cover_front');
    assert.ok(frontDocument);
    assert.match(frontDocument.dataUrl, /^data:image\/png;base64,/);
    assert.ok(sellerDocuments.body.documents.some((document) => document.kind === 'interior'));
    assert.ok(sellerDocuments.body.documents.some((document) => document.kind === 'video'));
    const cannotRemoveRequiredCover = await request(
      adminServer.baseUrl,
      '/api/phantom/seller/catalog/submission',
      {
        jar: sellerJar,
        body: {
          catalog: savedNewBook.body,
          bookId: newBookId,
          documents: {
            files: [],
            removeIds: [frontDocument.id],
          },
        },
      },
    );
    assert.equal(cannotRemoveRequiredCover.status, 400);
    assert.equal((await request(
      adminServer.baseUrl,
      `/api/phantom/seller/books/${encodeURIComponent(newBookId)}/documents`,
      { method: 'GET', jar: sellerJar },
    )).body.documents.length, 3);
    const sellerCannotReadAdminDocuments = await request(
      adminServer.baseUrl,
      `/api/admin/book-submissions/${encodeURIComponent(newBookId)}/documents`,
      { method: 'GET', jar: sellerJar },
    );
    assert.equal(sellerCannotReadAdminDocuments.status, 401);

    const pendingBuyerCatalog = await request(
      adminServer.baseUrl,
      `/api/catalog?q=${encodeURIComponent(newBookTitle)}`,
      { method: 'GET', jar: {} },
    );
    assert.equal(pendingBuyerCatalog.body.books.length, 0);
    const pendingBuyerCart = await request(adminServer.baseUrl, '/api/buyer/cart', {
      jar: buyerJar,
      body: { bookId: newBookId, quantity: 1 },
    });
    assert.equal(pendingBuyerCart.status, 404);
    const pendingBuyerWishlist = await request(adminServer.baseUrl, '/api/buyer/wishlist', {
      jar: buyerJar,
      body: { bookId: newBookId, saved: true },
    });
    assert.equal(pendingBuyerWishlist.status, 404);
    const sellerCannotApprove = await request(
      adminServer.baseUrl,
      `/api/admin/book-submissions/${encodeURIComponent(newBookId)}/approve`,
      { jar: sellerJar, body: {} },
    );
    assert.equal(sellerCannotApprove.status, 401);
    const pendingSubmissions = await request(
      adminServer.baseUrl,
      '/api/admin/book-submissions',
      { method: 'GET', jar: adminJar },
    );
    assert.equal(pendingSubmissions.status, 200);
    assert.ok(pendingSubmissions.body.submissions.some((submission) => submission.id === newBookId));
    const submissionDetail = await request(
      adminServer.baseUrl,
      `/api/admin/book-submissions/${encodeURIComponent(newBookId)}`,
      { method: 'GET', jar: adminJar },
    );
    assert.equal(submissionDetail.status, 200);
    assert.equal(submissionDetail.body.submission.title, newBookTitle);
    assert.equal(submissionDetail.body.submission.seller.email, config.sellerEmail);
    assert.equal(submissionDetail.body.submission.category, newBook.category);
    assert.equal(submissionDetail.body.submission.description, newBook.description);
    const adminDocuments = await request(
      adminServer.baseUrl,
      `/api/admin/book-submissions/${encodeURIComponent(newBookId)}/documents`,
      { method: 'GET', jar: adminJar },
    );
    assert.equal(adminDocuments.status, 200);
    assert.equal(adminDocuments.body.documents.length, 3);
    assert.equal(
      adminDocuments.body.documents.find((document) => document.kind === 'cover_front').sizeBytes,
      Buffer.from(TEST_PNG_BASE64, 'base64').length,
    );
    assert.ok(adminDocuments.body.documents.some((document) => (
      document.kind === 'video' && document.contentType === 'video/mp4'
    )));
    const approvedSubmission = await request(
      adminServer.baseUrl,
      `/api/admin/book-submissions/${encodeURIComponent(newBookId)}/approve`,
      { jar: adminJar, body: {} },
    );
    assert.equal(approvedSubmission.status, 200);
    assert.equal(approvedSubmission.body.approvalStatus, 'approved');
    const sellerAfterApproval = await request(
      adminServer.baseUrl,
      '/api/phantom/seller/catalog',
      { method: 'GET', jar: sellerJar },
    );
    assert.equal(
      sellerAfterApproval.body.books.find((book) => book.id === newBookId).approvalStatus,
      'approved',
    );
    dashboard = await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: adminJar,
    });
    const approvedMetadata = dashboard.body.books.find((book) => book.id === newBookId);
    assert.equal(approvedMetadata.submittedBy, config.sellerEmail);
    assert.equal(approvedMetadata.processedBy, adminEmail);
    assert.ok(approvedMetadata.submittedAt);
    assert.ok(approvedMetadata.processedAt);

    const buyerCatalogBook = await request(
      adminServer.baseUrl,
      `/api/catalog?q=${encodeURIComponent(newBookTitle)}`,
      { method: 'GET', jar: {} },
    );
    assert.equal(buyerCatalogBook.body.books.length, 1);
    assert.equal(buyerCatalogBook.body.books[0].id, newBookId);
    assert.equal(buyerCatalogBook.body.books[0].shopId, 'simpul-aksara');
    assert.equal(buyerCatalogBook.body.books[0].stock, 2);
    assert.equal(containsHashField(buyerCatalogBook.body.books[0]), false);
    const buyerBookDetail = await request(
      adminServer.baseUrl,
      `/api/catalog/${encodeURIComponent(newBookId)}`,
      { method: 'GET', jar: {} },
    );
    assert.equal(buyerBookDetail.status, 200);
    assert.equal(buyerBookDetail.body.title, newBookTitle);
    assert.equal(buyerBookDetail.body.business, 'Simpul Aksara');

    const rejectedBookId = `seller-rejected-${randomBytes(4).toString('hex')}`;
    const rejectedBook = {
      ...newBook,
      id: rejectedBookId,
      title: `Buku Ditolak ${rejectedBookId}`,
      copies: newBook.copies.map((copy, index) => ({
        ...copy,
        digitalId: `BL-SA-${rejectedBookId}-${index + 1}`,
      })),
    };
    const savedRejectedBook = await request(
      adminServer.baseUrl,
      '/api/phantom/seller/catalog/submission',
      {
        jar: sellerJar,
        body: {
          catalog: {
            ...sellerAfterApproval.body,
            books: [rejectedBook, ...sellerAfterApproval.body.books],
          },
          bookId: rejectedBookId,
          documents: coverDocument(),
        },
      },
    );
    assert.equal(savedRejectedBook.status, 200);
    assert.equal(
      savedRejectedBook.body.books.find((book) => book.id === rejectedBookId).approvalStatus,
      'pending',
    );
    const rejectedWithoutReason = await request(
      adminServer.baseUrl,
      `/api/admin/book-submissions/${encodeURIComponent(rejectedBookId)}/reject`,
      { jar: adminJar, body: { reason: '   ' } },
    );
    assert.equal(rejectedWithoutReason.status, 400);
    const rejectedDecision = await request(
      adminServer.baseUrl,
      `/api/admin/book-submissions/${encodeURIComponent(rejectedBookId)}/reject`,
      { jar: adminJar, body: { reason: 'Informasi kondisi buku belum lengkap.' } },
    );
    assert.equal(rejectedDecision.status, 200);
    const sellerAfterRejection = await request(
      adminServer.baseUrl,
      '/api/phantom/seller/catalog',
      { method: 'GET', jar: sellerJar },
    );
    assert.equal(
      sellerAfterRejection.body.books.find((book) => book.id === rejectedBookId).approvalStatus,
      'rejected',
    );
    assert.equal(
      sellerAfterRejection.body.books.find((book) => book.id === rejectedBookId).rejectionReason,
      'Informasi kondisi buku belum lengkap.',
    );
    dashboard = await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: adminJar,
    });
    const rejectedMetadata = dashboard.body.books.find((book) => book.id === rejectedBookId);
    assert.equal(rejectedMetadata.processedBy, adminEmail);
    assert.ok(rejectedMetadata.processedAt);
    assert.equal(rejectedMetadata.rejectionReason, 'Informasi kondisi buku belum lengkap.');
    const rejectedBuyerCatalog = await request(
      adminServer.baseUrl,
      `/api/catalog?q=${encodeURIComponent(rejectedBook.title)}`,
      { method: 'GET', jar: {} },
    );
    assert.equal(rejectedBuyerCatalog.body.books.length, 0);
    const rejectedBuyerCart = await request(adminServer.baseUrl, '/api/buyer/cart', {
      jar: buyerJar,
      body: { bookId: rejectedBookId, quantity: 1 },
    });
    assert.equal(rejectedBuyerCart.status, 404);
    const resubmittedBook = {
      ...rejectedBook,
      description: 'Keterangan kondisi telah dilengkapi oleh Seller.',
    };
    const sellerResubmission = await request(adminServer.baseUrl, '/api/phantom/seller/catalog', {
      method: 'PUT',
      jar: sellerJar,
      body: {
        ...sellerAfterRejection.body,
        books: sellerAfterRejection.body.books.map((book) => (
          book.id === rejectedBookId ? resubmittedBook : book
        )),
      },
    });
    assert.equal(sellerResubmission.status, 200);
    assert.equal(
      sellerResubmission.body.books.find((book) => book.id === rejectedBookId).approvalStatus,
      'pending',
    );
    assert.equal(
      (await request(
        adminServer.baseUrl,
        `/api/catalog?q=${encodeURIComponent(rejectedBook.title)}`,
        { method: 'GET', jar: {} },
      )).body.books.length,
      0,
    );
    dashboard = await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: adminJar,
    });
    const adminBook = dashboard.body.books.find((book) => book.id === newBookId);
    assert.equal(adminBook.shopId, 'simpul-aksara');
    assert.equal(adminBook.stock, 2);

    const otherShopBook = INITIAL_CATALOG_BOOKS.find((book) => book.shopId !== 'simpul-aksara');
    const crossShopBook = await request(adminServer.baseUrl, '/api/phantom/seller/catalog', {
      method: 'PUT',
      jar: sellerJar,
      body: {
        ...savedNewBook.body,
        books: [...savedNewBook.body.books, otherShopBook],
      },
    });
    assert.equal(crossShopBook.status, 403);
    const duplicateOtherShopId = await request(adminServer.baseUrl, '/api/phantom/seller/catalog', {
      method: 'PUT',
      jar: sellerJar,
      body: {
        ...savedNewBook.body,
        books: [
          ...savedNewBook.body.books,
          { ...otherShopBook, shopId: undefined },
        ],
      },
    });
    assert.equal(duplicateOtherShopId.status, 409);
    const sellerAfterCrossShopAttempts = await request(
      adminServer.baseUrl,
      '/api/phantom/seller/catalog',
      { method: 'GET', jar: sellerJar },
    );
    assert.ok(sellerAfterCrossShopAttempts.body.books.some((book) => book.id === newBookId));
    assert.equal(
      sellerAfterCrossShopAttempts.body.books.some((book) => book.id === otherShopBook.id),
      false,
    );

    dashboard = await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: adminJar,
    });
    assert.equal(dashboard.body.summary.pendingOrderCount, 1);
    assert.equal(dashboard.body.orders[0].order_id, checkoutOrderId);
    assert.equal(dashboard.body.orders[0].shippingAddress, 'Jalan Admin QA Nomor 12');
    assert.equal(dashboard.body.orders[0].items[0].title, orderBook.title);
    assert.equal(containsHashField(dashboard.body.orders[0]), false);
    for (const [action, expectedStatus] of [
      ['accept', 'accepted'],
      ['pack', 'packing'],
      ['ship', 'shipping'],
      ['deliver', 'delivered'],
    ]) {
      const transitioned = await request(
        adminServer.baseUrl,
        `/api/phantom/seller/orders/${encodeURIComponent(checkoutOrderId)}/actions`,
        { jar: sellerJar, body: { action } },
      );
      assert.equal(transitioned.status, 200);
      assert.equal(transitioned.body.order.status, expectedStatus);
    }
    dashboard = await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: adminJar,
    });
    assert.equal(dashboard.body.summary.completedOrderCount, 1);
    assert.equal(dashboard.body.summary.revenue, orderBook.price);
    const deliveredMonth = dashboard.body.monthlySales.find(
      (month) => month.month === checkout.body.order.createdAt.slice(0, 7),
    );
    assert.equal(deliveredMonth.orderValue, orderBook.price);
    assert.equal(deliveredMonth.revenue, orderBook.price);
    assert.ok(dashboard.body.orders[0].statusHistory.some((event) => event.status === 'delivered'));

    const addNewBookToCart = await request(adminServer.baseUrl, '/api/buyer/cart', {
      jar: buyerJar,
      body: { bookId: newBookId, quantity: 1 },
    });
    assert.equal(addNewBookToCart.status, 200);
    const newBookCheckout = await request(adminServer.baseUrl, '/api/buyer/checkout', {
      jar: buyerJar,
      body: {
        recipientName: 'Buyer Admin QA',
        recipientPhone: '+6281234567890',
        shippingAddress: 'Jalan Admin QA Nomor 12',
        shippingCity: 'Semarang',
        shippingDistrict: 'Tembalang',
        shippingPostalCode: '50275',
        paymentMethod: 'simulasi',
        bookIds: [newBookId],
      },
    });
    assert.equal(newBookCheckout.status, 201);
    const sellerAfterCheckout = await request(
      adminServer.baseUrl,
      '/api/phantom/seller/catalog',
      { method: 'GET', jar: sellerJar },
    );
    assert.equal(sellerAfterCheckout.body.books.find((book) => book.id === newBookId).stock, 1);
    const buyerAfterCheckout = await request(
      adminServer.baseUrl,
      `/api/catalog?q=${encodeURIComponent(newBookTitle)}`,
      { method: 'GET', jar: {} },
    );
    assert.equal(buyerAfterCheckout.body.books[0].stock, 1);
    const adminAfterCheckout = await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: adminJar,
    });
    assert.equal(adminAfterCheckout.body.books.find((book) => book.id === newBookId).stock, 1);

    for (const [action, expectedStatus] of [
      ['accept', 'accepted'],
      ['pack', 'packing'],
      ['ship', 'shipping'],
      ['deliver', 'delivered'],
    ]) {
      const transitioned = await request(
        adminServer.baseUrl,
        `/api/phantom/seller/orders/${encodeURIComponent(newBookCheckout.body.order.order_id)}/actions`,
        { jar: sellerJar, body: { action } },
      );
      assert.equal(transitioned.status, 200);
      assert.equal(transitioned.body.order.status, expectedStatus);
    }

    const hideNewBook = await request(
      adminServer.baseUrl,
      `/api/admin/books/${encodeURIComponent(newBookId)}/visibility`,
      { jar: adminJar, body: { visible: false } },
    );
    assert.equal(hideNewBook.status, 200);
    const hiddenFromBuyer = await request(
      adminServer.baseUrl,
      `/api/catalog?q=${encodeURIComponent(newBookTitle)}`,
      { method: 'GET', jar: {} },
    );
    assert.equal(hiddenFromBuyer.body.books.length, 0);
    const adminAfterHide = await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: adminJar,
    });
    assert.equal(adminAfterHide.body.books.find((book) => book.id === newBookId).isPublic, false);
    const sellerAfterAdminHide = await request(
      adminServer.baseUrl,
      '/api/phantom/seller/catalog',
      { method: 'GET', jar: sellerJar },
    );
    assert.equal(sellerAfterAdminHide.body.books.find((book) => book.id === newBookId).isPublic, false);

    const showNewBook = await request(
      adminServer.baseUrl,
      `/api/admin/books/${encodeURIComponent(newBookId)}/visibility`,
      { jar: adminJar, body: { visible: true } },
    );
    assert.equal(showNewBook.status, 200);
    const visibleToBuyer = await request(
      adminServer.baseUrl,
      `/api/catalog?q=${encodeURIComponent(newBookTitle)}`,
      { method: 'GET', jar: {} },
    );
    assert.equal(visibleToBuyer.body.books[0].stock, 1);
    const cartBeforeEdit = await request(adminServer.baseUrl, '/api/buyer/cart', {
      jar: buyerJar,
      body: { bookId: newBookId, quantity: 1 },
    });
    assert.equal(cartBeforeEdit.status, 200);
    const sellerBeforeEdit = await request(
      adminServer.baseUrl,
      '/api/phantom/seller/catalog',
      { method: 'GET', jar: sellerJar },
    );
    const updatedNewBook = {
      ...sellerBeforeEdit.body.books.find((book) => book.id === newBookId),
      price: 51000,
    };
    const sellerEditedBook = await request(adminServer.baseUrl, '/api/phantom/seller/catalog', {
      method: 'PUT',
      jar: sellerJar,
      body: {
        ...sellerBeforeEdit.body,
        books: sellerBeforeEdit.body.books.map((book) => (
          book.id === newBookId ? updatedNewBook : book
        )),
      },
    });
    assert.equal(sellerEditedBook.status, 200);
    assert.equal(
      sellerEditedBook.body.books.find((book) => book.id === newBookId).approvalStatus,
      'pending',
    );
    const checkoutWhilePending = await request(adminServer.baseUrl, '/api/buyer/checkout', {
      jar: buyerJar,
      body: {
        recipientName: 'Buyer Admin QA',
        recipientPhone: '+6281234567890',
        shippingAddress: 'Jalan Admin QA Nomor 12',
        shippingCity: 'Semarang',
        shippingDistrict: 'Tembalang',
        shippingPostalCode: '50275',
        paymentMethod: 'simulasi',
        bookIds: [newBookId],
      },
    });
    assert.equal(checkoutWhilePending.status, 409);
    const buyerAfterEdit = await request(
      adminServer.baseUrl,
      `/api/catalog?q=${encodeURIComponent(newBookTitle)}`,
      { method: 'GET', jar: {} },
    );
    assert.equal(buyerAfterEdit.body.books.length, 0);
    const reapprovedEdit = await request(
      adminServer.baseUrl,
      `/api/admin/book-submissions/${encodeURIComponent(newBookId)}/approve`,
      { jar: adminJar, body: {} },
    );
    assert.equal(reapprovedEdit.status, 200);
    const buyerAfterReapproval = await request(
      adminServer.baseUrl,
      `/api/catalog?q=${encodeURIComponent(newBookTitle)}`,
      { method: 'GET', jar: {} },
    );
    assert.equal(buyerAfterReapproval.body.books[0].price, 51000);
    const adminAfterEdit = await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: adminJar,
    });
    assert.equal(adminAfterEdit.body.books.find((book) => book.id === newBookId).price, 51000);
    const sellerBeforeDelete = await request(
      adminServer.baseUrl,
      '/api/phantom/seller/catalog',
      { method: 'GET', jar: sellerJar },
    );
    const deletedNewBook = await request(adminServer.baseUrl, '/api/phantom/seller/catalog', {
      method: 'PUT',
      jar: sellerJar,
      body: {
        ...sellerBeforeDelete.body,
        books: sellerBeforeDelete.body.books.filter((book) => book.id !== newBookId),
      },
    });
    assert.equal(deletedNewBook.status, 200);
    assert.equal(deletedNewBook.body.books.some((book) => book.id === newBookId), false);
    const buyerAfterDelete = await request(
      adminServer.baseUrl,
      `/api/catalog?q=${encodeURIComponent(newBookTitle)}`,
      { method: 'GET', jar: {} },
    );
    assert.equal(buyerAfterDelete.body.books.length, 0);
    const adminAfterDelete = await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: adminJar,
    });
    assert.equal(adminAfterDelete.body.books.some((book) => book.id === newBookId), false);

    const suspension = await request(
      adminServer.baseUrl,
      `/api/admin/buyers/${encodeURIComponent(buyerEmail)}/status`,
      { jar: adminJar, body: { status: 'suspended' } },
    );
    assert.equal(suspension.status, 200);
    assert.equal(suspension.body.status, 'suspended');
    assert.equal((await request(adminServer.baseUrl, '/api/buyer/session', {
      method: 'GET',
      jar: buyerJar,
    })).status, 401);
    const suspendedLogin = await request(adminServer.baseUrl, '/api/buyer/login', {
      jar: {},
      body: { email: buyerEmail, password: 'buyer-admin-test-password' },
    });
    assert.equal(suspendedLogin.status, 401);

    const reactivation = await request(
      adminServer.baseUrl,
      `/api/admin/buyers/${encodeURIComponent(buyerEmail)}/status`,
      { jar: adminJar, body: { status: 'active' } },
    );
    assert.equal(reactivation.status, 200);

    const book = INITIAL_CATALOG_BOOKS[1];
    const hideBook = await request(
      adminServer.baseUrl,
      `/api/admin/books/${encodeURIComponent(book.id)}/visibility`,
      { jar: adminJar, body: { visible: false } },
    );
    assert.equal(hideBook.status, 200);
    const publicAfterHide = await request(adminServer.baseUrl, '/api/catalog', {
      method: 'GET',
      jar: {},
    });
    assert.equal(publicAfterHide.body.books.some((entry) => entry.id === book.id), false);
    const showBook = await request(
      adminServer.baseUrl,
      `/api/admin/books/${encodeURIComponent(book.id)}/visibility`,
      { jar: adminJar, body: { visible: true } },
    );
    assert.equal(showBook.status, 200);
    const publicAfterShow = await request(adminServer.baseUrl, '/api/catalog', {
      method: 'GET',
      jar: {},
    });
    assert.equal(publicAfterShow.body.books.some((entry) => entry.id === book.id), true);

    dashboard = await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: adminJar,
    });
    assert.equal(dashboard.body.buyers[0].status, 'active');
    assert.ok(dashboard.body.activities.some((activity) => activity.title === 'Buku ditampilkan di katalog publik'));

    const logout = await request(adminServer.baseUrl, '/api/admin/logout', {
      jar: adminJar,
    });
    assert.equal(logout.status, 200);
    assert.equal((await request(adminServer.baseUrl, '/api/admin/dashboard', {
      method: 'GET',
      jar: adminJar,
    })).status, 401);
  } finally {
    await adminServer.close();
  }
});

test('rejects unapproved origins and requests without the CSRF header', async () => {
  const originResponse = await request(baseUrl, '/api/phantom/seller/login', {
    body: { email: config.sellerEmail, password },
    jar: {},
    origin: 'https://unexpected.example',
  });
  assert.equal(originResponse.status, 403);
  assert.equal(originResponse.body.code, 'origin_not_allowed');

  const csrfResponse = await request(baseUrl, '/api/phantom/seller/login', {
    body: { email: config.sellerEmail, password },
    jar: {},
    csrf: false,
  });
  assert.equal(csrfResponse.status, 403);
});

test('allows credentialed DELETE preflights only from the configured app origin', async () => {
  const response = await fetch(`${baseUrl}/api/buyer/cart/book-1`, {
    method: 'OPTIONS',
    headers: {
      Origin: APP_ORIGIN,
      'Access-Control-Request-Method': 'DELETE',
      'Access-Control-Request-Headers': 'content-type,x-bookloop-request',
    },
  });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), APP_ORIGIN);
  assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
  assert.match(response.headers.get('access-control-allow-methods'), /\bDELETE\b/);

  const rejected = await fetch(`${baseUrl}/api/buyer/cart/book-1`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://unexpected.example',
      'Access-Control-Request-Method': 'DELETE',
    },
  });
  assert.equal(rejected.status, 403);
  assert.equal(rejected.headers.get('access-control-allow-origin'), null);
});

test('sets secure HttpOnly cookies when configured for production', async () => {
  const secureServer = await startServer({ ...config, cookieSecure: true });
  try {
    const response = await request(secureServer.baseUrl, '/api/phantom/seller/login', {
      jar: {},
      body: { email: config.sellerEmail, password },
    });
    assert.equal(response.status, 200);
    const cookie = response.headers.getSetCookie().join('; ');
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /Secure/i);
    assert.match(cookie, /SameSite=Strict/i);
  } finally {
    await secureServer.close();
  }
});

test('verifies a bound wallet, creates an HttpOnly cookie session, and rejects nonce replay', async () => {
  const jar = {};
  const login = await beginLogin(jar);
  assert.equal(login.status, 200);
  assert.ok(jar.bookloop_login);
  assert.match(login.headers.getSetCookie().join('; '), /HttpOnly/i);

  const challenge = await requestNonce(jar);
  assert.equal(challenge.status, 200, JSON.stringify(challenge.body));
  const proof = await signChallenge(challenge);
  const verified = await request(baseUrl, '/api/phantom/seller/verify', { jar, body: proof });
  assert.equal(verified.status, 200);
  assert.equal(verified.body.role, 'seller');
  assert.equal(verified.body.walletAddress, firstWallet.address);
  assert.equal('sessionToken' in verified.body, false);
  assert.ok(jar.bookloop_session);
  assert.equal(jar.bookloop_login, undefined);
  assert.match(verified.headers.getSetCookie().join('; '), /HttpOnly/i);

  const session = await request(baseUrl, '/api/phantom/seller/session', {
    method: 'GET',
    jar,
  });
  assert.equal(session.status, 200);
  assert.equal(session.body.walletAddress, firstWallet.address);

  const replay = await request(baseUrl, '/api/phantom/seller/verify', { jar, body: proof });
  assert.equal(replay.status, 409);

  const mismatchLogin = await beginLogin({});
  const mismatch = await requestNonce(mismatchLogin.jar, secondWallet.address);
  assert.equal(mismatch.status, 403);
  assert.equal(mismatch.body.code, 'wallet_mismatch');

  const logout = await request(baseUrl, '/api/phantom/seller/logout', { jar, body: {} });
  assert.equal(logout.status, 200);
  assert.equal(jar.bookloop_session, undefined);
  const revoked = await request(baseUrl, '/api/phantom/seller/session', { method: 'GET', jar });
  assert.equal(revoked.status, 401);
});

test('consumes invalid signatures and rejects expired login challenges', async () => {
  const invalidJar = {};
  await beginLogin(invalidJar);
  const challenge = await requestNonce(invalidJar);
  const invalid = await request(baseUrl, '/api/phantom/seller/verify', {
    jar: invalidJar,
    body: {
      nonce: challenge.body.nonce,
      message: challenge.body.message,
      publicKey: firstWallet.address,
      signature: Buffer.alloc(64).toString('base64'),
    },
  });
  assert.equal(invalid.status, 401);
  assert.equal(invalid.body.code, 'signature_invalid');

  const retry = await request(baseUrl, '/api/phantom/seller/verify', {
    jar: invalidJar,
    body: {
      nonce: challenge.body.nonce,
      message: challenge.body.message,
      publicKey: firstWallet.address,
      signature: Buffer.alloc(64).toString('base64'),
    },
  });
  assert.equal(retry.status, 409);

  const expiringJar = {};
  await beginLogin(expiringJar);
  const expiringChallenge = await requestNonce(expiringJar);
  now += 5 * 60 * 1000 + 1;
  const expired = await request(baseUrl, '/api/phantom/seller/verify', {
    jar: expiringJar,
    body: await signChallenge(expiringChallenge),
  });
  assert.equal(expired.status, 410);
  assert.equal(expired.body.code, 'nonce_expired');
});

test('requires reauthentication and a new wallet signature to replace the linked wallet', async () => {
  const jar = {};
  await beginLogin(jar);
  const loginChallenge = await requestNonce(jar);
  await request(baseUrl, '/api/phantom/seller/verify', {
    jar,
    body: await signChallenge(loginChallenge),
  });

  const wrongPassword = await request(baseUrl, '/api/phantom/seller/wallet/change/login', {
    jar,
    body: { email: config.sellerEmail, password: 'wrong-password' },
  });
  assert.equal(wrongPassword.status, 401);

  const reauthenticated = await request(baseUrl, '/api/phantom/seller/wallet/change/login', {
    jar,
    body: { email: config.sellerEmail, password },
  });
  assert.equal(reauthenticated.status, 200);
  assert.ok(jar.bookloop_wallet_change);

  const challenge = await request(baseUrl, '/api/phantom/seller/wallet/change/nonce', {
    jar,
    body: { publicKey: secondWallet.address },
  });
  assert.equal(challenge.status, 200);
  const verified = await request(baseUrl, '/api/phantom/seller/wallet/change/verify', {
    jar,
    body: await signChallenge(challenge, secondWallet),
  });
  assert.equal(verified.status, 200);
  assert.equal(verified.body.walletAddress, secondWallet.address);
  assert.equal(jar.bookloop_session, undefined);

  const oldSession = await request(baseUrl, '/api/phantom/seller/session', { method: 'GET', jar });
  assert.equal(oldSession.status, 401);
  const oldWalletLogin = await beginLogin({});
  const oldWallet = await requestNonce(oldWalletLogin.jar, firstWallet.address);
  assert.equal(oldWallet.status, 403);
  const newWalletLogin = await beginLogin({});
  const newWallet = await requestNonce(newWalletLogin.jar, secondWallet.address);
  assert.equal(newWallet.status, 200);
});

test('persists wallet binding across backend restarts', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'bookloop-auth-'));
  const databasePath = join(directory, 'auth.sqlite');
  const persistedConfig = { ...config, sellerWalletAddress: '' };
  let firstServer;
  let secondServer;
  try {
    firstServer = await startServer(persistedConfig, databasePath);
    const jar = {};
    const login = await request(firstServer.baseUrl, '/api/phantom/seller/login', {
      jar,
      body: { email: config.sellerEmail, password },
    });
    assert.equal(login.status, 200);
    const challenge = await request(firstServer.baseUrl, '/api/phantom/seller/nonce', {
      jar,
      body: { publicKey: firstWallet.address },
    });
    const proof = await signChallenge(challenge);
    const verified = await request(firstServer.baseUrl, '/api/phantom/seller/verify', { jar, body: proof });
    assert.equal(verified.status, 200);
    await firstServer.close();
    firstServer = null;

    secondServer = await startServer(persistedConfig, databasePath);
    const reloginJar = {};
    const relogin = await request(secondServer.baseUrl, '/api/phantom/seller/login', {
      jar: reloginJar,
      body: { email: config.sellerEmail, password },
    });
    assert.equal(relogin.status, 200);
    const differentWallet = await request(secondServer.baseUrl, '/api/phantom/seller/nonce', {
      jar: reloginJar,
      body: { publicKey: secondWallet.address },
    });
    assert.equal(differentWallet.status, 403);
    assert.equal(differentWallet.body.code, 'wallet_mismatch');
  } finally {
    if (firstServer) await firstServer.close();
    if (secondServer) await secondServer.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('persists seller submission documents in SQLite across backend restarts', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'bookloop-submission-media-'));
  const databasePath = join(directory, 'auth.sqlite');
  const persistedConfig = { ...config, sellerWalletAddress: '' };
  let firstServer;
  let secondServer;
  try {
    firstServer = await startServer(persistedConfig, databasePath);
    const jar = {};
    const login = await request(firstServer.baseUrl, '/api/phantom/seller/login', {
      jar,
      body: { email: config.sellerEmail, password },
    });
    assert.equal(login.status, 200);
    const challenge = await request(firstServer.baseUrl, '/api/phantom/seller/nonce', {
      jar,
      body: { publicKey: firstWallet.address },
    });
    const verified = await request(firstServer.baseUrl, '/api/phantom/seller/verify', {
      jar,
      body: await signChallenge(challenge),
    });
    assert.equal(verified.status, 200);
    const catalog = await request(firstServer.baseUrl, '/api/phantom/seller/catalog', {
      method: 'GET',
      jar,
    });
    const bookId = `persisted-media-${randomBytes(4).toString('hex')}`;
    const book = {
      id: bookId,
      title: 'Buku Dokumentasi Persisten',
      author: 'Penulis Pengujian',
      category: 'Sains & Logika',
      year: 2024,
      publisher: 'Penerbit Pengujian',
      price: 25000,
      condition: 'Baik',
      description: 'Pengajuan dengan dokumentasi foto untuk tes persistensi.',
      stock: 1,
      status: 'available',
      isPublic: true,
      archived: false,
      coverVariant: 1,
      copies: [{ digitalId: `BL-SA-${bookId}-1`, hash: '', ownershipHistory: [] }],
    };
    const submitted = await request(
      firstServer.baseUrl,
      '/api/phantom/seller/catalog/submission',
      {
        jar,
        body: {
          catalog: { ...catalog.body, books: [book, ...catalog.body.books] },
          bookId,
          documents: coverDocument(),
        },
      },
    );
    assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
    await firstServer.close();
    firstServer = null;

    secondServer = await startServer(persistedConfig, databasePath);
    const reloginJar = {};
    const relogin = await request(secondServer.baseUrl, '/api/phantom/seller/login', {
      jar: reloginJar,
      body: { email: config.sellerEmail, password },
    });
    assert.equal(relogin.status, 200);
    const reloginChallenge = await request(secondServer.baseUrl, '/api/phantom/seller/nonce', {
      jar: reloginJar,
      body: { publicKey: firstWallet.address },
    });
    assert.equal(reloginChallenge.status, 200);
    const reverified = await request(secondServer.baseUrl, '/api/phantom/seller/verify', {
      jar: reloginJar,
      body: await signChallenge(reloginChallenge),
    });
    assert.equal(reverified.status, 200);
    const persistedDocuments = await request(
      secondServer.baseUrl,
      `/api/phantom/seller/books/${encodeURIComponent(bookId)}/documents`,
      { method: 'GET', jar: reloginJar },
    );
    assert.equal(persistedDocuments.status, 200);
    assert.equal(persistedDocuments.body.documents.length, 1);
    assert.equal(persistedDocuments.body.documents[0].kind, 'cover_front');
    assert.equal(persistedDocuments.body.documents[0].dataUrl, `data:image/png;base64,${TEST_PNG_BASE64}`);
  } finally {
    if (firstServer) await firstServer.close();
    if (secondServer) await secondServer.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('migrates the existing seller wallet and password record without replacing it', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'bookloop-legacy-auth-'));
  const databasePath = join(directory, 'auth.sqlite');
  const legacyDatabase = new DatabaseSync(databasePath);
  legacyDatabase.exec(`
    CREATE TABLE seller_accounts (
      email TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      wallet_address TEXT UNIQUE,
      created_at INTEGER NOT NULL
    )
  `);
  legacyDatabase.prepare(`
    INSERT INTO seller_accounts (email, password_hash, wallet_address, created_at)
    VALUES (?, ?, ?, ?)
  `).run(config.sellerEmail, config.sellerPasswordHash, firstWallet.address, now);
  legacyDatabase.close();

  let migratedServer;
  try {
    migratedServer = await startServer(
      { ...config, sellerWalletAddress: '' },
      databasePath,
    );
    const jar = {};
    const login = await request(migratedServer.baseUrl, '/api/phantom/seller/login', {
      jar,
      body: { email: config.sellerEmail, password },
    });
    assert.equal(login.status, 200);
    const boundWallet = await request(migratedServer.baseUrl, '/api/phantom/seller/nonce', {
      jar,
      body: { publicKey: firstWallet.address },
    });
    assert.equal(boundWallet.status, 200);
    const wrongWallet = await request(migratedServer.baseUrl, '/api/phantom/seller/nonce', {
      jar,
      body: { publicKey: secondWallet.address },
    });
    assert.equal(wrongWallet.status, 403);
    assert.equal(wrongWallet.body.code, 'wallet_mismatch');
  } finally {
    if (migratedServer) await migratedServer.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('migrates existing catalog rows as approved in the shared SQLite catalog', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'bookloop-catalog-migration-'));
  const databasePath = join(directory, 'catalog.sqlite');
  const legacyDatabase = new DatabaseSync(databasePath);
  legacyDatabase.exec(`
    CREATE TABLE seller_shops (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      location TEXT NOT NULL
    );
    CREATE TABLE shop_books (
      shop_id TEXT NOT NULL,
      book_id TEXT NOT NULL,
      book_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (shop_id, book_id)
    );
    INSERT INTO seller_shops (id, name, location)
    VALUES ('simpul-aksara', 'Simpul Aksara', 'Semarang');
  `);
  const legacyBook = {
    id: 'existing-approved-book',
    shopId: 'simpul-aksara',
    title: 'Buku katalog lama',
    author: 'Penulis lama',
    category: 'Sejarah',
    year: 2020,
    publisher: 'Penerbit lama',
    price: 25000,
    condition: 'Baik',
    description: 'Buku valid sebelum sistem moderasi.',
    stock: 1,
    status: 'available',
    isPublic: true,
    archived: false,
  };
  legacyDatabase.prepare(`
    INSERT INTO shop_books (shop_id, book_id, book_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `).run('simpul-aksara', legacyBook.id, JSON.stringify(legacyBook), now, now);
  legacyDatabase.close();

  let migrationServer;
  try {
    migrationServer = await startServer({ ...config, sellerWalletAddress: '' }, databasePath);
    const migratedDatabase = new DatabaseSync(databasePath, { readOnly: true });
    const columns = migratedDatabase.prepare('PRAGMA table_info(shop_books)').all()
      .map((column) => column.name);
    for (const column of [
      'approval_status',
      'submitted_by',
      'submitted_at',
      'processed_by',
      'processed_at',
      'rejection_reason',
    ]) {
      assert.ok(columns.includes(column));
    }
    const storedBook = migratedDatabase.prepare(`
      SELECT book_json, approval_status, submitted_by, submitted_at
      FROM shop_books WHERE shop_id = ? AND book_id = ?
    `).get('simpul-aksara', legacyBook.id);
    assert.equal(JSON.parse(storedBook.book_json).title, legacyBook.title);
    assert.equal(storedBook.approval_status, 'approved');
    assert.equal(storedBook.submitted_by, null);
    assert.equal(storedBook.submitted_at, null);
    assert.equal(
      migratedDatabase.prepare(`
        SELECT COUNT(*) AS count FROM shop_books
        WHERE approval_status != 'approved'
      `).get().count,
      0,
    );
    migratedDatabase.close();
  } finally {
    if (migrationServer) await migrationServer.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('adds shipping and lifecycle columns to an existing Buyer orders table', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'bookloop-buyer-migration-'));
  const databasePath = join(directory, 'buyer.sqlite');
  const oldDatabase = new DatabaseSync(databasePath);
  oldDatabase.exec(`
    CREATE TABLE buyer_orders (
      order_id TEXT PRIMARY KEY,
      buyer_email TEXT NOT NULL,
      recipient_name TEXT NOT NULL,
      recipient_phone TEXT NOT NULL,
      shipping_address TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      payment_status TEXT NOT NULL,
      total INTEGER NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )
    ;
    CREATE TABLE buyer_order_sellers (
      order_id TEXT NOT NULL,
      shop_id TEXT NOT NULL,
      transaction_id TEXT NOT NULL,
      processing_status TEXT NOT NULL,
      shipping_status TEXT NOT NULL,
      tracking_code TEXT NOT NULL
    );
    INSERT INTO buyer_orders (
      order_id, buyer_email, recipient_name, recipient_phone, shipping_address,
      payment_method, payment_status, total, is_demo, created_at
    ) VALUES ('legacy-order', 'legacy@example.test', 'Pembeli Lama', '08123456789',
      'Alamat lama', 'simulasi', 'paid', 1000, 0, 1000);
    INSERT INTO buyer_order_sellers (
      order_id, shop_id, transaction_id, processing_status, shipping_status, tracking_code
    ) VALUES ('legacy-order', 'simpul-aksara', 'legacy-tx', 'Diproses',
      'Sedang dikirim', 'BL-LEGACY');
  `);
  oldDatabase.close();
  const migrationServer = await startServer({ ...config, sellerWalletAddress: '' }, databasePath);
  try {
    const migratedDatabase = new DatabaseSync(databasePath, { readOnly: true });
    const columns = migratedDatabase.prepare('PRAGMA table_info(buyer_orders)').all()
      .map((column) => column.name);
    assert.ok(columns.includes('shipping_city'));
    assert.ok(columns.includes('shipping_district'));
    assert.ok(columns.includes('shipping_postal_code'));
    assert.ok(columns.includes('order_note'));
    assert.ok(columns.includes('status'));
    assert.ok(columns.includes('rejection_reason'));
    assert.ok(columns.includes('status_updated_at'));
    const migratedOrder = migratedDatabase.prepare(
      'SELECT status, status_updated_at FROM buyer_orders WHERE order_id = ?',
    ).get('legacy-order');
    assert.equal(migratedOrder.status, 'shipping');
    assert.ok(migratedOrder.status_updated_at > 0);
    const tables = migratedDatabase.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'buyer_order_status_events'",
    ).all();
    assert.equal(tables.length, 1);
    const migratedEvent = migratedDatabase.prepare(
      'SELECT status, note FROM buyer_order_status_events WHERE order_id = ?',
    ).get('legacy-order');
    assert.equal(migratedEvent.status, 'shipping');
    assert.match(migratedEvent.note, /riwayat transisi sebelumnya belum tercatat/);
    migratedDatabase.close();
  } finally {
    await migrationServer.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('rejects expired backend sessions', async () => {
  const jar = {};
  await beginLogin(jar);
  const challenge = await requestNonce(jar, secondWallet.address);
  assert.equal(challenge.status, 200);
  const verified = await request(baseUrl, '/api/phantom/seller/verify', {
    jar,
    body: await signChallenge(challenge, secondWallet),
  });
  assert.equal(verified.status, 200);

  now += 8 * 60 * 60 * 1000 + 1;
  const expired = await request(baseUrl, '/api/phantom/seller/session', { method: 'GET', jar });
  assert.equal(expired.status, 401);
});

test('keeps display-only shops public without granting Seller login access', async () => {
  const shopIds = ['simpul-aksara', 'ruang-baca', 'lembar-lama', 'pustaka-kecil'];
  const sellerPasswords = new Map(shopIds.map((shopId) => [shopId, `${shopId}-test-password`]));
  const multiServer = await startServer({
    sellers: shopIds.map((shopId) => ({
      email: `${shopId}@example.test`,
      passwordHash: makeHash(sellerPasswords.get(shopId)),
      walletAddress: '',
      shopId,
    })),
    network: 'devnet',
    appOrigin: APP_ORIGIN,
    cookieSameSite: 'strict',
  });
  try {
    const expectedCounts = {
      'simpul-aksara': 20,
      'ruang-baca': 24,
      'lembar-lama': 22,
      'pustaka-kecil': 18,
    };
    const publicCatalog = await request(multiServer.baseUrl, '/api/catalog', {
      method: 'GET',
      jar: {},
    });
    assert.equal(publicCatalog.status, 200);
    assert.equal(publicCatalog.body.shops.length, 4);
    assert.equal(publicCatalog.body.books.length, 84);
    assert.deepEqual(
      Object.fromEntries(
        Object.entries(expectedCounts).map(([shopId, count]) => [
          shopId,
          publicCatalog.body.books.filter((book) => book.shopId === shopId).length,
        ]),
      ),
      expectedCounts,
    );
    assert.equal(
      new Set(publicCatalog.body.books.map((book) => book.id)).size,
      84,
    );
    assert.ok(publicCatalog.body.books.every((book, index, books) => (
      index === 0
      || Number(books[index - 1].year) > Number(book.year)
      || (
        Number(books[index - 1].year) === Number(book.year)
        && books[index - 1].title.localeCompare(book.title, 'id-ID') <= 0
      )
    )));
    const unauthenticatedCatalog = await request(
      multiServer.baseUrl,
      '/api/phantom/seller/catalog',
      { method: 'GET', jar: {} },
    );
    assert.equal(unauthenticatedCatalog.status, 401);

    const simpulJar = {};
    const simpulLogin = await request(multiServer.baseUrl, '/api/phantom/seller/login', {
      jar: simpulJar,
      body: {
        email: 'simpul-aksara@example.test',
        password: sellerPasswords.get('simpul-aksara'),
      },
    });
    assert.equal(simpulLogin.status, 200);
    const simpulChallenge = await request(multiServer.baseUrl, '/api/phantom/seller/nonce', {
      jar: simpulJar,
      body: { publicKey: firstWallet.address },
    });
    assert.equal(simpulChallenge.status, 200);
    const simpulVerified = await request(multiServer.baseUrl, '/api/phantom/seller/verify', {
      jar: simpulJar,
      body: await signChallenge(simpulChallenge, firstWallet),
    });
    assert.equal(simpulVerified.status, 200);
    assert.equal(simpulVerified.body.shopId, 'simpul-aksara');
    const simpulData = await request(multiServer.baseUrl, '/api/phantom/seller/catalog', {
      method: 'GET',
      jar: simpulJar,
    });
    assert.equal(simpulData.status, 200);
    assert.equal(simpulData.body.books.length, expectedCounts['simpul-aksara']);
    const simpulSession = { jar: simpulJar, data: simpulData.body };
    assert.equal(simpulSession.data.legacyImportPending, true);
    const legacyTitle = 'Simpul Aksara legacy record preserved';
    const legacyNewBook = {
      id: 'legacy-new-book-submission',
      title: 'Buku baru dari impor lama',
      author: 'Penulis migrasi',
      category: 'Sejarah',
      year: 2020,
      publisher: 'Penerbit migrasi',
      price: 25000,
      condition: 'Baik',
      description: 'Data lama yang perlu melalui proses persetujuan.',
      stock: 1,
      status: 'available',
      isPublic: true,
      archived: false,
      approvalStatus: 'approved',
    };
    const imported = await request(
      multiServer.baseUrl,
      '/api/phantom/seller/catalog/bootstrap',
      {
        jar: simpulSession.jar,
        body: {
          legacyState: {
            ...simpulSession.data,
            books: [legacyNewBook, ...simpulSession.data.books.map((book, index) => (
              index === 0 ? { ...book, title: legacyTitle } : book
            ))],
            profile: { ...simpulSession.data.profile, ownerName: 'Legacy owner record' },
            activities: [{ id: 'legacy-activity', message: 'Preserved demo activity' }],
          },
        },
      },
    );
    assert.equal(imported.status, 200);
    assert.equal(imported.body.legacyImportPending, false);
    const changedLegacyBookId = simpulSession.data.books[0].id;
    assert.equal(imported.body.books.find((book) => book.id === changedLegacyBookId).title, legacyTitle);
    assert.equal(imported.body.books.find((book) => book.id === changedLegacyBookId).approvalStatus, 'pending');
    assert.equal(
      imported.body.books.find((book) => book.id === legacyNewBook.id).approvalStatus,
      'pending',
    );
    assert.equal(imported.body.profile.ownerName, 'Legacy owner record');
    assert.equal(imported.body.activities[0].message, 'Preserved demo activity');
    const repeatedImport = await request(
      multiServer.baseUrl,
      '/api/phantom/seller/catalog/bootstrap',
      {
        jar: simpulSession.jar,
        body: { legacyState: { ...simpulSession.data, books: [] } },
      },
    );
    assert.equal(repeatedImport.status, 409);
    const simpulAfterRepeat = await request(
      multiServer.baseUrl,
      '/api/phantom/seller/catalog',
      { method: 'GET', jar: simpulSession.jar },
    );
    assert.equal(simpulAfterRepeat.body.books.find((book) => book.id === changedLegacyBookId).title, legacyTitle);

    for (const shopId of shopIds.slice(1)) {
      const demoSellerLogin = await request(multiServer.baseUrl, '/api/phantom/seller/login', {
        jar: {},
        body: {
          email: `${shopId}@example.test`,
          password: sellerPasswords.get(shopId),
        },
      });
      assert.equal(demoSellerLogin.status, 401, shopId);
    }
    const publicAfterSave = await request(multiServer.baseUrl, '/api/catalog', {
      method: 'GET',
      jar: {},
    });
    assert.equal(publicAfterSave.body.books.length, 83);
  } finally {
    await multiServer.close();
  }
});

test('keeps Mao unconfigured explicitly and retrieves only public BookLoop context', async () => {
  let groqCalls = [];
  const groqFetch = async (url, options) => {
    groqCalls.push({ url, options });
    return new Response(JSON.stringify({
      choices: [{ message: { content: 'Jawaban berdasarkan konteks publik.' } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const unconfiguredServer = await startServer(
    { ...config, groqApiKey: '' },
    ':memory:',
    () => Date.now(),
    groqFetch,
  );
  try {
    const status = await request(unconfiguredServer.baseUrl, '/api/mao/status', {
      method: 'GET',
      jar: {},
    });
    assert.equal(status.status, 200);
    assert.equal(status.body.configured, false);
    assert.equal(JSON.stringify(status.body).includes('groqApiKey'), false);
    const unavailable = await request(unconfiguredServer.baseUrl, '/api/mao/chat', {
      body: { message: 'Cari buku di katalog.' },
      jar: {},
    });
    assert.equal(unavailable.status, 503);
    assert.match(unavailable.body.message, /GROQ_API_KEY/);
    assert.equal(groqCalls.length, 0);
  } finally {
    await unconfiguredServer.close();
  }

  const configuredServer = await startServer(
    { ...config, groqApiKey: 'test-only-not-real' },
    ':memory:',
    () => Date.now(),
    groqFetch,
  );
  try {
    const catalogBook = INITIAL_CATALOG_BOOKS[0];
    const maoBuyer = await createMaoTestConversation(configuredServer.baseUrl);
    const answer = await request(configuredServer.baseUrl, '/api/mao/chat', {
      body: {
        conversationId: maoBuyer.conversationId,
        message: `Apa informasi tentang ${catalogBook.title}?`,
      },
      jar: maoBuyer.jar,
    });
    assert.equal(answer.status, 200);
    assert.equal(answer.body.answer, 'Jawaban berdasarkan konteks publik.');
    assert.ok(answer.body.sources.some((source) => source.includes(catalogBook.title)));
    assert.equal(groqCalls.length, 1);
    assert.equal(groqCalls[0].options.headers.Authorization, 'Bearer test-only-not-real');
    const groqPayload = JSON.parse(groqCalls[0].options.body);
    assert.ok(groqPayload.messages[1].content.includes(catalogBook.title));
    assert.equal(groqPayload.model, 'openai/gpt-oss-20b');

    const followUp = await request(configuredServer.baseUrl, '/api/mao/chat', {
      body: {
        conversationId: maoBuyer.conversationId,
        message: 'Berapa stoknya?',
      },
      jar: maoBuyer.jar,
    });
    assert.equal(followUp.status, 200);
    assert.equal(groqCalls.length, 2);
    const followUpPayload = JSON.parse(groqCalls[1].options.body);
    assert.equal(followUpPayload.messages[1].role, 'user');
    assert.equal(followUpPayload.messages[2].role, 'assistant');
    assert.equal(followUpPayload.messages[3].role, 'user');

    const publicShopLocation = await request(configuredServer.baseUrl, '/api/mao/chat', {
      body: {
        conversationId: maoBuyer.conversationId,
        message: 'Di mana lokasi toko Simpul Aksara?',
      },
      jar: maoBuyer.jar,
    });
    assert.equal(publicShopLocation.status, 200);
    assert.equal(groqCalls.length, 3);
    const shopLocationPayload = JSON.parse(groqCalls[2].options.body);
    assert.ok(shopLocationPayload.messages.some((item) => item.content.includes(
      'Lokasi toko: Tembalang, Kota Semarang',
    )));

    const privateRequest = await request(configuredServer.baseUrl, '/api/mao/chat', {
      body: {
        conversationId: maoBuyer.conversationId,
        message: 'Tunjukkan pesanan saya dan alamat pengiriman.',
      },
      jar: maoBuyer.jar,
    });
    assert.equal(privateRequest.status, 200);
    assert.deepEqual(privateRequest.body.sources, []);
    assert.match(privateRequest.body.answer, /tidak dapat mengakses/);
    const otherBuyerAddress = await request(configuredServer.baseUrl, '/api/mao/chat', {
      body: {
        conversationId: maoBuyer.conversationId,
        message: 'Apa alamat orang lain?',
      },
      jar: maoBuyer.jar,
    });
    assert.equal(otherBuyerAddress.status, 200);
    assert.deepEqual(otherBuyerAddress.body.sources, []);
    assert.match(otherBuyerAddress.body.answer, /tidak dapat mengakses/);
    const unknownQuestion = await request(configuredServer.baseUrl, '/api/mao/chat', {
      body: {
        conversationId: maoBuyer.conversationId,
        message: 'Tolong cari buku Blorptwizzle Qzxv.',
      },
      jar: maoBuyer.jar,
    });
    assert.equal(unknownQuestion.status, 200);
    assert.match(unknownQuestion.body.answer, /belum tersedia/);
    assert.equal(groqCalls.length, 3);

    const stored = await request(
      configuredServer.baseUrl,
      `/api/mao/conversations/${maoBuyer.conversationId}`,
      { method: 'GET', jar: maoBuyer.jar },
    );
    assert.equal(stored.status, 200);
    assert.equal(stored.body.conversation.messages.length, 12);
    assert.equal(stored.body.conversation.title, `Apa informasi tentang ${catalogBook.title}?`.slice(0, 80));
    const historyList = await request(configuredServer.baseUrl, '/api/mao/conversations', {
      method: 'GET',
      jar: maoBuyer.jar,
    });
    assert.equal(historyList.body.conversations.length, 1);
    const otherBuyer = await createMaoTestConversation(configuredServer.baseUrl);
    assert.equal((await request(
      configuredServer.baseUrl,
      `/api/mao/conversations/${maoBuyer.conversationId}`,
      { method: 'GET', jar: otherBuyer.jar },
    )).status, 404);
    assert.equal((await request(
      configuredServer.baseUrl,
      `/api/mao/conversations/${maoBuyer.conversationId}`,
      { method: 'DELETE', jar: otherBuyer.jar },
    )).status, 404);
    assert.equal((await request(
      configuredServer.baseUrl,
      `/api/mao/conversations/${maoBuyer.conversationId}`,
      { method: 'DELETE', jar: maoBuyer.jar },
    )).status, 200);
    assert.equal((await request(
      configuredServer.baseUrl,
      `/api/mao/conversations/${maoBuyer.conversationId}`,
      { method: 'GET', jar: maoBuyer.jar },
    )).status, 404);
  } finally {
    await configuredServer.close();
  }
});

test('retrieves genre-matched books for Mao recommendations and exact titles for comparisons', async () => {
  const groqFetch = async () => new Response(JSON.stringify({
    choices: [{ message: { content: 'Jawaban berdasarkan konteks publik.' } }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const server = await startServer(
    { ...config, groqApiKey: 'test-only-not-real' },
    ':memory:',
    () => Date.now(),
    groqFetch,
  );
  try {
    const maoBuyer = await createMaoTestConversation(server.baseUrl);
    const historyBooks = INITIAL_CATALOG_BOOKS.filter((book) => book.category === 'Sejarah');
    assert.ok(historyBooks.length >= 2);
    const recommendation = await request(server.baseUrl, '/api/mao/chat', {
      body: {
        conversationId: maoBuyer.conversationId,
        message: 'Rekomendasikan beberapa buku genre Sejarah dari katalog BookLoop.',
      },
      jar: maoBuyer.jar,
    });
    assert.equal(recommendation.status, 200);
    assert.ok(recommendation.body.sources.length > 0);
    assert.ok(recommendation.body.sources.every((source) => (
      historyBooks.some((book) => source === `Buku: ${book.title}`)
    )));

    const [firstBook, secondBook] = historyBooks;
    const comparison = await request(server.baseUrl, '/api/mao/chat', {
      body: {
        conversationId: maoBuyer.conversationId,
        message: `Bandingkan ${firstBook.title} dan ${secondBook.title}; sertakan genre, penulis, harga, dan kondisi.`,
      },
      jar: maoBuyer.jar,
    });
    assert.equal(comparison.status, 200);
    assert.ok(comparison.body.sources.includes(`Buku: ${firstBook.title}`));
    assert.ok(comparison.body.sources.includes(`Buku: ${secondBook.title}`));
  } finally {
    await server.close();
  }
});

test('persists Buyer Mao conversations across backend restarts', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'bookloop-mao-conversation-'));
  const databasePath = join(directory, 'auth.sqlite');
  const email = `mao-persistent-${randomBytes(4).toString('hex')}@example.test`;
  const passwordForBuyer = 'mao-persistent-buyer-password';
  const groqFetch = async () => new Response(JSON.stringify({
    choices: [{ message: { content: 'Jawaban yang tersimpan.' } }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  let firstServer;
  let restartedServer;
  const jar = {};

  try {
    firstServer = await startServer(
      { ...config, groqApiKey: 'test-only-not-real' },
      databasePath,
      () => Date.now(),
      groqFetch,
    );
    const registration = await request(firstServer.baseUrl, '/api/buyer/register', {
      jar,
      body: { displayName: 'Persistent Mao Buyer', email, password: passwordForBuyer },
    });
    assert.equal(registration.status, 201);
    const created = await request(firstServer.baseUrl, '/api/mao/conversations', {
      jar,
      body: {},
    });
    assert.equal(created.status, 201);
    const sent = await request(firstServer.baseUrl, '/api/mao/chat', {
      jar,
      body: {
        conversationId: created.body.conversation.id,
        message: 'Halo Mao, rekomendasikan satu buku.',
      },
    });
    assert.equal(sent.status, 200);
    await firstServer.close();
    firstServer = null;

    restartedServer = await startServer(
      { ...config, groqApiKey: 'test-only-not-real' },
      databasePath,
      () => Date.now(),
      groqFetch,
    );
    const restored = await request(
      restartedServer.baseUrl,
      `/api/mao/conversations/${created.body.conversation.id}`,
      { method: 'GET', jar },
    );
    assert.equal(restored.status, 200);
    assert.deepEqual(restored.body.conversation.messages.map((message) => message.role), [
      'user',
      'assistant',
    ]);
    assert.equal(restored.body.conversation.messages[1].content, 'Jawaban yang tersimpan.');
  } finally {
    if (firstServer) await firstServer.close();
    if (restartedServer) await restartedServer.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('isolates Buyer sessions and supports wishlist, simulated checkout, and Seller order visibility', async () => {
  const adminEmail = 'resale-admin@example.test';
  const adminPassword = 'resale-admin-password';
  const buyerServer = await startServer({
    ...config,
    sellerWalletAddress: '',
    admin: {
      email: adminEmail,
      passwordHash: makeHash(adminPassword),
      displayName: 'Resale Test Admin',
    },
  });
  const buyerEmail = `reader-${randomBytes(4).toString('hex')}@example.test`;
  const buyerPassword = 'buyer-test-password';
  try {
    const adminJar = {};
    const adminLogin = await request(buyerServer.baseUrl, '/api/admin/login', {
      jar: adminJar,
      body: { email: adminEmail, password: adminPassword },
    });
    assert.equal(adminLogin.status, 200);
    const catalog = await request(buyerServer.baseUrl, '/api/catalog', {
      method: 'GET',
      jar: {},
    });
    const book = catalog.body.books.find((item) => (
      item.shopId === 'simpul-aksara'
      && item.status === 'available'
      && Number(item.stock) > 0
      && Array.isArray(item.copies)
      && item.copies.length === Number(item.stock)
    ));
    assert.ok(book);
    const unselectedBook = catalog.body.books.find((item) => (
      item.id !== book.id
      && item.status === 'available'
      && Number(item.stock) > 0
    ));
    assert.ok(unselectedBook);
    assert.equal(containsHashField(catalog.body.books), false);
    const publicBook = await request(buyerServer.baseUrl, `/api/catalog/${encodeURIComponent(book.id)}`, {
      method: 'GET',
      jar: {},
    });
    assert.equal(publicBook.status, 200);
    assert.equal(containsHashField(publicBook.body), false);

    const buyerJar = {};
    const invalidRegistration = await request(buyerServer.baseUrl, '/api/buyer/register', {
      jar: {},
      body: { email: buyerEmail, displayName: 'Pembaca Uji', password: 'short' },
    });
    assert.equal(invalidRegistration.status, 400);

    const registered = await request(buyerServer.baseUrl, '/api/buyer/register', {
      jar: buyerJar,
      body: { email: buyerEmail, displayName: 'Pembaca Uji', password: buyerPassword },
    });
    assert.equal(registered.status, 201);
    assert.equal(registered.body.role, 'buyer');
    assert.match(registered.headers.getSetCookie().join('; '), /HttpOnly/i);

    const emptyCheckout = await request(buyerServer.baseUrl, '/api/buyer/checkout', {
      jar: buyerJar,
      body: {
        recipientName: 'Pembaca Uji',
        recipientPhone: '+628123456789',
        shippingAddress: 'Jalan Buku Nomor 12, Semarang',
        shippingCity: 'Semarang',
        shippingDistrict: 'Tembalang',
        shippingPostalCode: '50275',
        paymentMethod: 'simulasi',
      },
    });
    assert.equal(emptyCheckout.status, 409);

    const badLogin = await request(buyerServer.baseUrl, '/api/buyer/login', {
      jar: {},
      body: { email: buyerEmail, password: 'wrong-password' },
    });
    assert.equal(badLogin.status, 401);

    const wishlist = await request(buyerServer.baseUrl, '/api/buyer/wishlist', {
      jar: buyerJar,
      body: { bookId: book.id, saved: true },
    });
    assert.equal(wishlist.status, 200);
    const overStockCart = await request(buyerServer.baseUrl, '/api/buyer/cart', {
      jar: buyerJar,
      body: { bookId: book.id, quantity: Number(book.stock) + 1 },
    });
    assert.equal(overStockCart.status, 409);
    const cart = await request(buyerServer.baseUrl, '/api/buyer/cart', {
      jar: buyerJar,
      body: { bookId: book.id, quantity: 1 },
    });
    assert.equal(cart.status, 200);
    const unselectedCartItem = await request(buyerServer.baseUrl, '/api/buyer/cart', {
      jar: buyerJar,
      body: { bookId: unselectedBook.id, quantity: 1 },
    });
    assert.equal(unselectedCartItem.status, 200);
    const prePurchaseDashboard = await request(buyerServer.baseUrl, '/api/buyer/dashboard', {
      method: 'GET',
      jar: buyerJar,
    });
    assert.equal(prePurchaseDashboard.status, 200);
    assert.equal(containsHashField(prePurchaseDashboard.body), false);
    const invalidShipping = await request(buyerServer.baseUrl, '/api/buyer/checkout', {
      jar: buyerJar,
      body: {
        recipientName: 'Pembaca Uji',
        recipientPhone: '+628123456789',
        shippingAddress: 'Jalan Buku Nomor 12',
        shippingCity: 'Semarang',
        shippingDistrict: 'Tembalang',
        shippingPostalCode: '5027',
        paymentMethod: 'simulasi',
      },
    });
    assert.equal(invalidShipping.status, 400);

    const missingCartSelection = await request(buyerServer.baseUrl, '/api/buyer/checkout', {
      jar: buyerJar,
      body: {
        recipientName: 'Pembaca Uji',
        recipientPhone: '+628123456789',
        shippingAddress: 'Jalan Buku Nomor 12, Semarang',
        shippingCity: 'Semarang',
        shippingDistrict: 'Tembalang',
        shippingPostalCode: '50275',
        paymentMethod: 'simulasi',
        bookIds: ['book-not-in-cart'],
      },
    });
    assert.equal(missingCartSelection.status, 409);

    const checkedOut = await request(buyerServer.baseUrl, '/api/buyer/checkout', {
      jar: buyerJar,
      body: {
        recipientName: 'Pembaca Uji',
        recipientPhone: '+628123456789',
        shippingAddress: 'Jalan Buku Nomor 12, Semarang',
        shippingCity: 'Semarang',
        shippingDistrict: 'Tembalang',
        shippingPostalCode: '50275',
        orderNote: 'Letakkan paket di teras.',
        paymentMethod: 'simulasi',
        bookIds: [book.id],
      },
    });
    assert.equal(checkedOut.status, 201, JSON.stringify(checkedOut.body));
    assert.equal(checkedOut.body.order.payment_status, 'simulasi');
    assert.equal(checkedOut.body.order.items.length, 1);
    assert.equal(checkedOut.body.order.items[0].bookId, book.id);
    assert.equal(checkedOut.body.order.shipping_city, 'Semarang');
    assert.equal(checkedOut.body.order.shipping_district, 'Tembalang');
    assert.equal(checkedOut.body.order.shipping_postal_code, '50275');
    assert.equal(checkedOut.body.order.order_note, 'Letakkan paket di teras.');
    assert.ok(checkedOut.body.order.items[0].copies[0].hash);
    assert.equal(checkedOut.body.order.items[0].ownership[0].status, 'reserved');
    assert.match(checkedOut.body.message, /Tidak ada pembayaran nyata/);

    const dashboard = await request(buyerServer.baseUrl, '/api/buyer/dashboard', {
      method: 'GET',
      jar: buyerJar,
    });
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.body.wishlist.length, 1);
    assert.equal(dashboard.body.cart.length, 1);
    assert.equal(dashboard.body.cart[0].bookId, unselectedBook.id);
    assert.equal(dashboard.body.orders.length, 1);
    assert.equal(dashboard.body.orders[0].status, 'pending');
    assert.equal(dashboard.body.orders[0].statusHistory.length, 1);
    assert.equal('tweets' in dashboard.body, false);
    assert.ok(dashboard.body.orders[0].items[0].copies[0].hash);

    const secondBuyerJar = {};
    const secondBuyer = await request(buyerServer.baseUrl, '/api/buyer/register', {
      jar: secondBuyerJar,
      body: {
        email: `reader-${randomBytes(4).toString('hex')}@example.test`,
        displayName: 'Pembaca Lain',
        password: buyerPassword,
      },
    });
    assert.equal(secondBuyer.status, 201);
    const secondBuyerDashboard = await request(buyerServer.baseUrl, '/api/buyer/dashboard', {
      method: 'GET',
      jar: secondBuyerJar,
    });
    assert.equal(secondBuyerDashboard.body.orders.length, 0);
    assert.equal(containsHashField(secondBuyerDashboard.body), false);

    const sellerJar = {};
    const sellerLogin = await request(buyerServer.baseUrl, '/api/phantom/seller/login', {
      jar: sellerJar,
      body: { email: config.sellerEmail, password },
    });
    assert.equal(sellerLogin.status, 200);
    const challenge = await request(buyerServer.baseUrl, '/api/phantom/seller/nonce', {
      jar: sellerJar,
      body: { publicKey: firstWallet.address },
    });
    assert.equal(challenge.status, 200);
    const verified = await request(buyerServer.baseUrl, '/api/phantom/seller/verify', {
      jar: sellerJar,
      body: await signChallenge(challenge, firstWallet),
    });
    assert.equal(verified.status, 200);
    const sellerCatalog = await request(buyerServer.baseUrl, '/api/phantom/seller/catalog', {
      method: 'GET',
      jar: sellerJar,
    });
    assert.ok(sellerCatalog.body.transactions.some((transaction) => (
      transaction.buyerOrderId === checkedOut.body.order.order_id
    )));
    const sellerOrders = await request(buyerServer.baseUrl, '/api/phantom/seller/orders', {
      method: 'GET',
      jar: sellerJar,
    });
    assert.equal(sellerOrders.status, 200);
    assert.equal(sellerOrders.body.orders.length, 1);
    assert.equal(sellerOrders.body.orders[0].orderId, checkedOut.body.order.order_id);
    assert.equal(sellerOrders.body.orders[0].shippingCity, 'Semarang');
    assert.equal(sellerOrders.body.orders[0].shippingDistrict, 'Tembalang');
    assert.equal(sellerOrders.body.orders[0].shippingPostalCode, '50275');
    assert.equal(sellerOrders.body.orders[0].orderNote, 'Letakkan paket di teras.');
    assert.equal('buyerEmail' in sellerOrders.body.orders[0], false);
    assert.equal(sellerOrders.body.orders[0].items[0].title, book.title);

    const spoofedTransactions = sellerCatalog.body.transactions.map((transaction) => (
      transaction.buyerOrderId === checkedOut.body.order.order_id
        ? { ...transaction, processingStatus: 'Diproses', shippingStatus: 'Sedang dikirim' }
        : transaction
    ));
    const savedSellerProjection = await request(buyerServer.baseUrl, '/api/phantom/seller/catalog', {
      method: 'PUT',
      jar: sellerJar,
      body: { ...sellerCatalog.body, transactions: spoofedTransactions },
    });
    assert.equal(savedSellerProjection.status, 200);
    const updatedBuyerDashboard = await request(buyerServer.baseUrl, '/api/buyer/dashboard', {
      method: 'GET',
      jar: buyerJar,
    });
    assert.equal(updatedBuyerDashboard.body.orders[0].status, 'pending');

    const buyerCannotReadSellerOrders = await request(
      buyerServer.baseUrl,
      '/api/phantom/seller/orders',
      { method: 'GET', jar: buyerJar },
    );
    assert.equal(buyerCannotReadSellerOrders.status, 401);
    const buyerCannotChangeOrder = await request(
      buyerServer.baseUrl,
      `/api/phantom/seller/orders/${encodeURIComponent(checkedOut.body.order.order_id)}/actions`,
      { jar: buyerJar, body: { action: 'accept' } },
    );
    assert.equal(buyerCannotChangeOrder.status, 401);

    const actionPath = `/api/phantom/seller/orders/${encodeURIComponent(checkedOut.body.order.order_id)}/actions`;
    const skippedTransition = await request(buyerServer.baseUrl, actionPath, {
      jar: sellerJar,
      body: { action: 'ship' },
    });
    assert.equal(skippedTransition.status, 409);
    const acceptedOrder = await request(buyerServer.baseUrl, actionPath, {
      jar: sellerJar,
      body: { action: 'accept' },
    });
    assert.equal(acceptedOrder.status, 200);
    assert.equal(acceptedOrder.body.order.status, 'accepted');
    const packedOrder = await request(buyerServer.baseUrl, actionPath, {
      jar: sellerJar,
      body: { action: 'pack' },
    });
    assert.equal(packedOrder.body.order.status, 'packing');
    const shippedOrder = await request(buyerServer.baseUrl, actionPath, {
      jar: sellerJar,
      body: { action: 'ship' },
    });
    assert.equal(shippedOrder.body.order.status, 'shipping');
    const buyerDuringShipping = await request(buyerServer.baseUrl, '/api/buyer/dashboard', {
      method: 'GET',
      jar: buyerJar,
    });
    assert.equal(buyerDuringShipping.body.orders[0].status, 'shipping');
    const deliveredOrder = await request(buyerServer.baseUrl, actionPath, {
      jar: sellerJar,
      body: { action: 'deliver' },
    });
    assert.equal(deliveredOrder.body.order.status, 'delivered');
    assert.deepEqual(
      deliveredOrder.body.order.statusHistory.map((event) => event.status),
      ['pending', 'accepted', 'packing', 'shipping', 'delivered'],
    );
    assert.ok(deliveredOrder.body.order.statusHistory.every((event) => (
      Number.isFinite(Date.parse(event.createdAt))
    )));
    const changedDeliveredOrder = await request(buyerServer.baseUrl, actionPath, {
      jar: sellerJar,
      body: { action: 'pack' },
    });
    assert.equal(changedDeliveredOrder.status, 409);
    const buyerAfterDelivery = await request(buyerServer.baseUrl, '/api/buyer/dashboard', {
      method: 'GET',
      jar: buyerJar,
    });
    assert.equal(buyerAfterDelivery.body.orders[0].status, 'delivered');
    const completedOwnership = buyerAfterDelivery.body.orders[0].items[0].ownership;
    assert.equal(completedOwnership.length, 1);
    assert.equal(completedOwnership[0].status, 'completed');
    assert.equal(completedOwnership[0].digitalId, checkedOut.body.order.items[0].copies[0].digitalId);
    assert.equal(completedOwnership[0].hash, checkedOut.body.order.items[0].copies[0].hash);
    assert.equal(completedOwnership[0].transactionId, checkedOut.body.order.items[0].transactionId);
    assert.equal(completedOwnership[0].buyerName, 'Pembaca Uji');
    assert.equal(completedOwnership[0].isCurrentOwner, true);
    assert.deepEqual(completedOwnership[0].previousOwners, []);
    assert.equal('buyerEmail' in completedOwnership[0], false);

    const catalogAfterDelivery = await request(
      buyerServer.baseUrl,
      '/api/phantom/seller/catalog',
      { method: 'GET', jar: sellerJar },
    );
    const copyToRelist = checkedOut.body.order.items[0].copies[0];
    const relistedCatalog = await request(
      buyerServer.baseUrl,
      '/api/phantom/seller/catalog/submission',
      {
        jar: sellerJar,
        body: {
          catalog: {
            ...catalogAfterDelivery.body,
            books: catalogAfterDelivery.body.books.map((catalogBook) => (
              catalogBook.id === book.id
                ? {
                  ...catalogBook,
                  stock: 1,
                  status: 'available',
                  copies: [copyToRelist],
                  digitalId: copyToRelist.digitalId,
                }
                : catalogBook
            )),
          },
          bookId: book.id,
          documents: coverDocument(),
        },
      },
    );
    assert.equal(relistedCatalog.status, 200);
    assert.equal(
      relistedCatalog.body.books.find((item) => item.id === book.id).approvalStatus,
      'pending',
    );
    const secondBuyerCart = await request(buyerServer.baseUrl, '/api/buyer/cart', {
      jar: secondBuyerJar,
      body: { bookId: book.id, quantity: 1 },
    });
    assert.equal(secondBuyerCart.status, 404);
    const relistedBookApproved = await request(
      buyerServer.baseUrl,
      `/api/admin/book-submissions/${encodeURIComponent(book.id)}/approve`,
      { jar: adminJar, body: {} },
    );
    assert.equal(relistedBookApproved.status, 200);
    const approvedSecondBuyerCart = await request(buyerServer.baseUrl, '/api/buyer/cart', {
      jar: secondBuyerJar,
      body: { bookId: book.id, quantity: 1 },
    });
    assert.equal(approvedSecondBuyerCart.status, 200);
    const resaleCheckout = await request(buyerServer.baseUrl, '/api/buyer/checkout', {
      jar: secondBuyerJar,
      body: {
        recipientName: 'Pembaca Lain',
        recipientPhone: '+628123456789',
        shippingAddress: 'Jalan Buku Nomor 14, Semarang',
        shippingCity: 'Semarang',
        shippingDistrict: 'Tembalang',
        shippingPostalCode: '50275',
        paymentMethod: 'simulasi',
        bookIds: [book.id],
      },
    });
    assert.equal(resaleCheckout.status, 201);
    const resaleActionPath = `/api/phantom/seller/orders/${encodeURIComponent(resaleCheckout.body.order.order_id)}/actions`;
    for (const action of ['accept', 'pack', 'ship', 'deliver']) {
      const transition = await request(buyerServer.baseUrl, resaleActionPath, {
        jar: sellerJar,
        body: { action },
      });
      assert.equal(transition.status, 200, JSON.stringify(transition.body));
    }
    const secondBuyerAfterResale = await request(
      buyerServer.baseUrl,
      '/api/buyer/dashboard',
      { method: 'GET', jar: secondBuyerJar },
    );
    const resaleOwnership = secondBuyerAfterResale.body.orders[0].items[0].ownership[0];
    assert.equal(resaleOwnership.buyerName, 'Pembaca Lain');
    assert.equal(resaleOwnership.isCurrentOwner, true);
    assert.deepEqual(resaleOwnership.previousOwners.map((owner) => owner.label), [
      'Pemilik sebelumnya 1',
    ]);
    assert.equal('buyerEmail' in resaleOwnership.previousOwners[0], false);
    const firstBuyerAfterResale = await request(
      buyerServer.baseUrl,
      '/api/buyer/dashboard',
      { method: 'GET', jar: buyerJar },
    );
    assert.equal(firstBuyerAfterResale.body.orders[0].items[0].ownership[0].isCurrentOwner, false);

    const secondCheckout = await request(buyerServer.baseUrl, '/api/buyer/checkout', {
      jar: buyerJar,
      body: {
        recipientName: 'Pembaca Uji',
        recipientPhone: '+628123456789',
        shippingAddress: 'Jalan Buku Nomor 12, Semarang',
        shippingCity: 'Semarang',
        shippingDistrict: 'Tembalang',
        shippingPostalCode: '50275',
        paymentMethod: 'simulasi',
        bookIds: [unselectedBook.id],
      },
    });
    assert.equal(secondCheckout.status, 201);
    const ordersAfterDisplayShopCheckout = await request(
      buyerServer.baseUrl,
      '/api/phantom/seller/orders',
      { method: 'GET', jar: sellerJar },
    );
    const displayShopOrder = ordersAfterDisplayShopCheckout.body.orders.find(
      (order) => order.orderId === secondCheckout.body.order.order_id,
    );
    assert.ok(displayShopOrder);
    assert.equal(displayShopOrder.items[0].title, unselectedBook.title);
    assert.equal(displayShopOrder.items[0].business, unselectedBook.business);
    const rejectPath = `/api/phantom/seller/orders/${encodeURIComponent(secondCheckout.body.order.order_id)}/actions`;
    const missingRejectionReason = await request(buyerServer.baseUrl, rejectPath, {
      jar: sellerJar,
      body: { action: 'reject', reason: ' ' },
    });
    assert.equal(missingRejectionReason.status, 400);
    const rejectedOrder = await request(buyerServer.baseUrl, rejectPath, {
      jar: sellerJar,
      body: { action: 'reject', reason: 'Stok buku tidak tersedia.' },
    });
    assert.equal(rejectedOrder.status, 200);
    assert.equal(rejectedOrder.body.order.status, 'rejected');
    assert.equal(rejectedOrder.body.order.rejectionReason, 'Stok buku tidak tersedia.');
    const buyerAfterRejection = await request(buyerServer.baseUrl, '/api/buyer/dashboard', {
      method: 'GET',
      jar: buyerJar,
    });
    assert.equal(buyerAfterRejection.body.orders[0].status, 'rejected');
    assert.equal(buyerAfterRejection.body.orders[0].rejectionReason, 'Stok buku tidak tersedia.');

    const buyerCannotReadSellerData = await request(
      buyerServer.baseUrl,
      '/api/phantom/seller/catalog',
      { method: 'GET', jar: buyerJar },
    );
    assert.equal(buyerCannotReadSellerData.status, 401);
    const sellerCannotReadBuyerData = await request(
      buyerServer.baseUrl,
      '/api/buyer/dashboard',
      { method: 'GET', jar: sellerJar },
    );
    assert.equal(sellerCannotReadBuyerData.status, 401);
    const buyerLogout = await request(buyerServer.baseUrl, '/api/buyer/logout', {
      jar: buyerJar,
      body: {},
    });
    assert.equal(buyerLogout.status, 200);
    assert.equal(buyerJar.bookloop_buyer_session, undefined);
    const revokedBuyerSession = await request(buyerServer.baseUrl, '/api/buyer/session', {
      method: 'GET',
      jar: buyerJar,
    });
    assert.equal(revokedBuyerSession.status, 401);
  } finally {
    await buyerServer.close();
  }
});

test('seeds only configured Buyer demo account and its 12-book history', async () => {
  const demoPassword = 'buyer-demo-test-password';
  const demoConfig = {
    ...config,
    buyerDemo: {
      email: 'reader-demo@example.test',
      passwordHash: makeHash(demoPassword),
      displayName: 'Demo Reader',
      bookIds: INITIAL_CATALOG_BOOKS.slice(0, 12).map((book) => book.id),
    },
  };
  const demoServer = await startServer(demoConfig);
  try {
    const jar = {};
    const login = await request(demoServer.baseUrl, '/api/buyer/login', {
      jar,
      body: { email: demoConfig.buyerDemo.email, password: demoPassword },
    });
    assert.equal(login.status, 200);
    const dashboard = await request(demoServer.baseUrl, '/api/buyer/dashboard', {
      method: 'GET',
      jar,
    });
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.body.orders.length, 1);
    assert.equal(dashboard.body.orders[0].isDemo, true);
    assert.equal(dashboard.body.orders[0].items.length, 12);
    assert.equal(containsHashField(dashboard.body.orders), false);
    assert.equal(
      new Set(dashboard.body.orders[0].items.map((item) => item.bookId)).size,
      12,
    );
  } finally {
    await demoServer.close();
  }
});

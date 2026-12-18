import { useCallback, useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import './SellerDashboard.css';
import { BOOK_CATEGORIES } from './data/simpulAksaraStore.js';
import { DEMO_BOOK_HISTORY, findDemoBookHistory } from './data/demoBookHistory.js';
import { ensureBookHashes } from './data/bookIdentity.js';
import { buildMonthlyCategorySales, isCompletedSale } from './data/sellerAnalytics.js';
import { appPath } from './appPaths.js';
import RoleCat from './BookloopMascot.jsx';
import { usePhantomWallet } from './usePhantomWallet.js';
import {
  getSellerBookDocuments,
  getSellerOrders,
  transitionSellerOrder,
} from './services/phantomAuth.js';

const coverThemes = [
  ['#35204E', '#D9A878', '#FFF4E8'], ['#244957', '#E7B65E', '#F8F1D9'],
  ['#65415F', '#E3A28B', '#FFF0E8'], ['#293A5A', '#D3A7C8', '#F7EAF2'],
  ['#42413C', '#CB8C67', '#F7EBDD'], ['#295453', '#E0C66D', '#F8F2D8'],
  ['#55394C', '#D68AA2', '#FFF0F2'], ['#3E4F6A', '#D9AE7A', '#FFF2DF'],
  ['#4F3A32', '#D0A66B', '#F8EEDD'], ['#354C56', '#C98E72', '#F8E9DF'],
  ['#5C4A38', '#D9C077', '#FBF4DF'], ['#374A58', '#BC9D76', '#F3EADD'],
  ['#584142', '#D88E74', '#FCEDE7'], ['#384943', '#C7AD79', '#F5F1E2'],
  ['#4F3C54', '#D5A37E', '#F8ECE2'], ['#293E50', '#D0B06A', '#F7F1DE'],
  ['#403A58', '#D2A16E', '#F8EBDD'], ['#55404C', '#D38E81', '#F9ECE8'],
  ['#394A60', '#D7B178', '#F9F1E3'], ['#4B435E', '#D3A2B5', '#F8EDF3'],
];

function formatCurrency(value) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);
}

function formatCompactCurrency(value) {
  const amount = Number(value) || 0;
  if (amount >= 1_000_000_000) {
    return `Rp ${(amount / 1_000_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} M`;
  }
  if (amount >= 1_000_000) {
    return `Rp ${(amount / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`;
  }
  if (amount >= 1_000) {
    return `Rp ${(amount / 1_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} rb`;
  }
  return `Rp ${amount.toLocaleString('id-ID')}`;
}

function getRevenueAxisMax(maxValue) {
  if (maxValue <= 0) return 100_000;
  const roughStep = maxValue / 4;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const step = [1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= roughStep) * magnitude;
  return Math.ceil(maxValue / step) * step;
}

function createSmoothLinePath(points) {
  if (!points.length) return '';
  return points.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${point.y}`;
    const previous = points[index - 1];
    const beforePrevious = points[index - 2] || previous;
    const next = points[index + 1] || point;
    const controlOneX = previous.x + (point.x - beforePrevious.x) / 6;
    const controlOneY = previous.y + (point.y - beforePrevious.y) / 6;
    const controlTwoX = point.x - (next.x - previous.x) / 6;
    const controlTwoY = point.y - (next.y - previous.y) / 6;
    return `${path} C ${controlOneX} ${controlOneY}, ${controlTwoX} ${controlTwoY}, ${point.x} ${point.y}`;
  }, '');
}

function activateOnKeyDown(event, activate) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    activate();
  }
}

function formatDate(value) {
  if (!value) return 'Koleksi awal';
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function makeUniqueId(prefix) {
  const randomPart = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID().replaceAll('-', '')
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${randomPart}`;
}

function getNextCoverVariant() {
  return (Date.now() % coverThemes.length) + 1;
}

function createCopy(shopId = 'simpul-aksara') {
  const shopCodes = {
    'simpul-aksara': 'SA',
    'ruang-baca': 'RB',
    'lembar-lama': 'LL',
    'pustaka-kecil': 'PK',
  };
  return {
    digitalId: makeUniqueId(`BL-${shopCodes[shopId] || 'BOOK'}`),
    hash: '',
    hashPayload: '',
    hashVersion: 0,
    hashUpdatedAt: null,
    hashHistory: [],
    blockchainStatus: 'Belum terintegrasi',
    transactionSignature: '',
    ownershipHistory: [],
  };
}

function getCopies(book) {
  if (Array.isArray(book.copies)) return book.copies;
  if (book.digitalId) {
    return [{
      digitalId: book.digitalId,
      hash: book.hash || '',
      hashPayload: book.hashPayload || '',
      hashVersion: book.hashVersion || 0,
      hashUpdatedAt: book.hashUpdatedAt || null,
      hashHistory: book.hashHistory || [],
      blockchainStatus: book.blockchainStatus || 'Belum terintegrasi',
      transactionSignature: book.transactionSignature || '',
      ownershipHistory: book.ownershipHistory || [],
    }];
  }
  return [];
}

function findBookForTransactionItem(books, item) {
  return books.find((book) => (
    book.id === item.bookId
    || getCopies(book).some((copy) => copy.digitalId === item.digitalId || copy.digitalId === item.bookId)
  ));
}

function getSellerTransactionItems(transaction, books) {
  return (transaction.items || []).filter((item) => findBookForTransactionItem(books, item));
}

function getSellerTransactionUnits(transaction, books) {
  return getSellerTransactionItems(transaction, books).reduce(
    (sum, item) => sum + (Number(item.quantity) || 0),
    0,
  );
}

function getSellerTransactionRevenue(transaction, books) {
  const sellerItems = getSellerTransactionItems(transaction, books);
  if (!sellerItems.length) return 0;
  const lineValues = sellerItems.map((item) => {
    const lineTotal = item.lineTotal ?? item.subtotal ?? item.total;
    if (lineTotal !== undefined && lineTotal !== null && Number.isFinite(Number(lineTotal))) {
      return Number(lineTotal);
    }
    const unitPrice = item.unitPrice ?? item.price;
    if (unitPrice !== undefined && unitPrice !== null && Number.isFinite(Number(unitPrice))) {
      return Number(unitPrice) * (Number(item.quantity) || 0);
    }
    return null;
  });
  if (lineValues.every((value) => value !== null)) {
    return lineValues.reduce((sum, value) => sum + value, 0);
  }
  if (sellerItems.length === (transaction.items || []).length) {
    return Number(transaction.total) || 0;
  }
  return lineValues.reduce((sum, value) => sum + (value || 0), 0);
}

function resizeCopies(book, count, shopId) {
  const copies = getCopies(book);
  if (count >= copies.length) {
    return [...copies, ...Array.from(
      { length: count - copies.length },
      () => createCopy(shopId),
    )];
  }

  const removable = copies.filter((copy) => (
    !copy.transactionSignature && !(copy.ownershipHistory || []).length
  ));
  const removeCount = copies.length - count;
  if (removable.length < removeCount) return null;

  const removeIds = new Set(removable.slice(-removeCount).map((copy) => copy.digitalId));
  return copies.filter((copy) => !removeIds.has(copy.digitalId));
}

function wrapTitle(title) {
  const lines = [];
  let line = '';

  title.split(' ').forEach((word) => {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > 17 && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  });

  if (line) lines.push(line);
  return lines.slice(0, 4);
}

export function BookCover({ book, className = '' }) {
  const coverVariant = Math.max(1, Math.floor(Number(book.coverVariant) || 1));
  const variant = (coverVariant - 1) % coverThemes.length;
  const hue = (267 + (coverVariant - coverThemes.length - 1) * 137.508) % 360;
  const [background, accent, text] = coverVariant <= coverThemes.length
    ? coverThemes[variant]
    : [`hsl(${hue} 28% 25%)`, `hsl(${(hue + 45) % 360} 56% 65%)`, `hsl(${(hue + 20) % 360} 55% 93%)`];
  const lines = wrapTitle(book.title);
  const offset = (coverVariant % 5) * 9;
  const shopName = (book.business || 'BOOKLOOP').toUpperCase();

  return (
    <figure className={`seller-book-cover ${className}`}>
      {book.coverData ? (
        <img src={book.coverData} alt={`Sampul ${book.title}`} />
      ) : (
        <svg
          viewBox="0 0 160 210"
          role="img"
          aria-label={`Sampul simulasi ${book.title}`}
          xmlns="http://www.w3.org/2000/svg"
        >
          <rect width="160" height="210" fill={background} />
          <path d={`M0 ${48 + offset} Q55 ${15 + offset} 160 ${54 + offset} V103 Q75 71 0 111Z`} fill={accent} opacity=".7" />
          {book.category === 'Seni & Musik' && (
            <g fill="none" stroke={text} strokeWidth="2" opacity=".85">
              <circle cx={110 - offset / 3} cy="57" r="22" />
              <circle cx={110 - offset / 3} cy="57" r="8" />
              <path d={`M25 ${42 + offset} C70 ${16 + offset} 108 ${93 - offset / 3} 143 37`} />
              <path d="M25 79 C60 56 94 99 135 72" />
            </g>
          )}
          {book.category === 'Sejarah' && (
            <g fill="none" stroke={text} strokeWidth="2" opacity=".9">
              <path d={`M26 ${90 - offset / 3} H134 M35 90 V55 L80 30 125 55 V90`} />
              <path d="M49 90 V62 H63 V90 M72 90 V58 H87 V90 M97 90 V62 H111 V90" />
              <path d={`M22 ${35 + offset} Q50 ${20 + offset} 72 ${35 + offset} T126 ${35 + offset}`} />
            </g>
          )}
          {book.category === 'Hukum' && (
            <g fill="none" stroke={text} strokeWidth="2.5" strokeLinecap="round" opacity=".9">
              <path d="M80 27 V91 M50 42 H110 M80 34 55 42 M80 34 105 42" />
              <path d="M43 44 31 68 H58Z M93 44 81 68 H108Z M80 90 H58 M80 90 H102" />
              <path d={`M32 ${72 + offset / 4} Q45 ${83 + offset / 4} 58 ${72 + offset / 4} M82 ${72 + offset / 4} Q95 ${83 + offset / 4} 108 ${72 + offset / 4}`} />
            </g>
          )}
          {book.category === 'Psikologi' && (
            <g fill="none" stroke={text} strokeWidth="2" opacity=".9">
              <path d={`M80 27 C51 27 42 48 48 68 C52 82 66 85 80 85 C94 85 108 82 112 68 C118 48 109 27 80 27Z`} />
              <path d="M56 52 Q68 39 79 53 T105 51 M60 68 Q71 58 81 70 T101 67" />
              <circle cx={80 + offset / 4} cy="44" r="5" fill={accent} stroke="none" />
            </g>
          )}
          {book.category === 'Bisnis' && (
            <g fill="none" stroke={text} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" opacity=".9">
              <path d="M37 87 H123 M45 82 V62 H61 V82 M72 82 V48 H88 V82 M99 82 V37 H115 V82" />
              <path d={`M40 ${38 + offset / 3} Q67 ${28 + offset / 4} 87 39 T123 34`} />
            </g>
          )}
          {book.category === 'Sains & Logika' && (
            <g fill="none" stroke={text} strokeWidth="2" opacity=".9">
              <circle cx="80" cy="58" r="8" fill={accent} />
              <ellipse cx="80" cy="58" rx="36" ry="15" transform="rotate(-35 80 58)" />
              <ellipse cx="80" cy="58" rx="36" ry="15" transform="rotate(35 80 58)" />
              <circle cx="111" cy="37" r="4" fill={text} stroke="none" />
            </g>
          )}
          {book.category === 'Pendidikan' && (
            <g fill="none" stroke={text} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" opacity=".9">
              <path d="M80 79 C63 68 48 67 34 72 V42 C51 36 66 40 80 49 C94 40 109 36 126 42 V72 C112 67 97 68 80 79Z" />
              <path d="M80 49 V79 M44 50 Q57 47 68 54 M116 50 Q103 47 92 54" />
              <path d={`M50 ${31 + offset / 4} H110`} />
            </g>
          )}
          {book.category === 'Pemahaman Diri & Perspektif Tokoh' && (
            <g fill="none" stroke={text} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" opacity=".9">
              <circle cx="80" cy="57" r="29" />
              <path d="M67 49 Q80 39 93 49 M66 68 Q80 77 94 68" />
              <circle cx="70" cy="57" r="2" fill={text} />
              <circle cx="90" cy="57" r="2" fill={text} />
              <path d={`M80 29 V20 M109 57 H119 M51 57 H41`} />
            </g>
          )}
          {book.category !== 'Seni & Musik'
            && book.category !== 'Sejarah'
            && book.category !== 'Hukum'
            && book.category !== 'Psikologi'
            && book.category !== 'Bisnis'
            && book.category !== 'Sains & Logika'
            && book.category !== 'Pendidikan'
            && book.category !== 'Pemahaman Diri & Perspektif Tokoh' && (
              <g fill="none" stroke={text} strokeWidth="2" opacity=".85">
                <circle cx="80" cy="58" r="28" />
                <path d="M54 58 H106 M80 32 V84" />
              </g>
            )}
          <text x="14" y="126" fill={text} fontFamily="Georgia, serif" fontSize="9" letterSpacing="1.5">
              {shopName}
          </text>
          <text x="14" y="151" fill={text} fontFamily="Georgia, serif" fontSize="12" fontWeight="700">
            {lines.map((line, index) => (
              <tspan key={`${line}-${index}`} x="14" dy={index === 0 ? 0 : 14}>
                {line}
              </tspan>
            ))}
          </text>
          <path d="M14 198 H146" stroke={accent} strokeWidth="3" />
          <circle cx="145" cy="17" r="5" fill={accent} />
        </svg>
      )}
    </figure>
  );
}

function availabilityLabel(book) {
  if (book.archived) return 'Diarsipkan';
  if (book.stock < 1 || book.status === 'out_of_stock') return 'Stok habis';
  return book.isPublic ? 'Tersedia di Library' : 'Tidak dipublikasikan';
}

function EmptyState({ title, description }) {
  return (
    <div className="seller-empty-state">
      <DashboardIcon kind="book" />
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  );
}

function FeatureChibi({ kind }) {
  return (
    <span className={`seller-feature-chibi seller-feature-chibi-${kind}`} aria-hidden="true">
      <svg viewBox="0 0 40 40" fill="none">
        {kind === 'activity' && (
          <>
            <rect x="7" y="8" width="26" height="24" rx="5" fill="#FFFFFF" stroke="#7651A8" strokeWidth="2" />
            <rect x="11" y="12" width="8" height="6" rx="2" fill="#CDB5E8" />
            <rect x="22" y="12" width="7" height="6" rx="2" fill="#F1E8FA" stroke="#CDB5E8" />
            <path d="M11 25h5l3-4 4 6 3-4h3" stroke="#7651A8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}
        {kind === 'collection' && (
          <>
            <path d="M8 13h8v19H8zM17 10h8v22h-8zM26 15h6v17h-6z" fill="#CDB5E8" stroke="#321B50" strokeWidth="2" strokeLinejoin="round" />
            <path d="M10 18h4m5-4h4m-4 5h4" stroke="#7651A8" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M8 13c2-2 5-2 8 0m1-3c2-2 5-2 8 0" stroke="#321B50" strokeWidth="1.5" strokeLinecap="round" />
          </>
        )}
        {kind === 'orders' && (
          <>
            <path d="M8 15 20 8l12 7v15H8z" fill="#E8DCF5" stroke="#321B50" strokeWidth="2" strokeLinejoin="round" />
            <path d="m8 15 12 7 12-7M20 22v8" stroke="#7651A8" strokeWidth="2" strokeLinejoin="round" />
            <path d="M16 11.5 28 18.5" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
          </>
        )}
        {kind === 'qr' && (
          <>
            <rect x="7" y="7" width="26" height="26" rx="4" fill="#FFFFFF" stroke="#7651A8" strokeWidth="2" />
            <path d="M11 11h7v7h-7zM22 11h7v7h-7zM11 22h7v7h-7z" fill="#CDB5E8" stroke="#321B50" strokeWidth="1.5" />
            <path d="M23 23h3v3h-3zM28 28h1" stroke="#7651A8" strokeWidth="2" strokeLinecap="round" />
          </>
        )}
        {kind === 'sales' && (
          <>
            <path d="M8 32h24" stroke="#321B50" strokeWidth="2" strokeLinecap="round" />
            <path d="M11 29V21h5v8m3 0V15h5v14m3 0V10h5v19" fill="#CDB5E8" stroke="#7651A8" strokeWidth="2" strokeLinejoin="round" />
            <path d="m11 18 7-5 5 2 7-7" stroke="#321B50" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M26 8h4v4" stroke="#321B50" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}
      </svg>
    </span>
  );
}

function DashboardIcon({ kind = 'book', className = '' }) {
  return (
    <span className={`seller-functional-icon ${className}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none">
        {kind === 'sold' && (
          <>
            <circle cx="12" cy="12" r="8.5" />
            <path d="m8.5 12 2.3 2.3 4.8-5" />
          </>
        )}
        {kind === 'orders' && (
          <>
            <path d="M7 4.5h10l2 2V20H5V4.5z" />
            <path d="M8.5 10h7m-7 3.5h7m-7 3.5h4" />
          </>
        )}
        {kind === 'sales' && (
          <>
            <path d="M4.5 19.5h15" />
            <path d="M7 17v-5h3v5m2 0V8h3v9m2 0V5h3v12" />
          </>
        )}
        {kind === 'category' && (
          <>
            <path d="M4.5 6.5h6l1.5 2h7.5v9a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2z" />
            <path d="M4.5 9h15" />
          </>
        )}
        {kind === 'activity' && (
          <>
            <rect x="4.5" y="4.5" width="6" height="6" rx="1.5" />
            <rect x="13.5" y="4.5" width="6" height="6" rx="1.5" />
            <rect x="4.5" y="13.5" width="6" height="6" rx="1.5" />
            <rect x="13.5" y="13.5" width="6" height="6" rx="1.5" />
          </>
        )}
        {(kind === 'collection' || kind === 'book') && (
          <>
            <path d="M4.5 6.5c2.7-1.3 5.2-1.1 7.5.6v12c-2.3-1.7-4.8-1.9-7.5-.6z" />
            <path d="M19.5 6.5c-2.7-1.3-5.2-1.1-7.5.6v12c2.3-1.7 4.8-1.9 7.5-.6z" />
          </>
        )}
        {kind === 'qr' && (
          <>
            <path d="M4.5 4.5h6v6h-6zm9 0h6v6h-6zm-9 9h6v6h-6z" />
            <path d="M15 14h2v2h-2zm3 3h1.5m-4.5 2.5h4.5" />
          </>
        )}
        {kind === 'profile' && (
          <>
            <circle cx="12" cy="8" r="3.2" />
            <path d="M5.5 19a6.5 6.5 0 0 1 13 0z" />
          </>
        )}
      </svg>
    </span>
  );
}

const BOOK_DOCUMENT_KIND_LABELS = {
  cover_front: 'Cover depan',
  cover_back: 'Cover belakang',
  interior: 'Bagian dalam / halaman',
  condition: 'Kondisi fisik keseluruhan',
  damage: 'Detail kerusakan',
  video: 'Video kondisi',
};
const BOOK_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const BOOK_VIDEO_MIME_TYPES = new Set(['video/mp4', 'video/webm']);
const BOOK_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const BOOK_VIDEO_MAX_BYTES = 10 * 1024 * 1024;
const BOOK_DOCUMENTS_MAX_BYTES = 30 * 1024 * 1024;
const BOOK_IMAGES_MAX_COUNT = 10;

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`File ${file.name} tidak dapat dibaca.`));
    reader.readAsDataURL(file);
  });
}

function BookForm({
  book,
  profile,
  shopId,
  usedHistoryHashes,
  historyUsageError,
  onSave,
  onCancel,
}) {
  const [form, setForm] = useState(() => ({
    title: book?.title || '',
    author: book?.author || '',
    category: book?.category || BOOK_CATEGORIES[0],
    year: book?.year || '',
    publisher: book?.publisher || '',
    price: book?.price || '',
    condition: book?.condition || 'Baik',
    description: book?.description || '',
    stock: book?.stock || 1,
    isPublic: book?.isPublic ?? true,
    coverData: book?.coverData || '',
    historyHash: book?.demoHistoryHash || '',
  }));
  const [stage, setStage] = useState('details');
  const [preparedCopies, setPreparedCopies] = useState(null);
  const [formError, setFormError] = useState('');
  const [documents, setDocuments] = useState([]);
  const [removedDocumentIds, setRemovedDocumentIds] = useState([]);
  const [documentKind, setDocumentKind] = useState('cover_front');
  const [documentsLoading, setDocumentsLoading] = useState(Boolean(book?.id));
  const [documentSaving, setDocumentSaving] = useState(false);
  const [documentError, setDocumentError] = useState('');
  const [submissionBookId] = useState(() => book?.id || makeUniqueId(`${shopId}-book`));
  const stock = Number(form.stock);
  const normalizedHistoryHash = form.historyHash.trim().toLowerCase();
  const historyRecord = findDemoBookHistory(normalizedHistoryHash);
  const isPreservingHistory = Boolean(
    normalizedHistoryHash && normalizedHistoryHash === book?.demoHistoryHash,
  );
  const usedHashSet = new Set(usedHistoryHashes || []);
  const hashUsedByAnotherBook = usedHashSet.has(normalizedHistoryHash)
    && normalizedHistoryHash !== book?.demoHistoryHash;
  const hashError = !normalizedHistoryHash || isPreservingHistory
    ? ''
    : historyUsageError
      ? 'Daftar penggunaan hash riwayat tidak dapat dibaca.'
      : hashUsedByAnotherBook
        ? 'Hash sudah digunakan'
        : !historyRecord
          ? 'Hash tidak ditemukan'
          : '';
  const availableHistory = DEMO_BOOK_HISTORY.filter((record) => (
    !usedHashSet.has(record.hash) || record.hash === book?.demoHistoryHash
  ));

  useEffect(() => {
    if (!book?.id) return undefined;
    let active = true;
    getSellerBookDocuments(book.id).then((result) => {
      if (!Array.isArray(result.documents)) {
        throw new Error('Backend mengembalikan dokumentasi buku yang tidak valid.');
      }
      if (active) {
        setDocuments(result.documents.map((document) => ({
          ...document,
          previewUrl: document.dataUrl,
          file: null,
        })));
        setDocumentError('');
      }
    }).catch((error) => {
      if (active) setDocumentError(error.message || 'Dokumentasi buku tidak dapat dimuat.');
    }).finally(() => {
      if (active) setDocumentsLoading(false);
    });
    return () => { active = false; };
  }, [book?.id]);

  async function addDocuments(event) {
    const selectedFiles = Array.from(event.target.files || []);
    event.target.value = '';
    if (!selectedFiles.length) return;
    const isVideo = documentKind === 'video';
    const existingVideos = documents.filter((document) => document.kind === 'video').length;
    const existingImages = documents.filter((document) => document.kind !== 'video').length;
    const imageCount = isVideo ? 0 : selectedFiles.length;
    if ((isVideo && (existingVideos + selectedFiles.length > 1))
      || (!isVideo && existingImages + imageCount > BOOK_IMAGES_MAX_COUNT)) {
      setDocumentError('Dokumentasi maksimal 10 foto dan 1 video.');
      return;
    }

    const currentBytes = documents.reduce((total, document) => (
      total + Number(document.sizeBytes || document.file?.size || 0)
    ), 0);
    const addedBytes = selectedFiles.reduce((total, file) => total + file.size, 0);
    if (currentBytes + addedBytes > BOOK_DOCUMENTS_MAX_BYTES) {
      setDocumentError('Total ukuran dokumentasi maksimal 30 MB.');
      return;
    }

    try {
      const newDocuments = [];
      for (const file of selectedFiles) {
        const allowedTypes = isVideo ? BOOK_VIDEO_MIME_TYPES : BOOK_IMAGE_MIME_TYPES;
        const maxBytes = isVideo ? BOOK_VIDEO_MAX_BYTES : BOOK_IMAGE_MAX_BYTES;
        if (!allowedTypes.has(file.type)) {
          throw new Error(isVideo
            ? 'Format video harus MP4 atau WebM.'
            : 'Format foto harus JPEG, PNG, atau WebP.');
        }
        if (!file.size || file.size > maxBytes) {
          throw new Error(`Ukuran ${file.name} melebihi batas ${isVideo ? '10 MB' : '5 MB'}.`);
        }
        const previewUrl = await readFileAsDataUrl(file);
        newDocuments.push({
          localId: makeUniqueId('book-document'),
          kind: documentKind,
          fileName: file.name,
          contentType: file.type,
          sizeBytes: file.size,
          previewUrl,
          file,
        });
      }
      setDocuments((current) => [...current, ...newDocuments]);
      setDocumentError('');
    } catch (error) {
      setDocumentError(error.message || 'File dokumentasi tidak dapat diproses.');
    }
  }

  function removeDocument(document) {
    setDocuments((current) => current.filter((entry) => entry !== document));
    if (document.id) setRemovedDocumentIds((current) => [...current, document.id]);
    setDocumentError('');
  }

  function updateField(event) {
    const { name, value, type, checked } = event.target;
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
    setFormError('');
  }

  function validateBookDetails() {
    const copies = resizeCopies(book || {}, stock, shopId);

    if (!Number.isInteger(stock) || stock < 1) {
      setFormError('Stok harus berupa bilangan bulat minimal 1.');
      return null;
    }
    if (!Number.isInteger(Number(form.year)) || Number(form.year) < 1) {
      setFormError('Tahun terbit harus berupa tahun yang valid.');
      return null;
    }
    if (!Number.isFinite(Number(form.price)) || Number(form.price) <= 0) {
      setFormError('Harga harus lebih besar dari 0.');
      return null;
    }
    if (!copies) {
      setFormError('Stok tidak dapat dikurangi karena salinan memiliki riwayat digital.');
      return null;
    }
    setFormError('');
    return copies;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (stage === 'details') {
      const copies = validateBookDetails();
      if (!copies) return;
      setPreparedCopies(copies);
      setStage('identity');
      return;
    }

    if (normalizedHistoryHash && hashError) {
      setFormError(hashError);
      return;
    }

    const copies = preparedCopies || validateBookDetails();
    if (!copies) return;
    if (documentsLoading) {
      setFormError('Tunggu hingga dokumentasi buku selesai dimuat.');
      return;
    }
    if (documentError) {
      setFormError(documentError);
      return;
    }
    if (!documents.some((document) => document.kind === 'cover_front')) {
      setFormError('Foto cover depan wajib diunggah sebagai dokumentasi utama.');
      return;
    }
    setDocumentSaving(true);

    const coverVariant = book?.coverVariant || getNextCoverVariant();
    const documentsPayload = {
      files: documents.filter((document) => document.file).map((document) => ({
        kind: document.kind,
        fileName: document.fileName,
        contentType: document.contentType,
        dataBase64: document.previewUrl.split(',')[1] || '',
      })),
      removeIds: removedDocumentIds,
    };
    try {
      const saveResult = await onSave({
        ...(book || {}),
        id: submissionBookId,
        digitalId: copies[0]?.digitalId || '',
        copies,
        demoHistoryHash: normalizedHistoryHash,
        demoOwnershipHistory: historyRecord
          ? historyRecord.history.map((entry) => ({ ...entry }))
          : (isPreservingHistory ? (book?.demoOwnershipHistory || []) : []),
        title: form.title.trim(),
        author: form.author.trim(),
        category: form.category,
        year: Number(form.year),
        publisher: form.publisher.trim(),
        price: Number(form.price),
        condition: form.condition,
        description: form.description.trim(),
        stock,
        status: stock > 0 ? 'available' : 'out_of_stock',
        archived: book?.archived || false,
        isPublic: form.isPublic,
        business: profile.name,
        businessLocation: profile.location,
        coverData: form.coverData,
        coverVariant,
        ownershipHistory: book?.ownershipHistory || [],
        blockchainStatus: book?.blockchainStatus || 'Belum terintegrasi',
        transactionSignature: book?.transactionSignature || '',
        isSimulation: book?.isSimulation || false,
        createdAt: book?.createdAt || new Date().toISOString(),
        updatedAt: book ? new Date().toISOString() : null,
      }, documentsPayload);
      if (!saveResult) {
        setFormError('Pengajuan buku dan dokumentasi gagal disimpan. Periksa notifikasi penyimpanan.');
      }
    } catch (error) {
      setFormError(error.message || 'Pengajuan buku dan dokumentasi gagal disimpan.');
    } finally {
      setDocumentSaving(false);
    }
  }

  return (
    <section className="seller-panel">
      <div className="seller-panel-heading">
        <div>
          <span className="seller-eyebrow">INVENTARIS SIMPUL AKSARA</span>
          <h2>
            {stage === 'identity'
              ? 'Identitas Digital & Riwayat Buku'
              : book ? 'Edit Buku' : 'Tambah Buku'}
          </h2>
          <p>Lengkapi informasi buku agar siap dikelola dan dipublikasikan.</p>
        </div>
        <button type="button" className="seller-secondary-button" onClick={onCancel}>
          Batal
        </button>
      </div>

      <form className="seller-book-form" onSubmit={handleSubmit}>
        <div className="seller-form-step-indicator seller-form-wide">
          Tahap {stage === 'details' ? '1' : '2'} dari 2
        </div>
        {stage === 'details' ? (
          <>
            <div className="seller-cover-upload">
              <BookCover book={{ ...form, title: form.title || 'Sampul buku', coverVariant: book?.coverVariant || 1 }} />
              <div>
                <strong>Dokumentasi kondisi fisik buku *</strong>
                <small>Wajib unggah foto cover depan. Foto lain dapat ditambahkan dari sudut berbeda; video bersifat opsional.</small>
              </div>
            </div>
            <div className="seller-book-documents seller-form-wide">
              <div className="seller-book-documents-upload">
                <label>
                  Jenis dokumentasi
                  <select value={documentKind} onChange={(event) => setDocumentKind(event.target.value)}>
                    {Object.entries(BOOK_DOCUMENT_KIND_LABELS).map(([kind, label]) => (
                      <option key={kind} value={kind}>{label}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Pilih {documentKind === 'video' ? 'video' : 'foto'}
                  <input
                    type="file"
                    accept={documentKind === 'video' ? 'video/mp4,video/webm' : 'image/jpeg,image/png,image/webp'}
                    multiple={documentKind !== 'video'}
                    onChange={addDocuments}
                    disabled={documentsLoading || documentSaving}
                  />
                </label>
              </div>
              <p className="seller-documents-hint">JPEG, PNG, WebP maks. 5 MB/foto; MP4 atau WebM maks. 10 MB/video; total maks. 30 MB.</p>
              {documentsLoading && <p className="seller-documents-hint">Memuat dokumentasi tersimpan…</p>}
              {documents.length > 0 && (
                <div className="seller-book-document-grid">
                  {documents.map((document) => (
                    <article className="seller-book-document" key={document.id || document.localId}>
                      {document.kind === 'video' ? (
                        <video src={document.previewUrl} controls preload="metadata" />
                      ) : (
                        <img src={document.previewUrl} alt={BOOK_DOCUMENT_KIND_LABELS[document.kind]} />
                      )}
                      <strong>{BOOK_DOCUMENT_KIND_LABELS[document.kind]}</strong>
                      <small>{document.fileName}</small>
                      <button type="button" className="seller-text-button" onClick={() => removeDocument(document)}>
                        Hapus
                      </button>
                    </article>
                  ))}
                </div>
              )}
              {documentError && <p className="seller-form-error" role="alert">{documentError}</p>}
            </div>

            <label>
              Judul buku *
              <input name="title" value={form.title} onChange={updateField} required maxLength={120} />
            </label>
            <label>
              Penulis *
              <input name="author" value={form.author} onChange={updateField} required maxLength={100} />
            </label>
            <label>
              Kategori *
              <select name="category" value={form.category} onChange={updateField} required>
                {BOOK_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
              </select>
            </label>
            <label>
              Tahun terbit *
              <input name="year" type="number" min="1" max={new Date().getFullYear()} step="1" value={form.year} onChange={updateField} required />
            </label>
            <label>
              Penerbit *
              <input name="publisher" value={form.publisher} onChange={updateField} required maxLength={100} />
            </label>
            <label>
              Harga (Rp) *
              <input name="price" type="number" min="1" step="1" value={form.price} onChange={updateField} required />
            </label>
            <label>
              Kondisi buku *
              <select name="condition" value={form.condition} onChange={updateField} required>
                <option>Baik</option>
                <option>Sangat baik</option>
                <option>Cukup</option>
              </select>
            </label>
            <label>
              Stok *
              <input name="stock" type="number" min="1" step="1" value={form.stock} onChange={updateField} required />
            </label>
            <label className="seller-form-wide">
              Deskripsi *
              <textarea name="description" rows="4" value={form.description} onChange={updateField} required maxLength={700} />
            </label>
            <label className="seller-publish-toggle">
              <input name="isPublic" type="checkbox" checked={form.isPublic} onChange={updateField} />
              Publikasikan di Public Library jika stok tersedia
            </label>
          </>
        ) : (
          <div className="seller-digital-identity seller-form-wide">
            <p>Periksa data buku dan pilih hash simulasi untuk memuat riwayat pemilik sebelumnya.</p>
            <dl className="seller-digital-review">
              <div><dt>Judul</dt><dd>{form.title}</dd></div>
              <div><dt>Penulis</dt><dd>{form.author}</dd></div>
              <div><dt>Penerbit</dt><dd>{form.publisher}</dd></div>
              <div><dt>Tahun</dt><dd>{form.year}</dd></div>
              <div><dt>Kategori</dt><dd>{form.category}</dd></div>
              <div><dt>Kondisi</dt><dd>{form.condition}</dd></div>
              <div><dt>Stok</dt><dd>{form.stock}</dd></div>
            </dl>
            {book?.demoHistoryHash ? (
              <label>
                Hash riwayat (Data Simulasi)
                <input value={book.demoHistoryHash} readOnly aria-label="Hash riwayat buku" />
              </label>
            ) : (
              <>
                <label>
                  Hash riwayat simulasi (opsional)
                  <select
                    value={historyRecord && !hashUsedByAnotherBook ? normalizedHistoryHash : ''}
                    disabled={Boolean(historyUsageError)}
                    onChange={(event) => {
                      setForm((current) => ({ ...current, historyHash: event.target.value }));
                      setFormError('');
                    }}
                  >
                    <option value="">Tanpa riwayat kepemilikan</option>
                    {availableHistory.map((record) => (
                      <option key={record.hash} value={record.hash}>
                        {record.hash.slice(0, 12)}…{record.hash.slice(-8)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Atau masukkan hash secara manual
                  <input
                    name="historyHash"
                    value={form.historyHash}
                    disabled={Boolean(historyUsageError)}
                    onChange={updateField}
                    maxLength={64}
                    spellCheck="false"
                    placeholder="Masukkan hash lengkap 64 karakter"
                  />
                </label>
              </>
            )}
            {normalizedHistoryHash && (
              <p className={hashError ? 'seller-form-error' : 'seller-hash-match'} role={hashError ? 'alert' : 'status'}>
                {hashError || 'Hash ditemukan. Riwayat pemilik tersedia.'}
              </p>
            )}
            <p className="seller-muted-note">
              Riwayat simulasi opsional dan bukan bukti transaksi atau verifikasi blockchain. Buku tetap mendapat hash SHA-256 per salinan saat disimpan.
            </p>
            {historyRecord && !hashUsedByAnotherBook && (
              <section className="seller-history seller-form-history">
                <div className="seller-history-heading">
                  <div>
                    <span className="seller-eyebrow">RIWAYAT PEMILIK SEBELUMNYA</span>
                    <h3>Data Simulasi</h3>
                  </div>
                  <span className="seller-simulation-badge">Data Simulasi</span>
                </div>
                <div className="seller-history-timeline">
                  {historyRecord.history.map((entry, index) => (
                    <article key={`${entry.owner}-${entry.startYear}`}>
                      <span>{index + 1}</span>
                      <div>
                        <strong>Pemilik sebelumnya {index + 1} · {entry.period}</strong>
                        <p>Pemilik: {entry.owner}</p>
                        <p>Kondisi: {entry.condition}</p>
                        <p>Harga: {entry.price === null ? 'Tidak tersedia' : formatCurrency(entry.price)}</p>
                        <small>{entry.note}</small>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {formError && <p className="seller-form-error seller-form-wide" role="alert">{formError}</p>}
        <div className="seller-form-actions seller-form-wide">
          {stage === 'details' ? (
            <button type="button" className="seller-secondary-button" onClick={onCancel}>Batal</button>
          ) : (
            <button
              type="button"
              className="seller-secondary-button"
              onClick={() => { setStage('details'); setFormError(''); }}
            >
              Kembali
            </button>
          )}
          <button type="submit" className="seller-primary-button" disabled={documentSaving || documentsLoading}>
            {documentSaving ? 'Mengirim…' : stage === 'details' ? 'Selanjutnya' : 'Kirim Pengajuan'}
          </button>
        </div>
      </form>
    </section>
  );
}

function buildDemoBookHistory(book, currentOwner = book.business || 'Simpul Aksara') {
  if (!book.isSimulation) return [];
  const seed = Math.abs((Number(book.coverVariant) || 1) - 1);
  const previousOwners = [
    'Ayu Prameswari',
    'Raka Mahendra',
    'Siska Nurani',
    'Dimas Wiratama',
    'Nadia Permata',
    'Fajar Adinata',
    'Intan Puspita',
    'Bima Prakoso',
  ];
  const transferCount = 2 + (seed % 3);
  const ownerCount = transferCount + 1;
  const currentYear = new Date().getFullYear();
  const firstYear = 2013 + (seed % 5);
  const step = Math.max(1, Math.floor((currentYear - firstYear) / ownerCount));
  const startingPrice = Math.max(25000, Number(book.price) - (12000 + seed * 900));
  const conditions = ['Sangat baik', 'Baik', 'Cukup', 'Baik', 'Sangat baik'];

  return Array.from({ length: ownerCount }, (_, index) => {
    const startYear = firstYear + index * step;
    const endYear = index === ownerCount - 1
      ? currentYear
      : Math.min(currentYear, firstYear + (index + 1) * step);
    const owner = index === ownerCount - 1
      ? currentOwner
      : previousOwners[(seed + index * 3) % previousOwners.length];
    const price = Math.max(15000, startingPrice + (index * 3500) - (seed % 4) * 700);
    return {
      stage: index === 0 ? 'Pemilik pertama' : index === ownerCount - 1 ? 'Pemilik saat ini' : 'Perpindahan pemilik',
      startYear,
      endYear,
      period: startYear === endYear ? `${startYear}` : `${startYear}–${endYear}`,
      duration: Math.max(1, endYear - startYear),
      owner,
      condition: index === ownerCount - 1 ? (book.condition || 'Baik') : conditions[(seed + index) % conditions.length],
      price: index === ownerCount - 1 ? Number(book.price) || price : price,
      note: index === ownerCount - 1
        ? 'Kondisi terkini pada koleksi UMKM.'
        : 'Catatan demonstrasi, bukan bukti transaksi atau verifikasi blockchain.',
    };
  });
}

function getAssignedDemoHistory(book) {
  if (!Array.isArray(book.demoOwnershipHistory)) return [];
  return book.demoOwnershipHistory.map((entry, index) => ({
    ...entry,
    stage: `Pemilik sebelumnya ${index + 1}`,
  }));
}

function BookDetails({ book, onClose, onEdit, onArchive, onDelete, notify, transactions = [] }) {
  const copies = getCopies(book);
  const currentCopyHistory = copies.find((copy) => copy.ownershipHistory?.length)?.ownershipHistory || [];
  const assignedDemoHistory = getAssignedDemoHistory(book);
  const history = currentCopyHistory.length
    ? currentCopyHistory
    : assignedDemoHistory.length
      ? assignedDemoHistory
      : buildDemoBookHistory(book);
  const isSimulatedHistory = !currentCopyHistory.length
    && Boolean(assignedDemoHistory.length || book.isSimulation);

  function handleDelete() {
    const hasSaleHistory = transactions.some((transaction) => (
      (transaction.items || []).some((item) => item.bookId === book.id)
    ));
    if (hasSaleHistory || copies.some((copy) => copy.transactionSignature || (copy.ownershipHistory || []).length)) {
      notify('Buku memiliki riwayat digital. Arsipkan buku agar riwayat tetap tersimpan.', 'error');
      return;
    }
    if (window.confirm(`Hapus "${book.title}" dari inventaris?`)) onDelete(book);
  }

  return (
    <div className="seller-modal-backdrop" onMouseDown={onClose}>
      <section
        className="seller-book-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="book-detail-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className="seller-modal-close" type="button" onClick={onClose} aria-label="Tutup detail">×</button>
        <div className="seller-detail-layout">
          <BookCover book={book} className="seller-detail-cover" />
          <div className="seller-detail-content">
            <span className="seller-eyebrow">{book.isSimulation || book.demoHistoryHash ? 'DATA SIMULASI' : book.category}</span>
            <h2 id="book-detail-title">{book.title}</h2>
            <p className="seller-detail-author">{book.author} · {book.year}</p>
            <p>{book.description}</p>
            <dl className="seller-detail-list">
              <div><dt>Kategori</dt><dd>{book.category}</dd></div>
              <div><dt>Penerbit</dt><dd>{book.publisher}</dd></div>
              <div><dt>Harga</dt><dd>{formatCurrency(book.price)}</dd></div>
              <div><dt>Kondisi</dt><dd>{book.condition}</dd></div>
              <div><dt>Stok</dt><dd>{book.stock} eksemplar</dd></div>
              <div><dt>Asal UMKM</dt><dd>{book.business || 'Simpul Aksara'}</dd></div>
              {book.demoHistoryHash && (
                <div>
                  <dt>Hash riwayat (Data Simulasi)</dt>
                  <dd className="seller-hash-value">{book.demoHistoryHash}</dd>
                </div>
              )}
              <div><dt>Status</dt><dd>{availabilityLabel(book)}</dd></div>
            </dl>
            <div className="seller-copy-list">
              <strong>Identitas digital eksemplar</strong>
              {copies.length > 0 ? copies.map((copy) => (
                <span key={copy.digitalId}>
                  <b>ID: {copy.digitalId}</b>
                  <small>Kode hash SHA-256: {copy.hash || 'Sedang disiapkan'}</small>
                  <small>Versi hash: {copy.hashVersion || 0} · Status on-chain: Belum diverifikasi</small>
                  {copy.hashHistory?.length > 0 && (
                    <small>Versi sebelumnya: {copy.hashHistory.map((version) => `v${version.version} ${version.hash}`).join(' · ')}</small>
                  )}
                </span>
              )) : <span>Belum ada salinan.</span>}
            </div>
            <section className="seller-history">
              <div className="seller-history-heading">
                <div><span className="seller-eyebrow">RIWAYAT PERJALANAN BUKU</span><h3>{history.length ? (isSimulatedHistory ? 'Riwayat contoh/demo' : 'Riwayat pemilik') : 'Riwayat sebelumnya belum tersedia'}</h3></div>
                {isSimulatedHistory && <small>Data simulasi, bukan catatan blockchain atau transaksi terverifikasi</small>}
              </div>
              {history.length ? (
                <>
                  <div className="seller-history-timeline">
                    {history.map((item, index) => (
                      <article key={`${item.stage}-${index}`}>
                        <span>{index + 1}</span>
                        <div>
                          <strong>{item.stage} · {item.period}</strong>
                          <p>Pemilik: {item.owner}</p>
                          <p>Periode: {item.startYear ? `${item.startYear}–${item.endYear}` : item.period || 'Tidak tersedia'} · Durasi: {item.duration ? `${item.duration} tahun` : 'Tidak tersedia'}</p>
                          <p>Kondisi: {item.condition}</p>
                          <p>Harga: {formatCurrency(item.price)}</p>
                          <small>{item.note}</small>
                        </div>
                      </article>
                    ))}
                  </div>
                  <div className="seller-history-summary">
                    <span><strong>{Math.max(0, history.length - 1)}</strong>Pemilik sebelumnya</span>
                    <span><strong>{history[history.length - 1].condition}</strong>Kondisi saat ini</span>
                    <span><strong>{formatCurrency(history[history.length - 1].price)}</strong>Harga saat ini</span>
                  </div>
                </>
              ) : (
                <p className="seller-muted-note">Buku baru belum memiliki riwayat penggunaan, kondisi historis, atau perubahan harga.</p>
              )}
            </section>
            <div className="seller-detail-actions">
              <button type="button" className="seller-secondary-button" onClick={() => onEdit(book)}>Edit</button>
              <button type="button" className="seller-secondary-button" onClick={() => onArchive(book)}>
                {book.archived ? 'Pulihkan arsip' : 'Arsipkan'}
              </button>
              <button type="button" className="seller-danger-button" onClick={handleDelete}>Hapus</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export function PublicBookPage({ books, profile, transactions, digitalId }) {
  const book = books.find((item) => getCopies(item).some((copy) => copy.digitalId === digitalId));
  const copy = book ? getCopies(book).find((item) => item.digitalId === digitalId) : null;

  if (!book || !copy) {
    return (
      <main className="seller-public-page">
        <a className="seller-secondary-button" href={appPath('/library', import.meta.env.BASE_URL)}>Kembali ke Library</a>
        <section className="seller-panel seller-public-record">
          <DashboardIcon kind="book" />
          <h1>Detail buku tidak ditemukan</h1>
          <p>Identitas digital ini tidak cocok dengan data buku yang tersedia di penyimpanan BookLoop saat ini.</p>
        </section>
      </main>
    );
  }

  const assignedDemoHistory = getAssignedDemoHistory(book);
  const demoHistory = assignedDemoHistory.length
    ? assignedDemoHistory
    : buildDemoBookHistory(book, profile.name);
  const history = copy.ownershipHistory?.length ? copy.ownershipHistory : demoHistory;
  const isSimulatedHistory = !copy.ownershipHistory?.length
    && Boolean(assignedDemoHistory.length || book.isSimulation);
  const bookTransactions = transactions.filter((transaction) => (
    (transaction.items || []).some((item) => findBookForTransactionItem(books, item)?.id === book.id)
  ));

  return (
    <main className="seller-public-page">
      <header className="seller-public-header">
        <a href={appPath('/library', import.meta.env.BASE_URL)} className="seller-secondary-button">← BookLoop Library</a>
        <span className="dashboard-logo">Book<span>Loop.</span></span>
      </header>
      <section className="seller-public-record">
        <div className="seller-public-intro">
          <BookCover book={book} className="seller-public-cover" />
          <div>
            <span className="seller-eyebrow">DETAIL IDENTITAS BUKU</span>
            <h1>{book.title}</h1>
            <p>{book.author} · {book.year}</p>
            <p>{book.description}</p>
            {(book.isSimulation || book.demoHistoryHash) && <span className="seller-simulation-badge">DATA SIMULASI</span>}
          </div>
        </div>
        <dl className="seller-detail-list seller-public-detail-list">
          <div><dt>Penulis</dt><dd>{book.author}</dd></div>
          <div><dt>Penerbit</dt><dd>{book.publisher}</dd></div>
          <div><dt>Tahun terbit</dt><dd>{book.year}</dd></div>
          <div><dt>Kategori</dt><dd>{book.category}</dd></div>
          <div><dt>Kondisi</dt><dd>{book.condition}</dd></div>
          <div><dt>Harga saat ini</dt><dd>{formatCurrency(book.price)}</dd></div>
          <div><dt>UMKM</dt><dd>{book.business || profile.name}</dd></div>
          {book.demoHistoryHash && (
            <div>
              <dt>Hash riwayat (Data Simulasi)</dt>
              <dd className="seller-hash-value">{book.demoHistoryHash}</dd>
            </div>
          )}
          <div><dt>Identitas digital</dt><dd>{copy.digitalId}</dd></div>
          <div><dt>Kode hash SHA-256</dt><dd className="seller-hash-value">{copy.hash || 'Hash belum tersedia'}</dd></div>
          <div><dt>Versi hash</dt><dd>{copy.hashVersion || 0}</dd></div>
          {copy.hashHistory?.map((version) => (
            <div key={`${version.version}-${version.hash}`}><dt>Hash versi {version.version}</dt><dd className="seller-hash-value">{version.hash}</dd></div>
          ))}
          <div><dt>Status on-chain</dt><dd>Belum diverifikasi</dd></div>
        </dl>

        <section className="seller-history">
          <div className="seller-history-heading">
            <div><span className="seller-eyebrow">RIWAYAT PEMILIK & KONDISI</span><h2>{history.length ? 'Perjalanan buku' : 'Belum ada riwayat kepemilikan'}</h2></div>
            {history.length > 0 && (
              <span className={copy.ownershipHistory?.length ? '' : 'seller-simulation-badge'}>
                {isSimulatedHistory ? 'Data Simulasi' : 'Riwayat tercatat lokal'}
              </span>
            )}
          </div>
          {history.length ? (
            <div className="seller-history-timeline">
              {history.map((item, index) => (
                <article key={`${item.owner || 'owner'}-${index}`}>
                  <span>{index + 1}</span>
                  <div>
                    <strong>{item.stage || 'Riwayat pemilik'} · {item.period || `${item.startYear || '–'}–${item.endYear || '–'}`}</strong>
                    <p>Pemilik: {item.owner || 'Tidak tersedia'}</p>
                    <p>Periode: {item.startYear ? `${item.startYear}–${item.endYear}` : item.period || 'Tidak tersedia'}{item.duration ? ` · ${item.duration} tahun` : ''}</p>
                    <p>Kondisi: {item.condition || 'Tidak tercatat'} · Harga: {formatCurrency(item.price)}</p>
                  </div>
                </article>
              ))}
            </div>
          ) : <p className="seller-muted-note">Riwayat pemilik hanya ditampilkan jika tersedia; hash tidak membuktikan kepemilikan.</p>}
        </section>

        <section className="seller-history seller-public-transactions">
          <div className="seller-history-heading">
            <div><span className="seller-eyebrow">RIWAYAT TRANSAKSI</span><h2>Catatan yang tersedia</h2></div>
          </div>
          {bookTransactions.length ? (
            <ul>{bookTransactions.map((transaction) => (
              <li key={transaction.id}>{transaction.id} · {formatDate(transaction.createdAt)} · {transaction.paymentStatus || 'Status tidak tersedia'}</li>
            ))}</ul>
          ) : <p className="seller-muted-note">Belum ada transaksi yang tercatat untuk buku ini.</p>}
          <p className="seller-muted-note">Data disimpan lokal pada aplikasi demo. Tidak ada transaksi blockchain yang diklaim.</p>
        </section>
      </section>
    </main>
  );
}

function CollectionPanel({ books, onOpenBook, onAddBook }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [year, setYear] = useState('');
  const [availability, setAvailability] = useState('');
  const years = [...new Set(books.map((book) => String(book.year)))].sort((a, b) => Number(b) - Number(a));

  const filteredBooks = [...books]
    .sort((a, b) => Number(a.year) - Number(b.year) || a.title.localeCompare(b.title))
    .filter((book) => {
    const matchesQuery = (book.title || '').toLowerCase().includes(query.trim().toLowerCase());
    const matchesCategory = !category || book.category === category;
    const matchesYear = !year || String(book.year) === year;
    const matchesAvailability = !availability
      || (availability === 'archived' && book.archived)
      || (availability === 'available' && !book.archived && book.stock > 0 && book.isPublic)
      || (availability === 'unavailable' && !book.archived && (book.stock < 1 || !book.isPublic));
    return matchesQuery && matchesCategory && matchesYear && matchesAvailability;
    });

  return (
    <section className="seller-panel">
      <div className="seller-panel-heading">
        <div>
          <span className="seller-eyebrow">INVENTARIS TOKO</span>
          <h2>Koleksi Buku Saya</h2>
          <p>{books.filter((book) => !book.archived).length} buku disetujui · {books.filter((book) => book.archived).length} diarsipkan</p>
        </div>
        <button type="button" className="seller-primary-button seller-add-book-action" onClick={onAddBook}>
          <DashboardIcon kind="book" />Tambah Buku
        </button>
      </div>

      <div className="seller-filter-row">
        <input aria-label="Cari judul buku" placeholder="Cari judul buku..." value={query} onChange={(event) => setQuery(event.target.value)} />
        <select aria-label="Filter kategori" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">Semua kategori</option>
          {BOOK_CATEGORIES.map((item) => <option key={item}>{item}</option>)}
        </select>
        <select aria-label="Filter tahun" value={year} onChange={(event) => setYear(event.target.value)}>
          <option value="">Semua tahun</option>
          {years.map((item) => <option key={item}>{item}</option>)}
        </select>
        <select aria-label="Filter ketersediaan" value={availability} onChange={(event) => setAvailability(event.target.value)}>
          <option value="">Semua status</option>
          <option value="available">Tersedia</option>
          <option value="unavailable">Tidak tersedia</option>
          <option value="archived">Diarsipkan</option>
        </select>
      </div>

      {filteredBooks.length ? (
        <div className="seller-book-grid">
          {filteredBooks.map((book) => (
            <button type="button" className="seller-book-card" key={book.id} onClick={() => onOpenBook(book)}>
              <BookCover book={book} />
              <span className={`seller-status ${book.archived ? 'is-archived' : ''}`}>{availabilityLabel(book)}</span>
              <strong>{book.title}</strong>
              <small>{book.author} · {book.year}</small>
              <small>{formatCurrency(book.price)} · Stok {book.stock}</small>
            </button>
          ))}
        </div>
      ) : (
        <EmptyState title="Buku tidak ditemukan" description="Coba ubah kata kunci atau filter koleksi." />
      )}
    </section>
  );
}

function SubmissionsPanel({ books, onOpenBook, onEditBook }) {
  const approvalLabels = {
    pending: 'Menunggu Persetujuan',
    approved: 'Disetujui',
    rejected: 'Ditolak',
  };
  const statusClass = {
    pending: 'is-pending',
    approved: 'is-approved',
    rejected: 'is-rejected',
  };
  const orderedBooks = [...books].sort((left, right) => (
    new Date(right.submittedAt || right.createdAt || 0).getTime()
    - new Date(left.submittedAt || left.createdAt || 0).getTime()
  ));
  return (
    <section className="seller-panel seller-submissions-panel">
      <div className="seller-panel-heading">
        <div>
          <span className="seller-eyebrow">STATUS PENGAJUAN BUKU</span>
          <h2>Pengajuan Buku</h2>
          <p>Lihat keputusan Admin dan perbaiki buku yang ditolak sebelum mengirim ulang.</p>
        </div>
      </div>
      {orderedBooks.length ? (
        <div className="seller-submission-list">
          {orderedBooks.map((book) => {
            const status = book.approvalStatus || 'approved';
            return (
              <article className="seller-submission-card" key={book.id}>
                <button type="button" className="seller-submission-book" onClick={() => onOpenBook(book)}>
                  <BookCover book={book} />
                  <span>
                    <strong>{book.title}</strong>
                    <small>{book.author} · {book.category}</small>
                    <small>Diajukan {formatDate(book.submittedAt || book.createdAt)}</small>
                  </span>
                </button>
                <div className="seller-submission-status">
                  <span className={`seller-submission-badge ${statusClass[status] || ''}`}>
                    {approvalLabels[status] || status}
                  </span>
                  {status === 'rejected' && (
                    <p><strong>Alasan penolakan:</strong> {book.rejectionReason || 'Alasan tidak tersedia.'}</p>
                  )}
                  {status === 'pending' && <p>Admin sedang memeriksa informasi buku.</p>}
                  {status === 'approved' && book.processedAt && <p>Disetujui {formatDate(book.processedAt)}.</p>}
                </div>
                {status !== 'approved' && (
                  <button
                    type="button"
                    className="seller-secondary-button seller-submission-edit"
                    onClick={() => onEditBook(book.id)}
                  >
                    {status === 'rejected' ? 'Perbaiki & kirim ulang' : 'Ubah pengajuan'}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState title="Belum ada pengajuan buku" description="Pengajuan buku yang kamu kirim akan tampil di sini." />
      )}
    </section>
  );
}

function DashboardHome({ books, profile, transactions, onNavigate, onOpenBook }) {
  const activeBooks = books.filter((book) => !book.archived);
  const ownedCopies = books.reduce((sum, book) => sum + (Number(book.stock) || 0), 0);
  const soldCount = transactions.filter(isCompletedSale).reduce(
    (sum, transaction) => sum + getSellerTransactionUnits(transaction, books),
    0,
  );
  const recentBooks = [...activeBooks].sort((a, b) => (
    new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  )).slice(0, 5);
  const categoryData = BOOK_CATEGORIES.map((category, index) => ({
    category,
    index,
    count: books.reduce((sum, book) => (
      sum + (book.category === category ? Number(book.stock) || 0 : 0)
    ), 0),
  })).sort((a, b) => b.count - a.count || a.index - b.index);
  const maxCategory = Math.max(1, ...categoryData.map((item) => item.count));
  const recentOrders = [...transactions]
    .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
    .slice(0, 5);

  return (
    <div className="seller-home">
      <section className="seller-welcome">
        <div className="seller-welcome-copy">
          <span>AREA PENJUAL UMKM</span>
          <h1>Selamat datang, {profile.name}</h1>
          <p>Kelola koleksi dan temukan cerita berikutnya bersama BookLoop.</p>
          <small>{profile.location}</small>
        </div>
        <div className="seller-welcome-mascot" aria-hidden="true">
          <RoleCat type="seller" className="seller-welcome-cat" />
        </div>
        <span className="seller-account-status">{profile.status}</span>
      </section>

      <section className="seller-stat-grid seller-stat-grid-three">
        <StatCard kind="collection" label="Total Buku" value={ownedCopies} hint="Eksemplar dalam koleksi UMKM" />
        <StatCard kind="sold" label="Buku Terjual" value={soldCount} hint="Dari pembayaran lunas" />
        <StatCard kind="orders" label="Total Transaksi" value={transactions.length} hint="Pesanan tercatat untuk toko" />
      </section>

      <section className="seller-panel seller-category-overview">
        <div className="seller-panel-heading">
          <div><span className="seller-eyebrow">PETA KOLEKSI TOKO</span><h2>Koleksi berdasarkan kategori</h2></div>
        </div>
        <div className="seller-category-overview-list">
          {categoryData.map(({ category, count }) => (
            <div className="seller-category-overview-item" key={category}>
              <DashboardIcon kind="collection" />
              <span>{category}</span>
              <div role="meter" aria-label={`${count} eksemplar kategori ${category}`} aria-valuenow={count} aria-valuemin="0" aria-valuemax={maxCategory}>
                <b style={{ width: `${count ? Math.max(5, (count / maxCategory) * 100) : 0}%` }} />
              </div>
              <strong>{count}</strong>
            </div>
          ))}
        </div>
      </section>

      <div className="seller-home-columns">
        <section className="seller-panel">
          <div className="seller-panel-heading">
            <div><span className="seller-eyebrow">KOLEKSI TOKO</span><h2>Buku terbaru</h2></div>
            <button type="button" className="seller-text-button" onClick={() => onNavigate('Koleksi Buku Saya')}>Lihat semua</button>
          </div>
          {recentBooks.length ? (
            <div className="seller-recent-list">
              {recentBooks.map((book) => (
                <button type="button" key={book.id} onClick={() => onOpenBook(book)}>
                  <BookCover book={book} />
                  <span><strong>{book.title}</strong><small>{book.author} · {book.year}</small></span>
                  <small className="seller-recent-status">{availabilityLabel(book)}</small>
                </button>
              ))}
            </div>
          ) : <EmptyState title="Belum ada buku" description="Buku baru akan tampil di sini." />}
        </section>

        <section className="seller-panel">
          <div className="seller-panel-heading">
            <div><span className="seller-eyebrow">PESANAN & TRANSAKSI</span><h2>Pesanan terbaru</h2></div>
            <button type="button" className="seller-text-button" onClick={() => onNavigate('Pesanan & Transaksi')}>Lihat semua</button>
          </div>
          {recentOrders.length ? (
            <ul className="seller-order-list">
              {recentOrders.map((transaction) => (
                <li key={transaction.id}>
                  <DashboardIcon kind="orders" />
                  <span><strong>{transaction.buyerName || 'Pembeli'}</strong><small>{formatDate(transaction.createdAt)}</small></span>
                  <b className={`seller-order-status is-${transaction.processingStatus || transaction.paymentStatus || 'unknown'}`}>
                    {transaction.processingStatus || transaction.paymentStatus || 'Status belum tersedia'}
                  </b>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="Belum ada pesanan" description="Pesanan nyata akan tampil di sini setelah tercatat. Tidak ada transaksi simulasi." />}
        </section>
      </div>
    </div>
  );
}

function StatCard({ kind, label, value, hint }) {
  return (
    <article className={`seller-stat-card seller-stat-card-${kind}`}>
      <DashboardIcon kind={kind} className="seller-stat-icon" />
      <div className="seller-stat-copy">
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{hint}</small>
      </div>
    </article>
  );
}

export function PhantomWalletCard({
  compact = false,
  verifiedAddress = '',
  verifiedNetwork = '',
  sessionStatus = 'unauthenticated',
  onDisconnect,
}) {
  const { wallet, connect, disconnect } = usePhantomWallet();
  const [copyNotice, setCopyNotice] = useState('');
  const [disconnectError, setDisconnectError] = useState('');
  const [disconnectBusy, setDisconnectBusy] = useState(false);
  const connected = wallet.status === 'connected' && wallet.address;
  const verified = sessionStatus === 'authenticated' && Boolean(verifiedAddress);

  async function copyAddress() {
    try {
      await window.navigator.clipboard.writeText(verifiedAddress);
      setCopyNotice('Alamat wallet berhasil disalin.');
    } catch (error) {
      setCopyNotice(error?.message
        ? 'Alamat gagal disalin. Periksa izin clipboard browser.'
        : 'Clipboard tidak tersedia pada browser ini.');
    }
  }

  async function disconnectWallet() {
    setCopyNotice('');
    setDisconnectError('');
    setDisconnectBusy(true);
    try {
      if (onDisconnect) await onDisconnect();
      await disconnect();
    } catch (error) {
      setDisconnectError(error.message || 'Sesi wallet tidak dapat dicabut.');
    } finally {
      setDisconnectBusy(false);
    }
  }

  return (
    <section className={`seller-wallet-card ${compact ? 'is-compact' : ''}`}>
      <div>
        <span className="seller-eyebrow">PHANTOM WALLET</span>
        <strong>
          {verified
            ? 'Wallet Terverifikasi'
            : wallet.status === 'connecting'
              ? 'Menunggu persetujuan Phantom'
              : connected
                ? 'Wallet Belum Terverifikasi'
                : 'Wallet Belum Terhubung'}
        </strong>
      </div>
      {verified && (
        <div className="seller-wallet-address-field">
          <span>Alamat wallet</span>
          <code title={verifiedAddress}>{verifiedAddress}</code>
        </div>
      )}
      {verified ? (
        <div className="seller-wallet-actions">
          <button type="button" className="seller-secondary-button" onClick={copyAddress}>Salin Alamat</button>
          <button
            type="button"
            className="seller-secondary-button"
            onClick={disconnectWallet}
            disabled={disconnectBusy}
          >
            {disconnectBusy ? 'Mencabut sesi...' : 'Putuskan koneksi wallet'}
          </button>
        </div>
      ) : (
        <button type="button" className="seller-primary-button" onClick={connect} disabled={wallet.status === 'connecting'}>
          {wallet.status === 'connecting' ? 'Menunggu Phantom...' : 'Hubungkan Phantom Wallet'}
        </button>
      )}
      {wallet.error && <p className="seller-wallet-error" role="alert">{wallet.error}</p>}
      {disconnectError && <p className="seller-wallet-error" role="alert">{disconnectError}</p>}
      {copyNotice && <p className="seller-wallet-copy-notice" role="status">{copyNotice}</p>}
      <small>
        {verified && (verifiedNetwork || wallet.network)
          ? `Jaringan: ${verifiedNetwork || wallet.network}.`
          : 'Jaringan tidak dapat dideteksi dari Phantom.'}
      </small>
      <small>
        Status sesi: {sessionStatus === 'authenticated' ? 'Aktif, dikonfirmasi backend.' : 'Tidak aktif.'}
      </small>
    </section>
  );
}

function AddBookPanel({
  book,
  profile,
  shopId,
  usedHistoryHashes,
  historyUsageError,
  onSave,
  onCancel,
}) {
  return (
    <BookForm
      key={book?.id || 'new-book'}
      book={book}
      profile={profile}
      shopId={shopId}
      usedHistoryHashes={usedHistoryHashes}
      historyUsageError={historyUsageError}
      onSave={onSave}
      onCancel={onCancel}
    />
  );
}

function OrdersPanel({ transactions }) {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [savingOrderId, setSavingOrderId] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [rejectingOrderId, setRejectingOrderId] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');

  const refreshOrders = useCallback(async () => {
    try {
      const result = await getSellerOrders();
      if (!result || !Array.isArray(result.orders)) {
        throw new Error('Backend mengembalikan format pesanan Seller yang tidak valid.');
      }
      setOrders(result.orders);
      setLoadError('');
    } catch (error) {
      setLoadError(error.message || 'Daftar pesanan Seller tidak dapat dimuat.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(refreshOrders, 0);
    const timer = window.setInterval(refreshOrders, 10000);
    return () => {
      window.clearTimeout(initialLoad);
      window.clearInterval(timer);
    };
  }, [refreshOrders]);

  const filteredOrders = useMemo(() => (
    statusFilter === 'all' ? orders : orders.filter((order) => order.status === statusFilter)
  ), [orders, statusFilter]);
  const otherTransactions = transactions.filter((transaction) => !transaction.buyerOrderId);

  async function updateOrder(order, action) {
    const reason = action === 'reject' ? rejectionReason.trim() : '';
    if (action === 'reject' && (reason.length < 3 || reason.length > 300)) {
      setActionError('Alasan penolakan harus berisi 3 sampai 300 karakter.');
      return;
    }
    setSavingOrderId(order.orderId);
    setActionError('');
    setNotice('');
    try {
      const result = await transitionSellerOrder(order.orderId, action, reason);
      if (!result?.order) throw new Error('Backend tidak mengembalikan status pesanan terbaru.');
      setOrders((current) => current.map((item) => (
        item.orderId === order.orderId ? result.order : item
      )));
      setNotice(result.message || 'Status pesanan berhasil diperbarui.');
      setRejectingOrderId('');
      setRejectionReason('');
    } catch (error) {
      setActionError(error.message || 'Status pesanan tidak dapat diperbarui.');
    } finally {
      setSavingOrderId('');
    }
  }

  function orderActions(order) {
    if (order.status === 'pending') {
      return (
        <>
          <button type="button" className="seller-primary-button" disabled={savingOrderId === order.orderId} onClick={() => updateOrder(order, 'accept')}>Terima pesanan</button>
          <button
            type="button"
            className="seller-danger-button"
            disabled={savingOrderId === order.orderId}
            onClick={() => {
              setRejectingOrderId(order.orderId);
              setRejectionReason('');
              setActionError('');
            }}
          >Tolak</button>
        </>
      );
    }
    const nextAction = {
      accepted: ['pack', 'Mulai packing'],
      packing: ['ship', 'Tandai dikirim'],
      shipping: ['deliver', 'Konfirmasi sampai'],
    }[order.status];
    if (!nextAction) return null;
    return (
      <button
        type="button"
        className="seller-primary-button"
        disabled={savingOrderId === order.orderId}
        onClick={() => updateOrder(order, nextAction[0])}
      >
        {savingOrderId === order.orderId ? 'Menyimpan…' : nextAction[1]}
      </button>
    );
  }

  return (
    <section className="seller-panel">
      <div className="seller-panel-heading">
        <div><span className="seller-eyebrow">PENJUALAN TOKO</span><h2>Pesanan &amp; Transaksi</h2></div>
        <span className="seller-count-pill">{orders.length} pesanan</span>
      </div>
      <p className="seller-muted-note">Pesanan dari seluruh katalog diproses oleh Seller Simpul Aksara. Status disimpan di backend dan diperbarui pada dashboard Buyer.</p>
      {loadError && (
        <div className="seller-wallet-error" role="alert">
          <span>{loadError}</span>
          <button type="button" className="seller-secondary-button" onClick={() => {
            setLoading(true);
            refreshOrders();
          }}>Coba lagi</button>
        </div>
      )}
      {actionError && <p className="seller-wallet-error" role="alert">{actionError}</p>}
      {notice && <p className="seller-wallet-copy-notice" role="status">{notice}</p>}
      <label className="seller-order-filter">
        <span>Tampilkan pesanan</span>
        <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
          <option value="all">Semua status ({orders.length})</option>
          {Object.entries({
            pending: 'Menunggu konfirmasi',
            accepted: 'Diterima',
            rejected: 'Ditolak',
            packing: 'Packing',
            shipping: 'Pengiriman',
            delivered: 'Sampai',
          }).map(([status, label]) => (
            <option value={status} key={status}>
              {label} ({orders.filter((order) => order.status === status).length})
            </option>
          ))}
        </select>
      </label>
      {loading ? (
        <p role="status">Memuat pesanan Buyer…</p>
      ) : filteredOrders.length ? (
        <div className="seller-buyer-order-list">
          {filteredOrders.map((order) => (
            <article className="seller-buyer-order-card" key={order.orderId}>
              <header>
                <div><strong>{order.orderId}</strong><span>{formatDate(order.createdAt)}</span></div>
                <span className={`seller-buyer-order-status is-${order.status}`}>{order.statusLabel}</span>
              </header>
              <div className="seller-buyer-order-body">
                <div className="seller-buyer-order-items">
                  <h3>Buku yang dipesan</h3>
                  {order.items.map((item) => (
                    <div key={`${order.orderId}-${item.bookId}`}>
                      <span><strong>{item.title}</strong><small>{item.business || 'Katalog BookLoop'} · {item.author}</small></span>
                      <span>{item.quantity} × {formatCurrency(item.unitPrice)}</span>
                    </div>
                  ))}
                  <strong className="seller-buyer-order-total">Total {formatCurrency(order.total)}</strong>
                </div>
                <dl className="seller-buyer-order-shipping">
                  <div><dt>Penerima</dt><dd>{order.recipientName}</dd></div>
                  <div><dt>Nomor telepon</dt><dd>{order.recipientPhone}</dd></div>
                  <div><dt>Alamat pengiriman</dt><dd>{order.shippingAddress}, {order.shippingDistrict}, {order.shippingCity} {order.shippingPostalCode}</dd></div>
                  <div><dt>Pembayaran</dt><dd>{order.paymentStatus === 'simulasi' ? 'Simulasi' : order.paymentStatus}</dd></div>
                  {order.orderNote && <div><dt>Catatan</dt><dd>{order.orderNote}</dd></div>}
                  {order.trackingCodes.length > 0 && <div><dt>Kode pelacakan</dt><dd>{order.trackingCodes.join(', ')}</dd></div>}
                </dl>
              </div>
              {order.status === 'rejected' && (
                <p className="seller-order-rejection"><strong>Alasan penolakan:</strong> {order.rejectionReason}</p>
              )}
              {rejectingOrderId === order.orderId && (
                <div className="seller-order-rejection-form">
                  <label htmlFor={`seller-order-rejection-${order.orderId}`}>Alasan penolakan</label>
                  <textarea
                    id={`seller-order-rejection-${order.orderId}`}
                    value={rejectionReason}
                    onChange={(event) => setRejectionReason(event.target.value)}
                    minLength={3}
                    maxLength={300}
                    rows={2}
                  />
                  <button type="button" className="seller-danger-button" disabled={savingOrderId === order.orderId} onClick={() => updateOrder(order, 'reject')}>Konfirmasi penolakan</button>
                  <button type="button" className="seller-secondary-button" onClick={() => setRejectingOrderId('')}>Batal</button>
                </div>
              )}
              <ol className="seller-order-history" aria-label={`Riwayat status ${order.orderId}`}>
                {order.statusHistory.map((event, index) => (
                  <li key={`${event.createdAt}-${index}`}>
                    <strong>{event.statusLabel}</strong>
                    <span>{formatDate(event.createdAt)} · {event.actorRole === 'seller' ? 'Seller' : event.actorRole === 'buyer' ? 'Buyer' : 'Sistem'}</span>
                    {event.note && <small>{event.note}</small>}
                  </li>
                ))}
              </ol>
              <footer className="seller-buyer-order-actions">{orderActions(order)}</footer>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState
          title={orders.length ? 'Tidak ada pesanan pada status ini' : 'Belum ada pesanan'}
          description="Pesanan checkout Buyer akan muncul di sini setelah tersimpan."
        />
      )}
      {otherTransactions.length > 0 && (
        <div className="seller-table-wrap seller-other-transactions">
          <h3>Transaksi lain</h3>
          <table>
            <thead><tr><th>ID</th><th>Pembeli</th><th>Tanggal</th><th>Pembayaran</th></tr></thead>
            <tbody>{otherTransactions.map((transaction) => (
              <tr key={transaction.id}>
                <td>{transaction.id}</td>
                <td>{transaction.buyerName || 'Pembeli'}</td>
                <td>{formatDate(transaction.createdAt)}</td>
                <td>{transaction.paymentStatus || 'Belum diketahui'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function bookDetailUrl(digitalId) {
  return new URL(
    appPath(`/book/${encodeURIComponent(digitalId)}`, import.meta.env.BASE_URL),
    window.location.origin,
  ).toString();
}

function BlockchainPanel({ books, transactions = [] }) {
  const [bookId, setBookId] = useState(books[0]?.id || '');
  const selectedBook = books.find((book) => book.id === bookId) || books[0];
  const copies = selectedBook ? getCopies(selectedBook) : [];
  const [copyDigitalId, setCopyDigitalId] = useState('');
  const selectedCopy = copies.find((copy) => copy.digitalId === copyDigitalId) || copies[0];

  if (!selectedBook || !selectedCopy) {
    return (
      <section className="seller-panel">
        <div className="seller-panel-heading"><div><span className="seller-eyebrow">IDENTITAS DIGITAL</span><h2>Blockchain &amp; QR Code</h2></div></div>
        <EmptyState title="Belum ada eksemplar buku" description="Tambahkan buku untuk menyiapkan identitas digital dan QR Code lokal." />
      </section>
    );
  }

  return (
    <section className="seller-panel">
      <div className="seller-panel-heading">
      <div><span className="seller-eyebrow">IDENTITAS DIGITAL</span><h2>Identitas Buku &amp; QR Code</h2><p>QR berisi tautan menuju detail buku publik. Status on-chain belum diverifikasi.</p></div>
      </div>
      <label className="seller-select-book">
        Pilih buku
        <select value={selectedBook.id} onChange={(event) => { setBookId(event.target.value); setCopyDigitalId(''); }}>
          {books.map((book) => <option key={book.id} value={book.id}>{book.title}</option>)}
        </select>
      </label>
      {copies.length > 1 && (
        <label className="seller-select-book">
          Pilih eksemplar
          <select value={selectedCopy.digitalId} onChange={(event) => setCopyDigitalId(event.target.value)}>
            {copies.map((copy) => <option key={copy.digitalId}>{copy.digitalId}</option>)}
          </select>
        </label>
      )}
      <div className="seller-qr-layout">
        <div className="seller-qr-card">
          <QRCodeSVG value={bookDetailUrl(selectedCopy.digitalId)} size={180} level="M" fgColor="#321B50" bgColor="#FFFFFF" />
          <small>QR menuju halaman detail buku</small>
        </div>
        <div className="seller-blockchain-details">
          <span className="seller-status is-pending">Belum diverifikasi on-chain</span>
          <h3>{selectedBook.title}</h3>
          <p>Identitas digital: <strong>{selectedCopy.digitalId}</strong></p>
          <p>Kode hash SHA-256: <strong>{selectedCopy.hash || 'Hash belum tersedia'}</strong></p>
          <p>Versi hash: <strong>{selectedCopy.hashVersion || 0}</strong></p>
          <p>Status blockchain: <strong>Belum diverifikasi on-chain</strong></p>
          <a className="seller-text-button seller-public-book-link" href={bookDetailUrl(selectedCopy.digitalId)} target="_blank" rel="noreferrer">
            Buka halaman detail publik
          </a>
          <p>Riwayat transaksi yang tersedia:</p>
          {transactions.some((transaction) => (
            isCompletedSale(transaction)
            && (transaction.items || []).some((item) => findBookForTransactionItem(books, item)?.id === selectedBook.id)
          )) ? (
            <ul>{transactions.filter(isCompletedSale).flatMap((transaction) => (
              (transaction.items || [])
                .filter((item) => findBookForTransactionItem(books, item)?.id === selectedBook.id)
                .map((item) => (
                  <li key={`${transaction.id}-${item.bookId}`}>
                    {transaction.id} · {formatDate(transaction.createdAt)} · {Number(item.quantity) || 0} buku
                  </li>
                ))
            ))}</ul>
          ) : <small>Belum ada transaksi selesai untuk buku ini.</small>}
          <p>Riwayat perpindahan kepemilikan:</p>
          {selectedCopy.ownershipHistory?.length ? (
            <ul>{selectedCopy.ownershipHistory.map((entry, index) => <li key={`${entry.date || ''}-${index}`}>{entry.owner || entry.event || 'Riwayat'} · {entry.date || 'Tanggal belum tersedia'}</li>)}</ul>
          ) : selectedBook.isSimulation ? (
            <small>Riwayat demo tersedia di halaman detail dan ditandai sebagai data simulasi.</small>
          ) : <small>Belum ada riwayat kepemilikan yang tercatat.</small>}
          <p className="seller-muted-note">Hash adalah sidik jari digital, bukan bukti kepemilikan. Tidak ada klaim verifikasi blockchain.</p>
        </div>
      </div>
    </section>
  );
}

function buildMonthlySales(transactions, books) {
  const year = new Date().getFullYear();
  const months = Array.from({ length: 12 }, (_, index) => ({
    key: `${year}-${index}`,
    monthIndex: index,
    year,
    label: new Intl.DateTimeFormat('id-ID', { month: 'long' }).format(new Date(year, index, 1)),
    units: 0,
    total: 0,
    transactions: 0,
  }));

  transactions.forEach((transaction) => {
    const date = new Date(transaction.createdAt);
    if (Number.isNaN(date.getTime())) return;
    const month = months.find((item) => item.key === `${date.getFullYear()}-${date.getMonth()}`);
    if (month && isCompletedSale(transaction)) {
      month.total += getSellerTransactionRevenue(transaction, books);
      month.units += getSellerTransactionUnits(transaction, books);
      month.transactions += 1;
    }
  });
  return months;
}

function MonthlyRevenueChart({ months, selectedMonth, onSelectMonth }) {
  const chartWidth = 1000;
  const chartHeight = 360;
  const margin = { top: 28, right: 24, bottom: 64, left: 100 };
  const plotWidth = chartWidth - margin.left - margin.right;
  const plotHeight = chartHeight - margin.top - margin.bottom;
  const maxRevenue = Math.max(0, ...months.map((month) => month.total));
  const axisMax = getRevenueAxisMax(maxRevenue);
  const ticks = Array.from({ length: 5 }, (_, index) => (axisMax / 4) * index);
  const cellWidth = plotWidth / months.length;
  const [hoveredMonth, setHoveredMonth] = useState(null);

  return (
    <div className="seller-chart-scroll">
      <svg className="seller-analytic-chart" viewBox={`0 0 ${chartWidth} ${chartHeight}`} role="group" aria-label="Grafik batang pendapatan aktual per bulan">
        <text className="seller-chart-axis-title" transform={`translate(22 ${margin.top + plotHeight / 2}) rotate(-90)`}>Pendapatan (Rupiah)</text>
        {ticks.map((tick) => {
          const y = margin.top + plotHeight - (tick / axisMax) * plotHeight;
          return (
            <g key={`revenue-tick-${tick}`}>
              <line className="seller-chart-gridline" x1={margin.left} y1={y} x2={chartWidth - margin.right} y2={y} />
              <text className="seller-chart-tick-label" x={margin.left - 12} y={y + 4} textAnchor="end">{formatCompactCurrency(tick)}</text>
            </g>
          );
        })}
        <line className="seller-chart-axis" x1={margin.left} y1={margin.top + plotHeight} x2={chartWidth - margin.right} y2={margin.top + plotHeight} />
        {months.map((month, index) => {
          const x = margin.left + index * cellWidth;
          const barWidth = Math.min(42, cellWidth * 0.56);
          const barHeight = (month.total / axisMax) * plotHeight;
          const barY = margin.top + plotHeight - barHeight;
          const isSelected = selectedMonth === index;
          const isHighlighted = isSelected || hoveredMonth === index;
          return (
            <g
              key={month.key}
              className={`seller-chart-interactive-point${isSelected ? ' is-selected' : ''}`}
              role="button"
              tabIndex="0"
              aria-pressed={isSelected}
              aria-label={`${month.label} ${month.year}: pendapatan ${formatCurrency(month.total)}, ${month.units} buku terjual, ${month.transactions} transaksi selesai`}
              onClick={() => onSelectMonth(index)}
              onKeyDown={(event) => activateOnKeyDown(event, () => onSelectMonth(index))}
              onMouseEnter={() => setHoveredMonth(index)}
              onMouseLeave={() => setHoveredMonth(null)}
            >
              <title>{`${month.label}: ${formatCurrency(month.total)} · ${month.units} buku · ${month.transactions} transaksi`}</title>
              <rect className="seller-chart-hitbox" x={x} y={margin.top} width={cellWidth} height={plotHeight} />
              <rect
                className="seller-revenue-bar"
                x={x + (cellWidth - barWidth) / 2}
                y={barY}
                width={barWidth}
                height={Math.max(0, barHeight)}
                rx="3"
              />
              {isHighlighted && (
                <text className="seller-chart-value-label" x={x + cellWidth / 2} y={Math.max(margin.top + 13, barY - 8)} textAnchor="middle">
                  {formatCompactCurrency(month.total)}
                </text>
              )}
              <text className="seller-chart-month-label" x={x + cellWidth / 2} y={chartHeight - 28} textAnchor="middle">{month.label}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function MonthlyUnitsChart({ months, selectedMonth, onSelectMonth }) {
  const chartWidth = 1000;
  const chartHeight = 350;
  const margin = { top: 26, right: 24, bottom: 62, left: 78 };
  const plotWidth = chartWidth - margin.left - margin.right;
  const plotHeight = chartHeight - margin.top - margin.bottom;
  const maxUnits = Math.max(0, ...months.map((month) => month.units));
  const axisMax = Math.max(4, Math.ceil(maxUnits / 4) * 4);
  const points = months.map((month, index) => ({
    x: margin.left + ((index + 0.5) * plotWidth) / months.length,
    y: margin.top + plotHeight - (month.units / axisMax) * plotHeight,
    month,
    index,
  }));
  const linePath = createSmoothLinePath(points);
  const ticks = Array.from({ length: 5 }, (_, index) => (axisMax / 4) * index);

  return (
    <div className="seller-chart-scroll">
      <svg className="seller-analytic-chart" viewBox={`0 0 ${chartWidth} ${chartHeight}`} role="group" aria-label="Grafik garis jumlah buku terjual aktual per bulan">
        <text className="seller-chart-axis-title" transform={`translate(22 ${margin.top + plotHeight / 2}) rotate(-90)`}>Buku terjual</text>
        {ticks.map((tick) => {
          const y = margin.top + plotHeight - (tick / axisMax) * plotHeight;
          return (
            <g key={`units-tick-${tick}`}>
              <line className="seller-chart-gridline" x1={margin.left} y1={y} x2={chartWidth - margin.right} y2={y} />
              <text className="seller-chart-tick-label" x={margin.left - 12} y={y + 4} textAnchor="end">{tick.toLocaleString('id-ID')}</text>
            </g>
          );
        })}
        <line className="seller-chart-axis" x1={margin.left} y1={margin.top + plotHeight} x2={chartWidth - margin.right} y2={margin.top + plotHeight} />
        <path className="seller-units-line" d={linePath} />
        {points.map(({ x, y, month, index }) => (
          <g
            key={month.key}
            className={`seller-chart-interactive-point${selectedMonth === index ? ' is-selected' : ''}`}
            role="button"
            tabIndex="0"
            aria-pressed={selectedMonth === index}
            aria-label={`${month.label} ${month.year}: ${month.units} buku terjual`}
            onClick={() => onSelectMonth(index)}
            onKeyDown={(event) => activateOnKeyDown(event, () => onSelectMonth(index))}
          >
            <title>{`${month.label}: ${month.units} buku terjual · ${month.transactions} transaksi selesai`}</title>
            <circle className="seller-chart-point-hitbox" cx={x} cy={y} r="14" />
            <circle className="seller-units-point" cx={x} cy={y} r={selectedMonth === index ? 6 : 4.5} />
            {selectedMonth === index && (
              <text className="seller-chart-value-label" x={x} y={y - 12} textAnchor="middle">{month.units} buku</text>
            )}
            <text className="seller-chart-month-label" x={x} y={chartHeight - 27} textAnchor="middle">{month.label}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function getHeatmapColor(value, maxValue) {
  if (!value) return '#F5F2F8';
  const ratio = value / maxValue;
  if (ratio <= 0.25) return '#E6DDF0';
  if (ratio <= 0.5) return '#CDB5E8';
  if (ratio <= 0.75) return '#9D7CC0';
  return '#593785';
}

function CategoryHeatmap({ months, categorySales, selectedCell, onSelectCell }) {
  const chartWidth = 1000;
  const chartHeight = 370;
  const margin = { top: 54, right: 24, bottom: 18, left: 330 };
  const cellWidth = 43;
  const cellHeight = 25;
  const columnGap = 9;
  const rowGap = 11;
  const maxValue = Math.max(1, ...categorySales.flatMap((month) => Object.values(month.categoryCounts)));
  const [hoveredCell, setHoveredCell] = useState(null);
  const displayedCell = hoveredCell || selectedCell;

  return (
    <>
      <div className="seller-chart-scroll">
        <svg className="seller-analytic-chart seller-heatmap-chart" viewBox={`0 0 ${chartWidth} ${chartHeight}`} role="group" aria-label="Heatmap buku terjual menurut kategori dan bulan">
          {months.map((month, monthIndex) => {
            const x = margin.left + monthIndex * (cellWidth + columnGap);
            const source = categorySales[monthIndex].source;
            return (
              <g key={month.key}>
                <text className="seller-chart-month-label" x={x + cellWidth / 2} y={margin.top - 17} textAnchor="middle">{month.label.slice(0, 3)}</text>
                <circle className={`seller-heatmap-source-dot is-${source}`} cx={x + cellWidth / 2} cy={margin.top - 5} r="3" />
              </g>
            );
          })}
          {BOOK_CATEGORIES.map((category, categoryIndex) => (
            <g key={category}>
              <text className="seller-heatmap-category-label" x={margin.left - 14} y={margin.top + categoryIndex * (cellHeight + rowGap) + cellHeight / 2 + 4} textAnchor="end">{category}</text>
              {months.map((month, monthIndex) => {
                const x = margin.left + monthIndex * (cellWidth + columnGap);
                const y = margin.top + categoryIndex * (cellHeight + rowGap);
                const value = categorySales[monthIndex].categoryCounts[category];
                const isSelected = selectedCell?.categoryIndex === categoryIndex && selectedCell?.monthIndex === monthIndex;
                const sourceLabel = categorySales[monthIndex].source === 'actual'
                  ? 'Data Aktual'
                  : 'Belum ada data';
                return (
                  <g
                    key={`${category}-${month.key}`}
                    className={`seller-heatmap-cell${isSelected ? ' is-selected' : ''}`}
                    role="button"
                    tabIndex="0"
                    aria-pressed={isSelected}
                    aria-label={`${category}, ${month.label}: ${value} buku terjual, ${sourceLabel}`}
                    onClick={() => onSelectCell({ categoryIndex, monthIndex })}
                    onKeyDown={(event) => activateOnKeyDown(event, () => onSelectCell({ categoryIndex, monthIndex }))}
                    onMouseEnter={() => setHoveredCell({ categoryIndex, monthIndex })}
                    onMouseLeave={() => setHoveredCell(null)}
                  >
                    <title>{`${category} · ${month.label}: ${value} buku · ${sourceLabel}`}</title>
                    <rect
                      x={x}
                      y={y}
                      width={cellWidth}
                      height={cellHeight}
                      rx="4"
                      fill={getHeatmapColor(value, maxValue)}
                    />
                    <text
                      className={value / maxValue > 0.75 ? 'seller-heatmap-value is-light' : 'seller-heatmap-value'}
                      x={x + cellWidth / 2}
                      y={y + cellHeight / 2 + 4}
                      textAnchor="middle"
                    >
                      {value || ''}
                    </text>
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
      </div>
      <div className="seller-heatmap-legend" aria-label="Legenda intensitas penjualan">
        <span>Jumlah buku</span>
        <span>0</span>
        <i className="is-zero" />
        <i className="is-low" />
        <i className="is-medium" />
        <i className="is-high" />
        <i className="is-maximum" />
        <span>Lebih banyak</span>
      </div>
      {displayedCell ? (
        <p className="seller-heatmap-detail" aria-live="polite">
          <strong>{BOOK_CATEGORIES[displayedCell.categoryIndex]}</strong>
          {' · '}{months[displayedCell.monthIndex].label}
          {' · '}{categorySales[displayedCell.monthIndex].categoryCounts[BOOK_CATEGORIES[displayedCell.categoryIndex]]} buku
          {' · '}{categorySales[displayedCell.monthIndex].source === 'actual'
            ? 'Data Aktual'
            : 'Belum ada data'}
        </p>
      ) : (
        <p className="seller-heatmap-hint">Arahkan kursor atau pilih sel untuk melihat jumlah penjualan per kategori.</p>
      )}
    </>
  );
}

function CategorySummary({ monthlySales, categorySales }) {
  const totals = BOOK_CATEGORIES.map((category, index) => ({
    category,
    index,
    units: categorySales.reduce((sum, month) => (
      sum + (month.source === 'actual' ? month.categoryCounts[category] : 0)
    ), 0),
  })).sort((a, b) => b.units - a.units || a.index - b.index);
  const totalUnits = totals.reduce((sum, item) => sum + item.units, 0);
  const year = monthlySales[0]?.year || new Date().getFullYear();

  return (
    <section className="seller-category-summary">
      <div className="seller-analytics-heading">
        <div>
          <h3>Ringkasan kategori</h3>
          <p>Kontribusi dihitung dari transaksi aktual yang lunas dan selesai pada {year}.</p>
        </div>
        <span className="seller-source-badge is-actual">Data Aktual</span>
      </div>
      <div className="seller-category-summary-table-wrap">
        <table className="seller-category-summary-table">
          <thead>
            <tr><th>Kategori</th><th>Buku terjual</th><th>Kontribusi</th></tr>
          </thead>
          <tbody>
            {totals.map((item) => (
              <tr key={item.category}>
                <th scope="row">{item.category}</th>
                <td>{item.units.toLocaleString('id-ID')}</td>
                <td>{totalUnits ? `${((item.units / totalUnits) * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 })}%` : '0%'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!totalUnits && <p className="seller-chart-empty-note">Belum ada transaksi aktual selesai pada tahun ini. Semua nilai kategori ditampilkan sebagai 0.</p>}
    </section>
  );
}

function SalesPanel({ books, transactions }) {
  const completedTransactions = transactions.filter(isCompletedSale);
  const revenue = completedTransactions.reduce(
    (sum, transaction) => sum + getSellerTransactionRevenue(transaction, books),
    0,
  );
  const soldUnits = completedTransactions.reduce(
    (sum, transaction) => sum + getSellerTransactionUnits(transaction, books),
    0,
  );
  const popularity = {};
  completedTransactions.forEach((transaction) => {
    getSellerTransactionItems(transaction, books).forEach((item) => {
      const book = findBookForTransactionItem(books, item);
      if (book) popularity[book.id] = (popularity[book.id] || 0) + (Number(item.quantity) || 0);
    });
  });
  const bestSellerId = Object.keys(popularity).sort((a, b) => popularity[b] - popularity[a])[0];
  const bestSeller = books.find((book) => book.id === bestSellerId);
  const monthlySales = buildMonthlySales(transactions, books);
  const monthlyCategorySales = buildMonthlyCategorySales(
    monthlySales,
    transactions,
    books,
    BOOK_CATEGORIES,
  );
  const yearlyRevenue = monthlySales.reduce((sum, month) => sum + month.total, 0);
  const [selectedMonth, setSelectedMonth] = useState(null);
  const [selectedCell, setSelectedCell] = useState(null);
  const totalMonthlyUnits = monthlySales.reduce((sum, month) => sum + month.units, 0);

  return (
    <section className="seller-panel">
      <div className="seller-panel-heading"><div><span className="seller-eyebrow">RINGKASAN USAHA</span><h2>Statistik Penjualan</h2></div></div>
      <div className="seller-stat-grid seller-stat-grid-three">
        <StatCard kind="sold" label="Buku Terjual" value={soldUnits} hint="Pesanan selesai dan lunas" />
        <StatCard kind="sales" label="Pendapatan" value={formatCurrency(revenue)} hint="Pesanan selesai dan lunas" />
        <StatCard kind="orders" label="Jumlah Transaksi" value={completedTransactions.length} hint="Transaksi selesai" />
      </div>
      <div className="seller-analytics-stack">
        <section className="seller-analytics-panel">
          <div className="seller-analytics-heading">
            <div>
              <h3>Pendapatan bulanan</h3>
              <p>Januari–Desember {monthlySales[0].year} · transaksi aktual lunas dan selesai</p>
            </div>
            <span className="seller-source-badge is-actual">Data Aktual</span>
          </div>
          <MonthlyRevenueChart months={monthlySales} selectedMonth={selectedMonth} onSelectMonth={setSelectedMonth} />
          {!yearlyRevenue && <p className="seller-chart-empty-note">Belum ada pendapatan aktual tercatat pada tahun ini.</p>}
          {selectedMonth !== null && (
            <div className="seller-selected-month-detail" aria-live="polite">
              <div className="seller-selected-month-heading">
                <strong>{monthlySales[selectedMonth].label} {monthlySales[selectedMonth].year}</strong>
                <button type="button" className="seller-text-button" onClick={() => setSelectedMonth(null)}>Tutup detail</button>
              </div>
              <div className="seller-selected-month-metrics">
                <span>Pendapatan<strong>{formatCurrency(monthlySales[selectedMonth].total)}</strong></span>
                <span>Buku terjual<strong>{monthlySales[selectedMonth].units.toLocaleString('id-ID')}</strong></span>
                <span>Transaksi selesai<strong>{monthlySales[selectedMonth].transactions.toLocaleString('id-ID')}</strong></span>
              </div>
              {!monthlySales[selectedMonth].transactions && <small>Tidak ada transaksi aktual pada bulan ini.</small>}
            </div>
          )}
        </section>

        <section className="seller-analytics-panel">
          <div className="seller-analytics-heading">
            <div>
              <h3>Tren buku terjual</h3>
              <p>Jumlah buku pada transaksi aktual yang lunas dan selesai, per bulan.</p>
            </div>
            <span className="seller-source-badge is-actual">Data Aktual</span>
          </div>
          <MonthlyUnitsChart months={monthlySales} selectedMonth={selectedMonth} onSelectMonth={setSelectedMonth} />
          {!totalMonthlyUnits && <p className="seller-chart-empty-note">Belum ada buku terjual aktual pada tahun ini.</p>}
        </section>

        <section className="seller-analytics-panel">
          <div className="seller-analytics-heading">
            <div>
              <h3>Penjualan menurut kategori dan bulan</h3>
              <p>Intensitas menunjukkan jumlah buku terjual; pilih sel untuk melihat nilainya.</p>
            </div>
            <div className="seller-source-legend">
              <span><i className="is-actual" />Data Aktual</span>
              <span><i className="is-empty" />Belum ada data</span>
            </div>
          </div>
          <CategoryHeatmap
            months={monthlySales}
            categorySales={monthlyCategorySales}
            selectedCell={selectedCell}
            onSelectCell={setSelectedCell}
          />
        </section>

        <CategorySummary monthlySales={monthlySales} categorySales={monthlyCategorySales} />
      </div>
      <div className="seller-best-seller">
        <span className="seller-eyebrow">BUKU PALING DIMINATI</span>
        <strong>{bestSeller?.title || 'Belum ada data penjualan'}</strong>
      </div>
    </section>
  );
}

function ShopProfilePanel({ profile, onSaved }) {
  const [form, setForm] = useState(profile);

  function handleSubmit(event) {
    event.preventDefault();
    onSaved({ ...form, name: form.name.trim(), location: form.location.trim() });
  }

  return (
    <section className="seller-panel">
      <div className="seller-panel-heading"><div><span className="seller-eyebrow">IDENTITAS TOKO</span><h2>Profil UMKM</h2><p>Informasi pemilik dan kontak disimpan terpisah dari data login.</p></div></div>
      <form className="seller-book-form" onSubmit={handleSubmit}>
        <label>Nama toko *<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
        <label>Lokasi *<input value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} required /></label>
        <label className="seller-form-wide">Deskripsi toko<textarea rows="4" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
        <label>Nama pemilik<input value={form.ownerName} onChange={(event) => setForm({ ...form, ownerName: event.target.value })} /></label>
        <label>Email kontak<input type="email" value={form.email || ''} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
        <label>Nomor kontak<input type="tel" value={form.contact} onChange={(event) => setForm({ ...form, contact: event.target.value })} /></label>
        <label>Tanggal bergabung<input type="date" value={form.joinedAt} onChange={(event) => setForm({ ...form, joinedAt: event.target.value })} /></label>
        <div className="seller-form-actions seller-form-wide">
          <span className="seller-count-pill">Status akun: {profile.status}</span>
          <button type="submit" className="seller-primary-button">Simpan Profil</button>
        </div>
      </form>
    </section>
  );
}

const sellerTabs = [
  { label: 'Dashboard', icon: 'activity' },
  { label: 'Pengajuan Buku', icon: 'collection' },
  { label: 'Koleksi Buku Saya', icon: 'collection' },
  { label: 'Pesanan & Transaksi', icon: 'orders' },
  { label: 'Blockchain & QR Code', icon: 'qr' },
  { label: 'Statistik Penjualan', icon: 'sales' },
];

export default function SellerDashboard({
  email,
  shopId,
  walletAddress,
  walletNetwork,
  walletSessionStatus,
  books,
  usedHistoryHashes,
  historyUsageError,
  onBooksChange,
  profile,
  onProfileChange,
  activities,
  onActivitiesChange,
  transactions,
  storageError,
  onLogout,
}) {
  const [activeTab, setActiveTab] = useState('Dashboard');
  const [detailBookId, setDetailBookId] = useState('');
  const [editingBookId, setEditingBookId] = useState('');
  const [bookFormMode, setBookFormMode] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const [notice, setNotice] = useState(null);
  const [logoutError, setLogoutError] = useState('');

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const selectedBook = useMemo(
    () => books.find((book) => book.id === detailBookId) || null,
    [books, detailBookId],
  );
  const approvedBooks = useMemo(
    () => books.filter((book) => (book.approvalStatus || 'approved') === 'approved'),
    [books],
  );
  const sellerTransactions = useMemo(() => {
    const sellerIds = new Set(books.flatMap((book) => [
      book.id,
      ...getCopies(book).map((copy) => copy.digitalId),
    ]));
    return transactions.filter((transaction) => (
      (transaction.items || []).some((item) => sellerIds.has(item.bookId) || sellerIds.has(item.digitalId))
    ));
  }, [books, transactions]);

  function notify(message, type = 'success') {
    setNotice({ message, type });
  }

  async function logoutFromDashboard() {
    setLogoutError('');
    try {
      await onLogout();
    } catch (error) {
      setLogoutError(error.message || 'Logout gagal. Coba kembali.');
    }
  }

  function navigateToTab(tab) {
    setEditingBookId('');
    setBookFormMode(false);
    setActiveTab(tab);
    setMobileNavigationOpen(false);
  }

  function openBookForm(bookId = '') {
    setEditingBookId(bookId);
    setBookFormMode(true);
    setActiveTab('Koleksi Buku Saya');
  }

  async function recordActivity(message) {
    const next = [{
      id: makeUniqueId('activity'),
      message,
      createdAt: new Date().toISOString(),
    }, ...activities].slice(0, 40);
    return onActivitiesChange(next);
  }

  async function saveBook(book, documents) {
    let bookWithHashes;
    try {
      bookWithHashes = await ensureBookHashes(book);
    } catch (error) {
      notify(`Hash buku gagal dibuat. ${error.message}`, 'error');
      return false;
    }

    const existing = books.find((item) => item.id === bookWithHashes.id);
    const next = existing
      ? books.map((item) => (item.id === bookWithHashes.id ? bookWithHashes : item))
      : [bookWithHashes, ...books];

    const saveResult = await onBooksChange(next, {
      bookId: bookWithHashes.id,
      documents,
    });
    if (!saveResult) {
      notify('Buku gagal disimpan ke backend. Periksa koneksi lalu coba lagi.', 'error');
      return false;
    }

    const savedBook = saveResult.books?.find((item) => item.id === bookWithHashes.id);
    const activitySaved = await recordActivity(`${existing ? 'Memperbarui' : 'Menambahkan'} buku “${bookWithHashes.title}”.`);
    setDetailBookId('');
    setEditingBookId('');
    setBookFormMode(false);
    setActiveTab(
      savedBook?.approvalStatus === 'pending' || savedBook?.approvalStatus === 'rejected'
        ? 'Pengajuan Buku'
        : 'Koleksi Buku Saya',
    );
    const statusMessage = savedBook?.approvalStatus === 'pending'
      ? existing?.approvalStatus === 'pending'
        ? 'Pengajuan diperbarui dan tetap Menunggu Persetujuan Admin.'
        : 'Pengajuan buku berhasil dikirim dan Menunggu Persetujuan Admin.'
      : savedBook?.approvalStatus === 'rejected'
        ? 'Buku masih Ditolak. Ubah informasi buku untuk mengirim ulang pengajuan.'
        : existing
          ? 'Perubahan buku berhasil disimpan.'
          : 'Buku berhasil ditambahkan.';
    notify(
      activitySaved ? statusMessage : 'Buku tersimpan, tetapi aktivitas gagal disimpan di backend.',
      activitySaved ? 'success' : 'error',
    );
    return true;
  }

  async function archiveBook(book) {
    const archived = !book.archived;
    const next = books.map((item) => (
      item.id === book.id
        ? { ...item, archived, updatedAt: new Date().toISOString() }
        : item
    ));
    if (!await onBooksChange(next)) {
      notify('Status arsip gagal disimpan.', 'error');
      return;
    }
    const activitySaved = await recordActivity(`${archived ? 'Mengarsipkan' : 'Memulihkan'} buku “${book.title}”.`);
    setDetailBookId('');
    notify(
      activitySaved
        ? (archived ? 'Buku diarsipkan dan tidak tampil di Public Library.' : 'Buku dipulihkan dari arsip.')
        : 'Perubahan tersimpan, tetapi aktivitas gagal disimpan di browser.',
      activitySaved ? 'success' : 'error',
    );
  }

  async function deleteBook(book) {
    const next = books.filter((item) => item.id !== book.id);
    if (!await onBooksChange(next)) {
      notify('Buku gagal dihapus dari backend.', 'error');
      return;
    }
    const activitySaved = await recordActivity(`Menghapus buku “${book.title}” dari inventaris.`);
    setDetailBookId('');
    notify(
      activitySaved ? 'Buku berhasil dihapus dari inventaris.' : 'Buku dihapus, tetapi aktivitas gagal disimpan.',
      activitySaved ? 'success' : 'error',
    );
  }

  async function saveProfile(nextProfile) {
    if (!await onProfileChange(nextProfile)) {
      notify('Profil gagal disimpan ke backend.', 'error');
      return;
    }
    const updatedBooks = books.map((book) => ({
      ...book,
      business: nextProfile.name,
      businessLocation: nextProfile.location,
    }));
    if (!await onBooksChange(updatedBooks)) {
      notify('Profil tersimpan, tetapi asal UMKM di inventaris gagal diperbarui.', 'error');
      return;
    }
    const activitySaved = await recordActivity('Memperbarui profil UMKM.');
    notify(
      activitySaved ? 'Profil UMKM berhasil disimpan.' : 'Profil tersimpan, tetapi aktivitas gagal disimpan.',
      activitySaved ? 'success' : 'error',
    );
  }

  function renderActivePanel() {
    if (activeTab === 'Dashboard') {
      return (
        <DashboardHome
          books={approvedBooks}
          profile={profile}
          transactions={sellerTransactions}
          onNavigate={(tab) => {
            if (tab === 'Tambah Buku') {
              openBookForm();
              return;
            }
            navigateToTab(tab);
          }}
          onOpenBook={(book) => setDetailBookId(book.id)}
        />
      );
    }
    if (activeTab === 'Koleksi Buku Saya' && bookFormMode) {
      const editingBook = books.find((book) => book.id === editingBookId);
      return (
        <AddBookPanel
          book={editingBook}
          profile={profile}
          shopId={shopId}
          usedHistoryHashes={usedHistoryHashes}
          historyUsageError={historyUsageError}
          onSave={saveBook}
          onCancel={() => { setEditingBookId(''); setBookFormMode(false); }}
        />
      );
    }
    if (activeTab === 'Koleksi Buku Saya') {
      return (
        <CollectionPanel
          books={approvedBooks}
          onAddBook={() => openBookForm()}
          onOpenBook={(book) => setDetailBookId(book.id)}
        />
      );
    }
    if (activeTab === 'Pengajuan Buku') {
      return (
        <SubmissionsPanel
          books={books}
          onOpenBook={(book) => setDetailBookId(book.id)}
          onEditBook={(bookId) => openBookForm(bookId)}
        />
      );
    }
    if (activeTab === 'Pesanan & Transaksi') {
      return (
        <OrdersPanel
          transactions={sellerTransactions}
        />
      );
    }
    if (activeTab === 'Blockchain & QR Code') return <BlockchainPanel books={approvedBooks.filter((book) => !book.archived)} transactions={sellerTransactions} />;
    if (activeTab === 'Statistik Penjualan') return <SalesPanel books={approvedBooks} transactions={sellerTransactions} />;
    if (activeTab === 'Profil UMKM') return <ShopProfilePanel profile={profile} onSaved={saveProfile} />;
    return <DashboardHome books={books} profile={profile} transactions={sellerTransactions} onNavigate={navigateToTab} onOpenBook={(book) => setDetailBookId(book.id)} />;
  }

  return (
    <div className="seller-dashboard">
      <header className="dashboard-header">
        <div>
          <div className="dashboard-logo">Book<span>Loop.</span></div>
          <p>Dashboard toko · {profile.name}</p>
        </div>
        <div className="seller-header-account">
          <span>{email}</span>
          <div className="seller-profile-menu">
            <button
              className="seller-profile-button"
              type="button"
              aria-label="Menu profil UMKM"
              aria-expanded={profileMenuOpen}
              onClick={() => setProfileMenuOpen((open) => !open)}
            >
              <span>{(profile.ownerName || profile.name || 'S').charAt(0).toUpperCase()}</span>
            </button>
            {profileMenuOpen && (
              <div className="seller-profile-dropdown">
                <strong>{profile.name}</strong>
                <small>{profile.location}</small>
                <PhantomWalletCard
                  compact
                  verifiedAddress={walletAddress}
                  verifiedNetwork={walletNetwork}
                  sessionStatus={walletSessionStatus}
                  onDisconnect={onLogout}
                />
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    navigateToTab('Profil UMKM');
                  }}
                >
                  Profil UMKM
                </button>
                {logoutError && <p className="seller-wallet-error" role="alert">{logoutError}</p>}
                <button type="button" onClick={logoutFromDashboard}>Pengaturan akun &amp; Logout</button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="seller-workspace">
        <button
          className="seller-mobile-nav-toggle"
          type="button"
          aria-expanded={mobileNavigationOpen}
          aria-controls="seller-feature-navigation"
          onClick={() => setMobileNavigationOpen((open) => !open)}
        >
          <span><small>MENU FITUR</small><strong>{activeTab}</strong></span>
          <span className={mobileNavigationOpen ? 'is-open' : ''} aria-hidden="true">⌄</span>
        </button>
        <aside
          id="seller-feature-navigation"
          className={`seller-sidebar${mobileNavigationOpen ? ' is-open' : ''}`}
          aria-label="Menu Dashboard Penjual"
        >
          {sellerTabs.map((tab) => (
            <button
              type="button"
              key={tab.label}
              className={activeTab === tab.label ? 'active' : ''}
              onClick={() => navigateToTab(tab.label)}
            >
              <FeatureChibi kind={tab.icon} />{tab.label}
            </button>
          ))}
        </aside>
        <main className="seller-main-content">
          {storageError && <div className="seller-storage-warning" role="alert">{storageError}</div>}
          {notice && <div className={`seller-toast ${notice.type}`} role="status">{notice.message}<button type="button" aria-label="Tutup notifikasi" onClick={() => setNotice(null)}>×</button></div>}
          {renderActivePanel()}
        </main>
      </div>

      {selectedBook && (
        <BookDetails
          book={selectedBook}
          onClose={() => setDetailBookId('')}
          onEdit={(book) => {
            setDetailBookId('');
            openBookForm(book.id);
          }}
          onArchive={archiveBook}
          onDelete={deleteBook}
          notify={notify}
          transactions={sellerTransactions}
        />
      )}
    </div>
  );
}

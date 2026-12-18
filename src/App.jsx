import { useCallback, useEffect, useRef, useState } from 'react';
import { Connection, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';
import './App.css';
import './BuyerDashboard.css';
import SellerDashboard, { BookCover, PublicBookPage } from './SellerDashboard.jsx';
import RoleCat from './BookloopMascot.jsx';
import { BuyerAvatar, BuyerChibiIcon } from './BuyerIllustrations.jsx';
import PageTransition from './PageTransition.jsx';
import MaoChat from './MaoChat.jsx';
import AdminDashboard from './AdminDashboard.jsx';
import { usePhantomWallet } from './usePhantomWallet.js';
import {
  bootstrapSellerCatalog,
  createSellerWalletLogin,
  createSellerWalletNonce,
  getPublicCatalog,
  getBuyerSession,
  getAdminSession,
  loginAdminAccount,
  revokeAdminSession,
  addBuyerCartItem,
  checkoutBuyerOrder,
  createGuestCheckoutQuote,
  prepareGuestCheckout,
  confirmGuestCheckout,
  getBuyerDashboard,
  removeBuyerCartItem,
  loginBuyerAccount,
  registerBuyerAccount,
  revokeBuyerSession,
  saveBuyerProfile,
  setBuyerWishlist,
  getSellerCatalog,
  revokeSellerWalletSession,
  saveSellerCatalog,
  submitSellerBook,
  verifySellerWalletSignature,
} from './services/phantomAuth.js';
import { ensureBookHashes } from './data/bookIdentity.js';
import { appPath, stripBasePath } from './appPaths.js';
import { authorizedPage, userForPage } from './roleRouting.js';
import {
  collectUsedDemoHistoryHashes,
} from './data/demoBookHistory.js';
import {
  getPublicCatalogPage,
  getPublicCatalogPageCount,
  PUBLIC_CATALOG_PAGE_SIZE,
  sortPublicBooks,
} from './data/publicCatalog.js';
import {
  ACTIVITY_STORAGE_KEY,
  BOOK_CATEGORIES,
  DEMO_HISTORY_HASH_USAGE_STORAGE_KEY,
  INITIAL_BOOKS,
  INITIAL_SHOP_PROFILE,
  INVENTORY_STORAGE_KEY,
  PROFILE_STORAGE_KEY,
  TRANSACTIONS_STORAGE_KEY,
  readLocalData,
} from './data/simpulAksaraStore.js';

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// ==============================
// ILUSTRASI BUKU AJAIB
// ==============================

function MagicBook() {
  return (
    <svg
      className="magic-book"
      viewBox="0 0 420 220"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <radialGradient id="magicGlow">
          <stop stopColor="#CDB5E8" stopOpacity="0.8" />
          <stop offset="1" stopColor="#CDB5E8" stopOpacity="0" />
        </radialGradient>
      </defs>

      <circle cx="210" cy="110" r="105" fill="url(#magicGlow)" />

      <g className="magic-sparkles" fill="#7651A8">
        <path d="M90 55 L95 68 L108 73 L95 78 L90 91 L85 78 L72 73 L85 68Z" />
        <path d="M326 38 L330 48 L340 52 L330 56 L326 66 L322 56 L312 52 L322 48Z" />
        <path d="M350 126 L354 136 L364 140 L354 144 L350 154 L346 144 L336 140 L346 136Z" />
        <path d="M132 25 L135 33 L143 36 L135 39 L132 47 L129 39 L121 36 L129 33Z" />
        <circle cx="70" cy="117" r="3" />
        <circle cx="292" cy="24" r="3" />
        <circle cx="372" cy="83" r="2.5" />
      </g>

      <g className="magic-rays" stroke="#CDB5E8" strokeWidth="2" strokeLinecap="round">
        <path d="M210 24 V10" />
        <path d="M185 35 L178 23" />
        <path d="M235 35 L242 23" />
      </g>

      <g className="book-pages">
        <ellipse cx="210" cy="174" rx="135" ry="13" fill="#321B50" opacity="0.12" />

        <path
          d="M210 151 C172 129 122 128 82 143 L82 65 C127 48 173 54 210 78Z"
          fill="#FFFFFF"
          stroke="#7651A8"
          strokeWidth="3"
        />

        <path
          d="M210 151 C248 129 298 128 338 143 L338 65 C293 48 247 54 210 78Z"
          fill="#F7F4FA"
          stroke="#7651A8"
          strokeWidth="3"
        />

        <path
          d="M76 61 C122 42 174 48 210 73 C246 48 298 42 344 61 L344 151 C298 137 247 139 210 162 C173 139 122 137 76 151Z"
          stroke="#321B50"
          strokeWidth="5"
          strokeLinejoin="round"
        />

        <path d="M210 75 V160" stroke="#7651A8" strokeWidth="3" />

        <g stroke="#CDB5E8" strokeWidth="3" strokeLinecap="round">
          <path d="M111 83 C140 75 169 80 188 91" />
          <path d="M110 101 C140 94 167 98 188 108" />
          <path d="M110 119 C140 113 166 116 188 126" />
          <path d="M309 83 C280 75 251 80 232 91" />
          <path d="M310 101 C280 94 253 98 232 108" />
          <path d="M310 119 C280 113 254 116 232 126" />
        </g>
      </g>

      <path
        className="book-glow"
        d="M210 48 L216 62 L230 68 L216 74 L210 88 L204 74 L190 68 L204 62Z"
        fill="#7651A8"
      />
    </svg>
  );
}

// ==============================
// KUCING BERJALAN
// ==============================

function WalkingCat() {
  return (
    <svg
      className="walking-cat"
      viewBox="0 0 90 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <g
        className="cat-wind"
        stroke="#CDB5E8"
        strokeWidth="1.5"
        strokeLinecap="round"
      >
        <path d="M1 16 C6 13 11 13 16 15" />
        <path d="M0 23 C5 20 10 20 14 21" />
      </g>

      <g className="cat-paw paw-one" fill="#CDB5E8">
        <ellipse cx="5" cy="39" rx="2.1" ry="1.6" />
        <circle cx="2.5" cy="35.5" r="1.1" />
        <circle cx="5" cy="34.5" r="1.1" />
        <circle cx="7.5" cy="35.5" r="1.1" />
      </g>

      <g className="cat-paw paw-two" fill="#CDB5E8">
        <ellipse cx="15" cy="42" rx="2.1" ry="1.6" />
        <circle cx="12.5" cy="38.5" r="1.1" />
        <circle cx="15" cy="37.5" r="1.1" />
        <circle cx="17.5" cy="38.5" r="1.1" />
      </g>

      <path
        className="cat-tail"
        d="M19 24 C7 21 8 8 17 7"
        stroke="#7651A8"
        strokeWidth="4"
        strokeLinecap="round"
      />

      <path
        d="M18 22 C24 13 48 13 59 22 C65 28 61 35 53 35 H24 C17 35 14 29 18 22Z"
        fill="#7651A8"
      />

      <path
        d="M55 20 L57 8 L65 15 L73 9 L77 23 C78 31 69 35 62 31Z"
        fill="#321B50"
      />

      <circle cx="69" cy="23" r="1.5" fill="#FFFFFF" />

      <g className="cat-leg leg-back">
        <path d="M25 31 L23 41" stroke="#321B50" strokeWidth="4" strokeLinecap="round" />
      </g>

      <g className="cat-leg leg-back-second">
        <path d="M34 31 L37 41" stroke="#321B50" strokeWidth="4" strokeLinecap="round" />
      </g>

      <g className="cat-leg leg-front">
        <path d="M52 31 L49 41" stroke="#321B50" strokeWidth="4" strokeLinecap="round" />
      </g>

      <g className="cat-leg leg-front-second">
        <path d="M59 29 L64 39" stroke="#321B50" strokeWidth="4" strokeLinecap="round" />
      </g>
    </svg>
  );
}

function RunningCat() {
  return (
    <svg
      className="library-cat"
      viewBox="0 0 260 155"
      role="img"
      aria-labelledby="library-cat-title library-cat-description"
      xmlns="http://www.w3.org/2000/svg"
    >
      <title id="library-cat-title">Kucing berlari membawa buku</title>
      <desc id="library-cat-description">
        Kucing ungu melompat sambil membawa buku terbuka.
      </desc>

      <g className="library-cat-sparkles" fill="#7651A8">
        <path d="M37 39 41 49 51 53 41 57 37 67 33 57 23 53 33 49Z" />
        <path d="M214 32 217 39 224 42 217 45 214 52 211 45 204 42 211 39Z" />
        <circle cx="72" cy="27" r="2.5" />
        <circle cx="236" cy="76" r="2" />
      </g>

      <ellipse cx="130" cy="126" rx="83" ry="8" fill="#321B50" opacity="0.09" />

      <g className="library-cat-run">
        <path
          d="M67 75 C43 82 40 56 60 47 C69 43 75 49 69 55"
          fill="none"
          stroke="#7651A8"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <path
          d="M68 64 C82 44 117 45 141 58 C154 65 157 84 143 94 L91 100 C74 99 61 84 68 64Z"
          fill="#7651A8"
        />
        <path
          d="M132 58 135 36 151 49 165 36 173 60 C172 76 139 78 132 58Z"
          fill="#321B50"
        />
        <circle cx="153" cy="59" r="2.5" fill="#FFFFFF" />
        <path
          d="M164 70 C173 72 178 76 184 79"
          fill="none"
          stroke="#321B50"
          strokeWidth="5"
          strokeLinecap="round"
        />

        <g className="library-cat-book">
          <path
            d="M181 65 203 59 222 66 222 93 202 86 181 92Z"
            fill="#FFFFFF"
            stroke="#321B50"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path d="M202 63V87" stroke="#7651A8" strokeWidth="2" />
          <path
            d="M186 70 197 67M186 76 197 73M208 68 217 71M208 75 217 78"
            stroke="#CDB5E8"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>

        <g className="library-cat-leg library-cat-leg-back">
          <path
            d="M91 91 75 108 57 107"
            fill="none"
            stroke="#321B50"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
        <g className="library-cat-leg library-cat-leg-back-second">
          <path
            d="M112 94 105 112 88 118"
            fill="none"
            stroke="#321B50"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
        <g className="library-cat-leg library-cat-leg-front">
          <path
            d="M139 87 148 103 165 106"
            fill="none"
            stroke="#321B50"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </g>
    </svg>
  );
}

function BookLoopLibrary({
  books = [],
  shops = [],
  profile,
  catalogReady,
  catalogError,
  onRetry,
  buyerMode = false,
  buyerWishlistIds = [],
  buyerActionBusy = false,
  onBuyerAction,
  onBuyerNavigate,
  selectedBookIdToOpen = '',
  onSelectedBookOpened,
}) {
  const [query, setQuery] = useState('');
  const [year, setYear] = useState('');
  const [genre, setGenre] = useState('');
  const [shopId, setShopId] = useState('');
  const [condition, setCondition] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sortBy, setSortBy] = useState('newest');
  const [selectedBookState, setSelectedBookState] = useState(null);
  const [detailClosing, setDetailClosing] = useState(false);
  const [tabAfterDetailClose, setTabAfterDetailClose] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const years = [...new Set(books.map((book) => Number(book.year)).filter(Number.isInteger))]
    .sort((left, right) => left - right);
  const conditions = [...new Set(books.map((book) => book.condition).filter(Boolean))].sort();
  const currencyFormatter = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  });

  const selectedBookFromBanner = buyerMode && selectedBookIdToOpen
    ? books.find((book) => book.id === selectedBookIdToOpen)
    : null;
  const selectedBook = selectedBookFromBanner || selectedBookState;
  const hasSelectedBook = Boolean(selectedBook);

  useEffect(() => {
    if (!hasSelectedBook) return undefined;

    const body = document.body;
    const documentElement = document.documentElement;
    const scrollY = window.scrollY;
    const scrollbarWidth = window.innerWidth - documentElement.clientWidth;
    const originalBodyStyles = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
      paddingRight: body.style.paddingRight,
    };
    const originalDocumentOverflow = documentElement.style.overflow;
    const currentPaddingRight = Number.parseFloat(window.getComputedStyle(body).paddingRight) || 0;

    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) body.style.paddingRight = `${currentPaddingRight + scrollbarWidth}px`;
    documentElement.style.overflow = 'hidden';

    return () => {
      Object.assign(body.style, originalBodyStyles);
      documentElement.style.overflow = originalDocumentOverflow;
      window.scrollTo(0, scrollY);
    };
  }, [hasSelectedBook]);

  useEffect(() => {
    if (!hasSelectedBook || detailClosing) return undefined;

    function handleDetailEscape(event) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setTabAfterDetailClose('');
      setDetailClosing(true);
    }

    window.addEventListener('keydown', handleDetailEscape);
    return () => window.removeEventListener('keydown', handleDetailEscape);
  }, [detailClosing, hasSelectedBook]);

  function closeBookDetails(nextTab = '') {
    if (detailClosing) return;
    setTabAfterDetailClose(nextTab);
    setDetailClosing(true);
  }

  function finishClosingBookDetails(event) {
    if (event.target !== event.currentTarget || !detailClosing) return;
    setSelectedBookState(null);
    setDetailClosing(false);
    if (selectedBookIdToOpen) onSelectedBookOpened?.();
    if (tabAfterDetailClose) {
      onBuyerNavigate?.(tabAfterDetailClose);
      setTabAfterDetailClose('');
    }
  }

  async function handleDetailBuyerAction(action, book, saved) {
    const result = await onBuyerAction?.(action, book, saved);
    const succeeded = result === true || result?.success === true;
    if (succeeded) closeBookDetails(result?.nextTab || '');
  }

  const publicBooks = sortPublicBooks(books.filter((book) => (
    !book.archived
    && book.isPublic !== false
    && book.status === 'available'
    && Number(book.stock) > 0
  )));
  const sortedBooks = !buyerMode || sortBy === 'newest'
    ? publicBooks
    : [...publicBooks].sort((left, right) => {
      if (sortBy === 'oldest') {
        return (Number(left.year) || 0) - (Number(right.year) || 0)
          || String(left.title || '').localeCompare(String(right.title || ''), 'id-ID');
      }
      if (sortBy === 'price-low') {
        return (Number(left.price) || 0) - (Number(right.price) || 0)
          || String(left.title || '').localeCompare(String(right.title || ''), 'id-ID');
      }
      if (sortBy === 'price-high') {
        return (Number(right.price) || 0) - (Number(left.price) || 0)
          || String(left.title || '').localeCompare(String(right.title || ''), 'id-ID');
      }
      return String(left.title || '').localeCompare(String(right.title || ''), 'id-ID');
    });

  const filteredBooks = sortedBooks.filter((book) => {
    const searchText = `${book.title || ''} ${book.author || ''}`
      .toLowerCase()
      .includes(query.trim().toLowerCase());
    const matchesYear = !year || String(book.year) === year;
    const matchesGenre = !genre || (book.category || book.genre) === genre;
    const matchesShop = !shopId || book.shopId === shopId;
    const matchesCondition = !condition || book.condition === condition;
    const matchesMaxPrice = !maxPrice || Number(book.price) <= Number(maxPrice);

    return searchText
      && matchesYear
      && matchesGenre
      && matchesShop
      && matchesCondition
      && matchesMaxPrice;
  });

  const hasActiveFilters = Boolean(
    query.trim() || year || genre || shopId || condition || maxPrice,
  );
  const pageCount = getPublicCatalogPageCount(filteredBooks.length);
  const visiblePage = Math.min(currentPage, Math.max(pageCount, 1));
  const visibleBooks = getPublicCatalogPage(filteredBooks, visiblePage);

  function resetFilters() {
    setCurrentPage(1);
    setQuery('');
    setYear('');
    setGenre('');
    setShopId('');
    setCondition('');
    setMaxPrice('');
    setSortBy('newest');
  }

  return (
    <section className="library-section" aria-labelledby="library-title">
      <div className="library-intro">
        <div className={buyerMode ? 'library-cat-wrap buyer-library-cat-wrap' : 'library-cat-wrap'}>
          {buyerMode ? (
            <div className="buyer-library-reader-scene">
              <RoleCat type="buyer" pose="reading" className="buyer-library-reading-cat" />
              <div className="buyer-reading-coffee" aria-hidden="true">
                <span className="buyer-coffee-steam" />
                <span className="buyer-coffee-cup" />
                <span className="buyer-coffee-handle" />
              </div>
            </div>
          ) : <RunningCat />}
        </div>
        <p>Temukan cerita, wawasan, dan perspektif baru dari setiap buku yang kamu jelajahi.</p>
        <h2 id="library-title">{buyerMode ? 'Buyer Library' : 'BookLoop Library'}</h2>
      </div>

      <form
        className="library-controls"
        onSubmit={(event) => {
          event.preventDefault();
          setCurrentPage(1);
        }}
      >
        <label className="library-search">
          <span>Cari buku</span>
          <span className="library-search-field">
            {buyerMode ? (
              <RoleCat type="buyer" className="buyer-library-search-cat" aria-hidden="true" />
            ) : (
              <svg
                className="library-search-icon"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <circle cx="10.8" cy="10.8" r="6.8" stroke="currentColor" strokeWidth="1.8" />
                <path d="m16 16 4.2 4.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            )}
            <input
              type="search"
              placeholder="Cari judul atau penulis..."
              value={query}
              onChange={(event) => {
                setCurrentPage(1);
                setQuery(event.target.value);
              }}
            />
          </span>
        </label>

        <button className="library-search-submit" type="submit">Cari</button>

        <div className="library-filter">
          <label>
            <span>Tahun terbit</span>
            <select value={year} onChange={(event) => {
              setCurrentPage(1);
              setYear(event.target.value);
            }}>
              <option value="">Semua tahun</option>
              {years.map((bookYear) => (
                <option key={bookYear} value={bookYear}>
                  {bookYear}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span>{buyerMode ? 'Kategori' : 'Genre'}</span>
            <select value={genre} onChange={(event) => {
              setCurrentPage(1);
              setGenre(event.target.value);
            }}>
              <option value="">Semua genre</option>
              {BOOK_CATEGORIES.map((bookGenre) => (
                <option key={bookGenre} value={bookGenre}>
                  {bookGenre}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span>UMKM</span>
            <select value={shopId} onChange={(event) => {
              setCurrentPage(1);
              setShopId(event.target.value);
            }}>
              <option value="">Semua UMKM</option>
              {shops.map((shop) => (
                <option key={shop.id} value={shop.id}>{shop.name}</option>
              ))}
            </select>
          </label>

          <label>
            <span>Kondisi</span>
            <select value={condition} onChange={(event) => {
              setCurrentPage(1);
              setCondition(event.target.value);
            }}>
              <option value="">Semua kondisi</option>
              {conditions.map((bookCondition) => (
                <option key={bookCondition} value={bookCondition}>{bookCondition}</option>
              ))}
            </select>
          </label>

          {buyerMode && (
            <label>
              <span>Urutkan</span>
              <select value={sortBy} onChange={(event) => {
                setCurrentPage(1);
                setSortBy(event.target.value);
              }}>
                <option value="newest">Tahun terbaru</option>
                <option value="oldest">Tahun terlama</option>
                <option value="title">Judul A–Z</option>
                <option value="price-low">Harga terendah</option>
                <option value="price-high">Harga tertinggi</option>
              </select>
            </label>
          )}

          <div className="library-price-filter">
            <span>Rentang harga</span>
            <label>
              <span className="visually-hidden">Harga maksimum dalam rupiah</span>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder="Masukkan harga maksimum"
                value={maxPrice}
                onChange={(event) => {
                  setCurrentPage(1);
                  setMaxPrice(event.target.value.replace(/\D/g, ''));
                }}
              />
            </label>
          </div>
        </div>

        <button
          className="library-reset"
          type="button"
          onClick={resetFilters}
          disabled={!hasActiveFilters}
        >
          Reset filter
        </button>
      </form>

      {catalogError ? (
        <div className="library-empty-state library-error-state" role="alert">
          <h3>Layanan katalog sementara tidak dapat diakses.</h3>
          <p>{catalogError}</p>
          <button type="button" className="library-reset" onClick={onRetry}>Coba lagi</button>
        </div>
      ) : !catalogReady ? (
        <p className="library-catalog-loading" role="status">Memuat katalog BookLoop…</p>
      ) : filteredBooks.length > 0 ? (
        <>
          <div className="library-book-grid" aria-live="polite">
            {visibleBooks.map((book) => (
              <button
                className="library-book-card"
                type="button"
                key={book.id}
                onClick={() => setSelectedBookState(book)}
              >
                <BookCover book={book} />
                <span>{book.category}</span>
                <h3>{book.title}</h3>
                <p>{book.author} · {book.year}</p>
                <small>{currencyFormatter.format(Number(book.price) || 0)} · Stok {Number(book.stock) || 0}</small>
                <small>Kondisi: {book.condition || 'Belum tersedia'}</small>
                <small>UMKM: {book.business || profile?.name || 'Simpul Aksara'}</small>
                {book.isSimulation && <small className="library-simulation-tag">Data simulasi</small>}
              </button>
            ))}
          </div>
          <div className="library-pagination">
            <p aria-live="polite">
              Menampilkan {(visiblePage - 1) * PUBLIC_CATALOG_PAGE_SIZE + 1}–
              {Math.min(visiblePage * PUBLIC_CATALOG_PAGE_SIZE, filteredBooks.length)} dari {filteredBooks.length} buku
            </p>
            <nav aria-label="Navigasi halaman katalog">
              <button
                type="button"
                aria-label="Halaman sebelumnya"
                onClick={() => setCurrentPage((page) => page - 1)}
                disabled={visiblePage === 1}
              >
                Sebelumnya
              </button>
              {Array.from({ length: pageCount }, (_, index) => {
                const page = index + 1;
                return (
                  <button
                    type="button"
                    key={page}
                    aria-label={`Halaman ${page}`}
                    aria-current={page === visiblePage ? 'page' : undefined}
                    onClick={() => setCurrentPage(page)}
                  >
                    {page}
                  </button>
                );
              })}
              <button
                type="button"
                aria-label="Halaman berikutnya"
                onClick={() => setCurrentPage((page) => page + 1)}
                disabled={visiblePage === pageCount}
              >
                Berikutnya
              </button>
            </nav>
          </div>
        </>
      ) : publicBooks.length === 0 ? (
        <div className="library-empty-state" aria-live="polite">
          <div className="library-empty-icon" aria-hidden="true">
            {buyerMode ? (
              <RoleCat type="buyer" className="buyer-library-empty-cat" />
            ) : (
              <svg viewBox="0 0 64 64" fill="none">
                <path d="M12 19c8-4 16-2 20 2v29c-4-4-12-6-20-2V19Z" fill="#FFFFFF" stroke="#7651A8" strokeWidth="2.5" strokeLinejoin="round" />
                <path d="M52 19c-8-4-16-2-20 2v29c4-4 12-6 20-2V19Z" fill="#F0E8F8" stroke="#7651A8" strokeWidth="2.5" strokeLinejoin="round" />
                <path d="M32 21v29" stroke="#7651A8" strokeWidth="2" />
                <path d="M19 27c4-1 7 0 9 2M19 34c4-1 7 0 9 2M45 27c-4-1-7 0-9 2M45 34c-4-1-7 0-9 2" stroke="#CDB5E8" strokeWidth="2" strokeLinecap="round" />
              </svg>
            )}
          </div>
          <h3>Belum ada buku yang tersedia.</h3>
          <p>Temukan kembali koleksi menarik dari para penjual BookLoop dalam waktu dekat.</p>
        </div>
      ) : (
        <div className="library-empty-state" aria-live="polite">
          <h3>Buku tidak ditemukan.</h3>
          <p>Coba sesuaikan kata kunci atau filter pencarianmu.</p>
        </div>
      )}

      {selectedBook && (
        <div
          className={`library-detail-backdrop${buyerMode ? ' buyer-detail-backdrop' : ''}${detailClosing ? ' is-closing' : ''}`}
          onMouseDown={() => closeBookDetails()}
          onAnimationEnd={finishClosingBookDetails}
        >
          <section
            className="library-detail-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="library-detail-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            {buyerMode ? (
              <button
                type="button"
                className="buyer-detail-back-button"
                onClick={() => closeBookDetails()}
                disabled={detailClosing}
              >
                <span aria-hidden="true">←</span> Kembali
              </button>
            ) : (
              <button type="button" className="library-detail-close" onClick={() => closeBookDetails()} aria-label="Tutup detail">×</button>
            )}
            <BookCover book={selectedBook} className="library-detail-cover" />
            <div>
              {selectedBook.isSimulation && <span className="library-simulation-tag">Data simulasi untuk demo kampus</span>}
              <h2 id="library-detail-title">{selectedBook.title}</h2>
              <p>{selectedBook.description}</p>
              <dl>
                <div><dt>Penulis</dt><dd>{selectedBook.author}</dd></div>
                <div><dt>Kategori</dt><dd>{selectedBook.category}</dd></div>
                <div><dt>Tahun</dt><dd>{selectedBook.year}</dd></div>
                <div><dt>Penerbit</dt><dd>{selectedBook.publisher}</dd></div>
                <div><dt>Asal UMKM</dt><dd>{selectedBook.business || profile?.name || 'Simpul Aksara'}</dd></div>
                  <div><dt>Kondisi</dt><dd>{selectedBook.condition || 'Belum tersedia'}</dd></div>
                  <div><dt>Harga</dt><dd>{currencyFormatter.format(Number(selectedBook.price) || 0)}</dd></div>
                  <div><dt>Stok</dt><dd>{Number(selectedBook.stock) || 0}</dd></div>
              </dl>
              {buyerMode ? (
                <div className="library-history-note">
                  <strong>Riwayat pengguna sebelumnya belum tersedia</strong>
                  <p>Katalog belum mencatat jumlah pengguna sebelumnya atau riwayat pemakaian buku ini.</p>
                </div>
              ) : selectedBook.isSimulation ? (
                <div className="library-history-note">
                  <strong>Riwayat perjalanan: data simulasi</strong>
                  <p>Data kepemilikan dan kondisi pada demo bersifat contoh, belum berupa transaksi blockchain terverifikasi.</p>
                </div>
              ) : (
                <div className="library-history-note">
                  <strong>Riwayat sebelumnya belum tersedia</strong>
                  <p>Buku baru belum memiliki riwayat penggunaan atau perpindahan pemilik.</p>
                </div>
              )}
              {buyerMode && (
                <div className="buyer-book-actions">
                  <button
                    type="button"
                    className="buyer-primary-button"
                    onClick={() => handleDetailBuyerAction('cart', selectedBook)}
                    disabled={buyerActionBusy || detailClosing || Number(selectedBook.stock) < 1}
                  >
                    Tambah ke keranjang
                  </button>
                  <button
                    type="button"
                    className="buyer-secondary-button"
                    onClick={() => handleDetailBuyerAction('buy', selectedBook)}
                    disabled={buyerActionBusy || detailClosing || Number(selectedBook.stock) < 1}
                  >
                    Beli sekarang
                  </button>
                  <button
                    type="button"
                    className="buyer-secondary-button"
                    aria-pressed={buyerWishlistIds.includes(selectedBook.id)}
                    onClick={() => handleDetailBuyerAction(
                      'wishlist',
                      selectedBook,
                      !buyerWishlistIds.includes(selectedBook.id),
                    )}
                    disabled={buyerActionBusy || detailClosing}
                  >
                    {buyerWishlistIds.includes(selectedBook.id) ? 'Hapus dari wishlist' : 'Simpan ke wishlist'}
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

const BUYER_CATEGORY_DESCRIPTIONS = {
  'Seni & Musik': 'Koleksi seni dan musik yang tercatat di katalog.',
  Pendidikan: 'Buku pembelajaran dan pengembangan ilmu.',
  Bisnis: 'Buku usaha, pasar, dan pengelolaan bisnis.',
  Psikologi: 'Buku tentang pikiran dan perilaku manusia.',
  Hukum: 'Buku hukum dan kehidupan bermasyarakat.',
  Sejarah: 'Buku tentang peristiwa dan jejak masa lampau.',
  'Sains & Logika': 'Buku sains, pengamatan, dan penalaran.',
  'Pemahaman Diri & Perspektif Tokoh': 'Buku refleksi diri dan beragam perspektif.',
};

function getBuyerOrderStage(order) {
  if (order.status === 'delivered') return 'arrived';
  if (order.status === 'shipping') return 'shipping';
  return 'packing';
}

function BuyerOrderMascot({ stage }) {
  return (
    <div className={`buyer-status-mascot is-${stage}`} aria-hidden="true">
      <span key={stage} className="buyer-status-cat-frame">
        <RoleCat
          type="buyer"
          pose={stage === 'packing' ? 'packing' : 'default'}
          className="buyer-status-cat"
        />
      </span>
      {stage === 'shipping' ? (
        <div className="buyer-mascot-van">
          <span className="buyer-mascot-van-window" />
          <i />
          <i />
        </div>
      ) : (
        <span className="buyer-mascot-parcel">
          <span />
        </span>
      )}
      {stage === 'packing' && <span className="buyer-mascot-book" />}
    </div>
  );
}

function BuyerBackButton({ onClick }) {
  return (
    <button type="button" className="buyer-back-button" onClick={onClick}>
      <span aria-hidden="true">←</span> Kembali
    </button>
  );
}

function BuyerRemovalPrompt({ title, collection, busy, onCancel, onConfirm }) {
  return (
    <div
      className="buyer-removal-confirmation"
      role="alertdialog"
      aria-modal="false"
      aria-label={`Konfirmasi hapus dari ${collection}`}
    >
      <BuyerChibiIcon type="trash" className="buyer-removal-icon" />
      <div>
        <strong>Hapus buku dari {collection}?</strong>
        <p>{title}</p>
        <small>Buku hanya dihapus dari {collection}; pesanan yang sudah dibuat tidak berubah.</small>
      </div>
      <div className="buyer-removal-actions">
        <button type="button" className="buyer-secondary-button" onClick={onCancel} disabled={busy}>
          Batal
        </button>
        <button type="button" className="buyer-danger-button" onClick={onConfirm} disabled={busy}>
          {busy ? 'Menghapus…' : 'Hapus buku'}
        </button>
      </div>
    </div>
  );
}

// ==============================
// KUCING UNTUK SETIAP PERAN
// ==============================

function ErrorMascot() {
  return (
    <span className="error-mascot" role="img" aria-label="Kucing Polisi Merah">
      <RoleCat type="seller" police />
      <span className="error-mascot-exclamation" aria-hidden="true">!</span>
    </span>
  );
}

function AuthErrorFeedback({ message, attempt }) {
  return (
    <div className="auth-error" role="alert">
      <span className="auth-error-symbol" aria-hidden="true">!</span>
      <p>{message}</p>
      <span className="auth-error-cat" aria-hidden="true">
        <ErrorMascot key={attempt} />
      </span>
    </div>
  );
}

function ManagementLogin({
  onLogin,
  onBack,
  wallet,
  connect,
  signMessage,
  refreshSession,
  sessionError,
}) {
  const [selectedRole, setSelectedRole] = useState('');
  const [loginStage, setLoginStage] = useState('credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [errorAttempt, setErrorAttempt] = useState(0);
  const [walletBusy, setWalletBusy] = useState(false);

  function showError(message) {
    setError(message);
    setErrorAttempt((attempt) => attempt + 1);
  }

  async function handleSubmit(event) {
    event.preventDefault();

    if (selectedRole === 'admin') {
      setWalletBusy(true);
      try {
        const admin = await loginAdminAccount({ email: email.trim(), password });
        if (admin.role !== 'admin' || !admin.email || !admin.expiresAt) {
          throw new Error('Backend tidak mengonfirmasi sesi Admin.');
        }
        onLogin(admin);
      } catch (requestError) {
        showError(requestError.message || 'Login Admin gagal.');
      } finally {
        setWalletBusy(false);
      }
      return;
    }

    setWalletBusy(true);
    try {
      const login = await createSellerWalletLogin(email.trim(), password);
      if (!login.expiresAt) {
        throw new Error('Layanan verifikasi sedang tidak tersedia. Silakan coba lagi.');
      }
      setPassword('');
      setLoginStage('wallet');
      setError('');
    } catch (requestError) {
      showError(requestError.message);
    } finally {
      setWalletBusy(false);
    }
  }

  async function connectSellerWallet() {
    setWalletBusy(true);
    let stage = 'menghubungkan Phantom';
    try {
      const connection = await connect();
      if (!connection.ok) {
        showError(`Gagal ${stage}: ${connection.error}`);
        return;
      }

      stage = 'meminta challenge verifikasi dari server';
      const challenge = await createSellerWalletNonce(connection.address);
      stage = 'meminta tanda tangan pesan di Phantom';
      const signed = await signMessage(challenge.message);
      if (!signed.ok) {
        showError(`Gagal ${stage}: ${signed.error}`);
        return;
      }
      if (signed.publicKey !== connection.address) {
        throw new Error('Verifikasi wallet gagal.');
      }

      stage = 'memverifikasi tanda tangan ke server';
      const verified = await verifySellerWalletSignature({
        nonce: challenge.nonce,
        message: challenge.message,
        publicKey: signed.publicKey,
        signature: signed.signature,
      });
      if (verified.role !== 'seller' || verified.walletAddress !== signed.publicKey) {
        throw new Error('Verifikasi wallet gagal.');
      }
      stage = 'memuat sesi Seller';
      const session = await refreshSession();
      if (
        !session
        || session.role !== 'seller'
        || session.email !== verified.email
        || session.walletAddress !== signed.publicKey
      ) {
        throw new Error('Backend tidak mengonfirmasi sesi wallet. Login belum selesai.');
      }
      onLogin(session);
    } catch (requestError) {
      try {
        await revokeSellerWalletSession();
      } catch (logoutError) {
        console.error('Sesi login yang gagal tidak dapat dibersihkan di backend.', logoutError);
      }
      showError(`Gagal ${stage}: ${requestError?.message || 'Verifikasi wallet gagal.'}`);
    } finally {
      setWalletBusy(false);
    }
  }

  function updateInput(setValue, value) {
    setValue(value);
    setError('');
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <button className="auth-back-button" type="button" onClick={onBack}>
          ← Kembali ke beranda
        </button>

        <div className="auth-logo">Book<span>Loop.</span></div>

        <div className="auth-intro">
          <h1>BookLoop Management</h1>
          <p>{loginStage === 'wallet' ? 'Hubungkan Phantom Wallet untuk melanjutkan.' : 'Pilih portal untuk melanjutkan.'}</p>
        </div>

        {!selectedRole ? (
          <div className="auth-role-options" aria-label="Pilih role Management">
            {[
              { role: 'seller', label: 'Penjual UMKM' },
              { role: 'admin', label: 'Pengelola' },
            ].map(({ role, label }) => (
              <button
                className="auth-role-option"
                key={role}
                type="button"
                onClick={() => setSelectedRole(role)}
              >
                <RoleCat type={role} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="auth-cat-illustration" aria-hidden="true">
              <RoleCat type={selectedRole} />
            </div>

            <div className="auth-selected-role">
              Masuk sebagai {selectedRole === 'admin' ? 'Pengelola' : 'Penjual UMKM'}
            </div>
            <button
              className="auth-role-back-button"
              type="button"
              onClick={() => {
                setSelectedRole('');
                setLoginStage('credentials');
                setError('');
                setPassword('');
              }}
              disabled={walletBusy}
            >
              ← Pilih role lain
            </button>

            {loginStage === 'credentials' ? (
              <form onSubmit={handleSubmit}>
                <div className="auth-field">
                  <label htmlFor="management-email">Email</label>
                  <input
                    id="management-email"
                    type="email"
                    placeholder="Masukkan email"
                    value={email}
                    onChange={(event) => updateInput(setEmail, event.target.value)}
                    required
                  />
                </div>

                {sessionError && <p className="seller-wallet-error" role="alert">{sessionError}</p>}

                <div className="auth-field">
                  <label htmlFor="management-password">Password</label>
                  <input
                    id="management-password"
                    type="password"
                    placeholder="Masukkan password"
                    value={password}
                    onChange={(event) => updateInput(setPassword, event.target.value)}
                    required
                  />
                </div>

                <button type="submit" className="primary-button" disabled={walletBusy}>
                  {walletBusy ? 'Memeriksa kredensial...' : 'Lanjutkan'}
                </button>
              </form>
            ) : (
              <section className="auth-wallet-verification" aria-label="Verifikasi Phantom Wallet">
                <h2>Verifikasi Wallet Phantom</h2>
                <p>Hubungkan dan setujui tanda tangan pesan di ekstensi Phantom untuk memverifikasi login sebelum masuk ke dashboard.</p>
                <button
                  type="button"
                  className="primary-button"
                  onClick={connectSellerWallet}
                  disabled={walletBusy || wallet.status === 'connecting'}
                >
                  {walletBusy
                    ? (wallet.status === 'connecting' ? 'Menghubungkan Phantom...' : 'Memverifikasi login...')
                    : 'Login dengan Phantom'}
                </button>
                {wallet.error.includes('belum ditemukan') && (
                  <a href="https://phantom.app/download" target="_blank" rel="noreferrer">
                    Instal Phantom dari situs resminya
                  </a>
                )}
              </section>
            )}

            {error && <AuthErrorFeedback message={error} attempt={errorAttempt} />}
          </>
        )}
      </div>
    </div>
  );
}

function BuyerLogin({ onBack, onLogin, sessionError = '' }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [registering, setRegistering] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState('');
  const [noticeAttempt, setNoticeAttempt] = useState(0);

  function updateInput(setValue, value) {
    setValue(value);
    setNotice('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setNotice('');
    try {
      const user = registering
        ? await registerBuyerAccount({ displayName, email, password })
        : await loginBuyerAccount({ email, password });
      setPassword('');
      onLogin(user);
    } catch (error) {
      setNotice(error.message || 'Login Pembeli tidak dapat diproses.');
      setNoticeAttempt((attempt) => attempt + 1);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page buyer-auth-page">
      <div className="auth-card">
        <button className="auth-back-button" type="button" onClick={onBack}>
          ← Kembali ke beranda
        </button>

        <div className="auth-logo">Book<span>Loop.</span></div>

        <div className="auth-cat-illustration" aria-hidden="true">
          <RoleCat type="buyer" />
        </div>

        <div className="auth-intro">
          <h1>BookLoop Buyer</h1>
          <p>{registering ? 'Buat akun untuk mulai mengelola buku dan pesananmu.' : 'Masuk untuk menjelajahi buku dan koleksimu.'}</p>
        </div>

        <form onSubmit={handleSubmit}>
          {registering && (
            <div className="auth-field">
              <label htmlFor="buyer-name">Nama</label>
              <input
                id="buyer-name"
                type="text"
                autoComplete="name"
                placeholder="Masukkan nama"
                value={displayName}
                onChange={(event) => updateInput(setDisplayName, event.target.value)}
                minLength={2}
                maxLength={80}
                required
              />
            </div>
          )}
          <div className="auth-field">
            <label htmlFor="buyer-email">Email</label>
            <input
              id="buyer-email"
              type="email"
              autoComplete="email"
              placeholder="Masukkan email"
              value={email}
              onChange={(event) => updateInput(setEmail, event.target.value)}
              required
            />
          </div>

          <div className="auth-field">
            <label htmlFor="buyer-password">Password</label>
            <input
              id="buyer-password"
              type="password"
              autoComplete={registering ? 'new-password' : 'current-password'}
              placeholder="Masukkan password"
              value={password}
              onChange={(event) => updateInput(setPassword, event.target.value)}
              minLength={registering ? 8 : undefined}
              maxLength={128}
              required
            />
          </div>

          <button type="submit" className="primary-button" disabled={submitting}>
            {submitting ? 'Memproses...' : registering ? 'Buat akun' : 'Masuk'}
          </button>
        </form>

        <p className="buyer-auth-switch">
          {registering ? 'Sudah punya akun?' : 'Belum punya akun?'}{' '}
          <button
            type="button"
            onClick={() => {
              setRegistering((current) => !current);
              setPassword('');
              setNotice('');
            }}
            disabled={submitting}
          >
            {registering ? 'Masuk' : 'Daftar'}
          </button>
        </p>
        {sessionError && <p className="buyer-session-notice" role="status">{sessionError}</p>}
        {notice && <AuthErrorFeedback message={notice} attempt={noticeAttempt} />}
      </div>
    </div>
  );
}

const PAGE_PATHS = {
  home: appPath('/', import.meta.env.BASE_URL),
  library: appPath('/library', import.meta.env.BASE_URL),
  'buyer-login': appPath('/buyer/login', import.meta.env.BASE_URL),
  'buyer-dashboard': appPath('/buyer/dashboard', import.meta.env.BASE_URL),
  'management-login': appPath('/management', import.meta.env.BASE_URL),
  'admin-dashboard': appPath('/management/admin', import.meta.env.BASE_URL),
  'seller-dashboard': appPath('/management/seller', import.meta.env.BASE_URL),
};

function pageFromPath(pathname) {
  const normalizedPath = stripBasePath(pathname, import.meta.env.BASE_URL)
    .replace(/\/+$/, '') || '/';
  if (/^\/book\/[^/]+$/.test(normalizedPath)) return 'public-book';
  return Object.keys(PAGE_PATHS).find((page) => PAGE_PATHS[page] === normalizedPath) || 'home';
}

function digitalIdFromPath(pathname) {
  const encodedId = pathname.split('/').pop() || '';
  try {
    return decodeURIComponent(encodedId);
  } catch {
    return '';
  }
}

function BuyerDashboard({
  user,
  guest = false,
  books,
  shops,
  catalogReady,
  catalogError,
  onCatalogRefresh,
  onLogout,
}) {
  const { wallet, connect, signAndSendTransaction } = usePhantomWallet();
  const [activeTab, setActiveTab] = useState('home');
  const [cartSelectionIds, setCartSelectionIds] = useState(null);
  const [removingCartBookId, setRemovingCartBookId] = useState('');
  const [removingWishlistBookId, setRemovingWishlistBookId] = useState('');
  const [pendingRemoval, setPendingRemoval] = useState(null);
  const [profileForm, setProfileForm] = useState({});
  const [toast, setToast] = useState(null);
  const [dashboard, setDashboard] = useState(() => guest
    ? {
      profile: { displayName: 'Pembeli Tamu', phone: '', address: '' },
      cart: [],
      orders: [],
    }
    : null);
  const [guestCart, setGuestCart] = useState([]);
  const [loading, setLoading] = useState(() => guest ? false : true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [orderRefreshError, setOrderRefreshError] = useState('');
  const [checkoutForm, setCheckoutForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [carouselIndex, setCarouselIndex] = useState(0);
  const [recommendationCategory, setRecommendationCategory] = useState('');
  const [featuredBookIdToOpen, setFeaturedBookIdToOpen] = useState('');
  const tabHistoryRef = useRef(['home']);
  const toastIdRef = useRef(0);

  function navigateToTab(tab, { replaceCurrent = false } = {}) {
    if (tab === activeTab) return;
    const history = tabHistoryRef.current;
    if (activeTab === 'orders' && tab !== 'orders') setOrderRefreshError('');
    setPendingRemoval(null);
    tabHistoryRef.current = replaceCurrent
      ? [...history.slice(0, Math.max(0, history.length - 1)), tab]
      : [...history, tab];
    setActiveTab(tab);
  }

  function navigateBack() {
    const history = tabHistoryRef.current;
    setPendingRemoval(null);
    if (history.length < 2) {
      tabHistoryRef.current = ['home'];
      setActiveTab('home');
      return;
    }
    tabHistoryRef.current = history.slice(0, -1);
    setActiveTab(tabHistoryRef.current[tabHistoryRef.current.length - 1]);
  }

  function showToast(message, type = 'check') {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, message, type });
  }

  const availableBooks = sortPublicBooks(books.filter((book) => (
    book.status === 'available' && Number(book.stock) > 0 && !book.archived
  )));
  const carouselBooks = availableBooks.slice(0, 4);
  const recommendedBooks = availableBooks.filter((book) => (
    !recommendationCategory || book.category === recommendationCategory
  ));
  const clearFeaturedBookToOpen = useCallback(() => setFeaturedBookIdToOpen(''), []);
  const purchasedBooks = [];
  for (const order of dashboard?.orders || []) {
    if (order.status !== 'delivered') continue;
    for (const item of order.items || []) {
      purchasedBooks.push({
        ...item,
        order,
        purchaseKey: `${order.order_id}:${item.orderItemId || item.bookId}`,
      });
    }
  }
  const purchasedBookCount = purchasedBooks.reduce(
    (total, book) => total + (Number(book.quantity) || 1),
    0,
  );

  useEffect(() => {
    if (carouselBooks.length < 2) return undefined;
    const timer = window.setInterval(() => {
      setCarouselIndex((index) => (index + 1) % carouselBooks.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [carouselBooks.length]);

  const reloadDashboard = useCallback(async () => {
    if (guest) {
      const data = {
        profile: { displayName: 'Pembeli Tamu', phone: '', address: '' },
        cart: guestCart,
        orders: [],
      };
      setDashboard(data);
      setLoading(false);
      return data;
    }
    try {
      const data = await getBuyerDashboard();
      if (!data || !data.profile || !Array.isArray(data.cart) || !Array.isArray(data.orders)) {
        throw new Error('Backend mengembalikan format dashboard Pembeli yang tidak valid.');
      }
      setDashboard(data);
      setLoadError('');
      return data;
    } catch (error) {
      setLoadError(error.message || 'Data dashboard Pembeli tidak dapat dimuat.');
      throw error;
    } finally {
      setLoading(false);
    }
  }, [guest, guestCart]);

  useEffect(() => {
    let cancelled = false;
    if (guest) return () => { cancelled = true; };
    getBuyerDashboard()
      .then((data) => {
        if (cancelled) return;
        if (!data || !data.profile || !Array.isArray(data.cart) || !Array.isArray(data.orders)) {
          throw new Error('Backend mengembalikan format dashboard Pembeli yang tidak valid.');
        }
        setDashboard(data);
        setLoadError('');
      })
      .catch((error) => {
        if (!cancelled) setLoadError(error.message || 'Data dashboard Pembeli tidak dapat dimuat.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [guest]);

  useEffect(() => {
    if (activeTab !== 'orders') return undefined;
    let cancelled = false;
    let requestPending = false;
    const refreshOrders = async () => {
      if (requestPending) return;
      requestPending = true;
      try {
        const data = await getBuyerDashboard();
        if (!data || !data.profile || !Array.isArray(data.cart) || !Array.isArray(data.orders)) {
          throw new Error('Backend mengembalikan format riwayat pesanan yang tidak valid.');
        }
        if (!cancelled) {
          setDashboard(data);
          setOrderRefreshError('');
        }
      } catch (error) {
        if (!cancelled) {
          setOrderRefreshError(error.message || 'Status pesanan terbaru tidak dapat dimuat.');
        }
      } finally {
        requestPending = false;
      }
    };
    refreshOrders();
    const timer = window.setInterval(refreshOrders, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeTab]);

  async function runAction(
    action,
    successMessage,
    { showToastOnSuccess = true, toastType = 'check', afterAction } = {},
  ) {
    setSaving(true);
    setActionError('');
    try {
      await action();
      if (afterAction) await afterAction();
      await reloadDashboard();
      if (showToastOnSuccess) showToast(successMessage, toastType);
      return true;
    } catch (error) {
      const message = error.message || 'Perubahan tidak dapat disimpan.';
      setActionError(message);
      showToast(message, 'alert');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function logoutFromDashboard() {
    setLogoutBusy(true);
    setLogoutError('');
    try {
      await onLogout();
    } catch (error) {
      setLogoutError(error.message || 'Logout gagal. Coba kembali.');
    } finally {
      setLogoutBusy(false);
    }
  }

  async function handleBookAction(action, book, saved) {
    if (action === 'cart') {
      if (guest) {
        setGuestCart((current) => {
          const existing = current.find((item) => item.bookId === book.id);
          const next = existing
            ? current.map((item) => item.bookId === book.id ? { ...item, quantity: item.quantity + 1 } : item)
            : [...current, { bookId: book.id, book, quantity: 1 }];
          setDashboard((currentDashboard) => ({
            ...currentDashboard,
            cart: next,
          }));
          return next;
        });
        showToast('Buku berhasil ditambahkan ke Keranjang.', 'cart');
        return true;
      }
      const message = 'Buku berhasil ditambahkan ke Keranjang.';
      const succeeded = await runAction(
        () => addBuyerCartItem(book.id, 1),
        message,
        { showToastOnSuccess: false },
      );
      if (succeeded) {
        setCartSelectionIds((current) => (
          current === null || current.includes(book.id) ? current : [...current, book.id]
        ));
        showToast(message, 'cart');
      }
      return succeeded;
    }
    if (action === 'buy') {
      if (guest) {
        setGuestCart((current) => {
          const existing = current.find((item) => item.bookId === book.id);
          const next = existing
            ? current.map((item) => item.bookId === book.id ? { ...item, quantity: item.quantity + 1 } : item)
            : [...current, { bookId: book.id, book, quantity: 1 }];
          setDashboard((currentDashboard) => ({
            ...currentDashboard,
            cart: next,
          }));
          return next;
        });
        navigateToTab('cart');
        showToast('Buku berhasil ditambahkan ke Keranjang.', 'cart');
        return true;
      }
      const succeeded = await runAction(
        () => addBuyerCartItem(book.id, 1),
        'Buku berhasil ditambahkan ke Keranjang.',
        { showToastOnSuccess: false },
      );
      if (succeeded) {
        setCartSelectionIds((current) => (
          current === null || current.includes(book.id) ? current : [...current, book.id]
        ));
        showToast('Buku berhasil ditambahkan ke Keranjang.', 'cart');
      }
      return succeeded ? { success: true, nextTab: 'cart' } : false;
    }
    const message = saved ? 'Buku ditambahkan ke Favorit.' : 'Buku dihapus dari Favorit.';
    const animateWishlistRemoval = !saved && activeTab === 'wishlist';
    const succeeded = await runAction(
      () => setBuyerWishlist(book.id, saved),
      message,
      {
        showToastOnSuccess: false,
        afterAction: animateWishlistRemoval
          ? () => {
            setRemovingWishlistBookId(book.id);
            return new Promise((resolve) => window.setTimeout(resolve, 220));
          }
          : undefined,
      },
    );
    if (succeeded) showToast(message, saved ? 'favorite' : 'trash');
    if (animateWishlistRemoval) setRemovingWishlistBookId('');
    return succeeded;
  }

  function toggleCartSelection(bookId) {
    const allBookIds = (dashboard?.cart || []).map((item) => item.bookId);
    setCartSelectionIds((current) => {
      const selectedIds = current ?? allBookIds;
      return selectedIds.includes(bookId)
        ? selectedIds.filter((id) => id !== bookId)
        : [...selectedIds, bookId];
    });
  }

  async function removeCartBook(bookId) {
    if (guest) {
      setGuestCart((current) => {
        const next = current.filter((item) => item.bookId !== bookId);
        setDashboard((currentDashboard) => ({
          ...currentDashboard,
          cart: next,
        }));
        return next;
      });
      showToast('Buku dihapus dari keranjang.', 'trash');
      return true;
    }
    const succeeded = await runAction(
      () => removeBuyerCartItem(bookId),
      'Buku dihapus dari keranjang.',
      {
        toastType: 'trash',
        afterAction: () => {
          setRemovingCartBookId(bookId);
          return new Promise((resolve) => window.setTimeout(resolve, 220));
        },
      },
    );
    if (succeeded) {
      setCartSelectionIds((current) => (
        current === null ? null : current.filter((id) => id !== bookId)
      ));
    }
    setRemovingCartBookId('');
    return succeeded;
  }

  const wishlistIds = (dashboard?.wishlist || []).map((entry) => entry.bookId);
  const selectedCartItems = (dashboard?.cart || []).filter(({ bookId }) => (
    cartSelectionIds === null || cartSelectionIds.includes(bookId)
  ));
  const selectedCartTotal = selectedCartItems.reduce((total, entry) => (
    total + (Number(entry.book?.price) || 0) * entry.quantity
  ), 0);
  const formatter = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  });
  const tabItems = [
    { id: 'home', label: 'Beranda', iconType: 'home' },
    { id: 'library', label: 'Buyer Library', iconType: 'books' },
  ];

  return (
    <div className="buyer-dashboard">
      <header className="buyer-dashboard-header">
        <button className="buyer-dashboard-logo" type="button" onClick={() => navigateToTab('home')}>
          Book<span>Loop.</span>
        </button>
        <nav className="buyer-primary-navigation" aria-label="Navigasi Pembeli">
          {tabItems.map((item) => {
            const active = item.id === 'library' ? activeTab === 'library' : activeTab !== 'library';
            return (
              <button
                type="button"
                key={item.id}
                className={active ? 'active' : ''}
                aria-current={active ? 'page' : undefined}
                onClick={() => navigateToTab(item.id)}
              >
                <BuyerChibiIcon type={item.iconType} className="buyer-nav-icon" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="buyer-header-actions">
          <button type="button" className="buyer-cart-link" onClick={() => navigateToTab('cart')}>
            <BuyerChibiIcon type="cart" className="buyer-cart-icon" />
            <span>Keranjang</span>
            <strong>{dashboard?.cart.reduce((count, item) => count + item.quantity, 0) || 0}</strong>
          </button>
          <div className="buyer-profile-menu-wrap">
            <button
              type="button"
              className="buyer-profile-trigger"
              aria-expanded={profileMenuOpen}
              aria-haspopup="menu"
              onClick={() => setProfileMenuOpen((open) => !open)}
            >
              <BuyerAvatar name={dashboard?.profile.displayName || user?.displayName || 'Pembeli Tamu'} className="buyer-profile-avatar" />
              <span>{dashboard?.profile.displayName || user?.displayName || 'Pembeli Tamu'}</span>
            </button>
            {profileMenuOpen && (
              <div className="buyer-profile-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => {
                  navigateToTab('profile');
                  setProfileMenuOpen(false);
                }}>Profil akun</button>
                <button
                  type="button"
                  role="menuitem"
                  className="buyer-logout-button"
                  onClick={logoutFromDashboard}
                  disabled={logoutBusy}
                >{logoutBusy ? 'Keluar…' : 'Keluar'}</button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="buyer-dashboard-main">
        {activeTab === 'home' && (
          <section className="buyer-release-carousel" aria-label="Rilisan terbaru dari katalog">
            <div className="buyer-carousel-window">
              {catalogError ? (
                <p className="buyer-carousel-message">{catalogError}</p>
              ) : !catalogReady || carouselBooks.length === 0 ? (
                <p className="buyer-carousel-message" role="status">Memuat pilihan buku dari katalog…</p>
              ) : (
                <div
                  className="buyer-carousel-track"
                  style={{ transform: `translateX(-${carouselIndex * 25}%)` }}
                >
                  {carouselBooks.map((book, index) => (
                    <article
                      className="buyer-carousel-slide"
                      key={book.id}
                      aria-label={`Buku ${index + 1} dari ${carouselBooks.length}`}
                    >
                      <div className="buyer-carousel-copy">
                        <span className="buyer-eyebrow">PILIHAN KATALOG BOOKLOOP</span>
                        <p>{book.category} · {book.year}</p>
                        <h2>{book.title}</h2>
                        <p className="buyer-carousel-description">{book.description}</p>
                        <span>{book.author} · {book.business}</span>
                        <button
                          type="button"
                          className="buyer-primary-button"
                          onClick={() => {
                            setFeaturedBookIdToOpen(book.id);
                            navigateToTab('library');
                          }}
                        >
                          Lihat Buku
                        </button>
                      </div>
                      <BookCover book={book} className="buyer-carousel-cover" />
                    </article>
                  ))}
                </div>
              )}
            </div>
            {carouselBooks.length > 1 && (
              <div className="buyer-carousel-controls">
                <button
                  type="button"
                  aria-label="Buku sebelumnya"
                  onClick={() => setCarouselIndex((index) => (index - 1 + carouselBooks.length) % carouselBooks.length)}
                >‹</button>
                <div aria-label={`Buku ${carouselIndex + 1} dari ${carouselBooks.length}`}>
                  {carouselBooks.map((book, index) => (
                    <button
                      type="button"
                      key={book.id}
                      aria-label={`Tampilkan ${book.title}`}
                      aria-current={index === carouselIndex ? 'true' : undefined}
                      onClick={() => setCarouselIndex(index)}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  aria-label="Buku berikutnya"
                  onClick={() => setCarouselIndex((index) => (index + 1) % carouselBooks.length)}
                >›</button>
              </div>
            )}
          </section>
        )}

        {activeTab === 'home' && (
          <section className="buyer-dashboard-greeting">
            <div>
              <span className="buyer-eyebrow">RUANG PEMBACA BOOKLOOP</span>
              <h1>Halo, {dashboard?.profile.displayName || user?.displayName || 'Pembeli Tamu'}!</h1>
              <p>Temukan bacaan baru, simpan buku favorit, dan pantau pesananmu.</p>
            </div>
            <RoleCat type="buyer" />
          </section>
        )}

        {actionError && <p className="buyer-feedback is-error" role="alert">{actionError}</p>}
        {logoutError && <p className="buyer-feedback is-error" role="alert">{logoutError}</p>}
        {loadError && (
          <div className="buyer-feedback is-error" role="alert">
            <span>{loadError}</span>
            <button type="button" onClick={() => {
              setLoading(true);
              reloadDashboard().catch(() => {});
            }}>Coba lagi</button>
          </div>
        )}

        {loading ? (
          <p className="buyer-dashboard-loading" role="status">Memuat dashboard Pembeli…</p>
        ) : dashboard && (
          <div className="buyer-dashboard-content">
            {activeTab === 'home' && (
              <section className="buyer-home-panel">
                <div className="buyer-section-heading">
                  <div><span className="buyer-eyebrow">PILIHAN BERDASARKAN MINAT</span><h2>Buku yang Mungkin Kamu Suka</h2></div>
                  <button type="button" onClick={() => navigateToTab('library')}>Buka Buyer Library</button>
                </div>
                <label className="buyer-category-picker">
                  <span>Kategori rekomendasi</span>
                  <select
                    value={recommendationCategory}
                    onChange={(event) => setRecommendationCategory(event.target.value)}
                  >
                    <option value="">Semua Kategori</option>
                    {BOOK_CATEGORIES.map((category) => (
                      <option key={category} value={category}>{category}</option>
                    ))}
                  </select>
                </label>
                <p className="buyer-category-description">
                  {recommendationCategory
                    ? BUYER_CATEGORY_DESCRIPTIONS[recommendationCategory]
                    : 'Menampilkan pilihan dari semua kategori yang tercatat di katalog.'}
                </p>
                {catalogError ? (
                  <p className="buyer-feedback is-error" role="alert">{catalogError}</p>
                ) : !catalogReady ? (
                  <p className="buyer-dashboard-loading" role="status">Memuat katalog…</p>
                ) : recommendedBooks.length ? (
                  <div className="buyer-featured-grid">
                    {recommendedBooks.slice(0, 4).map((book) => (
                      <article key={book.id} className="buyer-featured-card">
                        <BookCover book={book} />
                        <strong>{book.title}</strong>
                        <span>{book.author} · {book.business}</span>
                        <small>{formatter.format(Number(book.price) || 0)}</small>
                        <button
                          type="button"
                          className="buyer-primary-button"
                          disabled={saving}
                          onClick={() => handleBookAction('cart', book)}
                        >Tambah ke keranjang</button>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="buyer-empty-state">Belum ada buku tersedia untuk kategori ini.</p>
                )}
                <div className="buyer-section-heading buyer-activity-heading">
                  <div><span className="buyer-eyebrow">AKTIVITASMU</span><h2>Akses cepat</h2></div>
                </div>
                <div className="buyer-activity-grid">
                  <button type="button" className="buyer-activity-card" onClick={() => navigateToTab('wishlist')}>
                    <BuyerChibiIcon type="favorite" className="buyer-activity-cat buyer-activity-cat-wishlist" />
                    <span><strong>Buku favorit</strong><small>{dashboard.wishlist.length} buku disimpan</small></span>
                  </button>
                  <button type="button" className="buyer-activity-card" onClick={() => navigateToTab('purchased')}>
                    <BuyerChibiIcon type="books" className="buyer-activity-cat buyer-activity-cat-purchased" />
                    <span><strong>Buku yang pernah dibeli</strong><small>{purchasedBookCount} buku tercatat</small></span>
                  </button>
                  <button type="button" className="buyer-activity-card" onClick={() => navigateToTab('orders')}>
                    <BuyerChibiIcon type="parcel" className="buyer-activity-cat buyer-activity-cat-orders" />
                    <span><strong>Pesanan saya</strong><small>{dashboard.orders.length} pesanan</small></span>
                  </button>
                </div>
              </section>
            )}

            <div className="buyer-tab-panel" hidden={activeTab !== 'library'}>
              <BookLoopLibrary
                books={books}
                shops={shops}
                profile={null}
                catalogReady={catalogReady}
                catalogError={catalogError}
                onRetry={() => {}}
                buyerMode
                buyerWishlistIds={wishlistIds}
                buyerActionBusy={saving}
                onBuyerAction={handleBookAction}
                onBuyerNavigate={navigateToTab}
                selectedBookIdToOpen={featuredBookIdToOpen}
                onSelectedBookOpened={clearFeaturedBookToOpen}
              />
            </div>

            {activeTab === 'wishlist' && (
              <section className="buyer-section-panel">
                <BuyerBackButton onClick={navigateBack} />
                <div className="buyer-section-heading">
                  <div><span className="buyer-eyebrow">KOLEKSI PRIBADI</span><h2>Wishlist</h2></div>
                  <span>{dashboard.wishlist.length} buku</span>
                </div>
                {dashboard.wishlist.length ? (
                  <div className="buyer-saved-grid">
                    {dashboard.wishlist.map(({ bookId, book }) => (
                      <article
                        className={`buyer-saved-card${removingWishlistBookId === bookId ? ' is-removing' : ''}`}
                        key={bookId}
                      >
                        {book ? <BookCover book={book} /> : <div className="buyer-cover-unavailable">Buku tidak tersedia</div>}
                        <div className="buyer-saved-details">
                          <strong>{book?.title || bookId}</strong>
                          <span>{book?.business || 'Katalog BookLoop'}</span>
                          <small>{book ? formatter.format(Number(book.price) || 0) : 'Data buku tidak tersedia'}</small>
                          <div>
                            <button
                              type="button"
                              className="buyer-primary-button"
                              disabled={!book || Number(book.stock) < 1 || saving}
                              onClick={() => book && handleBookAction('cart', book)}
                            >Tambah ke keranjang</button>
                            <button
                              type="button"
                              className="buyer-secondary-button"
                              disabled={saving}
                              onClick={() => setPendingRemoval({ bookId, title: book?.title || bookId, collection: 'favorit' })}
                            >Hapus</button>
                          </div>
                        </div>
                        {pendingRemoval?.bookId === bookId && pendingRemoval.collection === 'favorit' && (
                          <BuyerRemovalPrompt
                            title={pendingRemoval.title}
                            collection="favorit"
                            busy={saving}
                            onCancel={() => setPendingRemoval(null)}
                            onConfirm={async () => {
                              const succeeded = await handleBookAction('wishlist', { id: bookId }, false);
                              if (succeeded) setPendingRemoval(null);
                            }}
                          />
                        )}
                      </article>
                    ))}
                  </div>
                ) : <p className="buyer-empty-state">Belum ada buku di wishlist. Simpan buku dari Library untuk menemukannya kembali.</p>}
              </section>
            )}

            {activeTab === 'cart' && (
              <section className="buyer-section-panel">
                <BuyerBackButton onClick={navigateBack} />
                <div className="buyer-section-heading">
                  <div><span className="buyer-eyebrow">SIAP DIBACA SELANJUTNYA</span><h2>Keranjang</h2></div>
                  <span>{dashboard.cart.length} jenis buku</span>
                </div>
                {dashboard.cart.length ? (
                  <>
                    <div className="buyer-cart-list">
                      {dashboard.cart.map(({ bookId, book, quantity }) => (
                        <article
                          key={bookId}
                          className={`buyer-cart-item${cartSelectionIds === null || cartSelectionIds.includes(bookId) ? ' is-selected' : ''}${removingCartBookId === bookId ? ' is-removing' : ''}`}
                        >
                          <label className="buyer-cart-selection">
                            <input
                              type="checkbox"
                              aria-label={`Pilih ${book?.title || bookId}`}
                              checked={cartSelectionIds === null || cartSelectionIds.includes(bookId)}
                              onChange={() => toggleCartSelection(bookId)}
                              disabled={!book}
                            />
                            <span>Pilih</span>
                          </label>
                          {book ? <BookCover book={book} /> : <div className="buyer-cover-unavailable">Buku tidak tersedia</div>}
                          <div>
                            <strong>{book?.title || bookId}</strong>
                            <span>{book?.author || 'Penulis belum tersedia'}</span>
                            <span>{book?.business || 'Katalog BookLoop'} · Jumlah {quantity}</span>
                            <small>{book?.condition ? `Kondisi: ${book.condition}` : 'Kondisi belum tersedia'}</small>
                            <small className="buyer-cart-price">Harga {book ? formatter.format(Number(book.price) || 0) : 'tidak tersedia'}</small>
                            <small>Subtotal {book ? formatter.format((Number(book.price) || 0) * quantity) : 'tidak tersedia'}</small>
                          </div>
                          <button
                            type="button"
                            className="buyer-secondary-button"
                            disabled={saving}
                            onClick={() => setPendingRemoval({ bookId, title: book?.title || bookId, collection: 'keranjang' })}
                          >Hapus</button>
                          {pendingRemoval?.bookId === bookId && pendingRemoval.collection === 'keranjang' && (
                            <BuyerRemovalPrompt
                              title={pendingRemoval.title}
                              collection="keranjang"
                              busy={saving}
                              onCancel={() => setPendingRemoval(null)}
                              onConfirm={async () => {
                                const succeeded = await removeCartBook(bookId);
                                if (succeeded) setPendingRemoval(null);
                              }}
                            />
                          )}
                        </article>
                      ))}
                    </div>
                    <div className="buyer-cart-summary">
                      <div>
                        <span>{selectedCartItems.length} buku dipilih</span>
                        <strong>Total pilihan {formatter.format(selectedCartTotal)}</strong>
                      </div>
                      {selectedCartItems.length === 0 && (
                        <p className="buyer-cart-selection-hint" role="status">
                          Pilih setidaknya satu buku untuk melanjutkan.
                        </p>
                      )}
                      <button
                        type="button"
                        className="buyer-primary-button"
                        disabled={saving || selectedCartItems.length === 0 || selectedCartItems.some((item) => !item.book)}
                        onClick={() => navigateToTab('checkout')}
                      >
                        Lanjut ke Pemesanan
                      </button>
                    </div>
                  </>
                ) : <p className="buyer-empty-state">Keranjangmu masih kosong. Tambahkan buku dari Library untuk melanjutkan.</p>}
              </section>
            )}

            {activeTab === 'checkout' && (
              <section className="buyer-section-panel buyer-checkout-panel">
                <BuyerBackButton onClick={navigateBack} />
                <div className="buyer-section-heading">
                  <div><span className="buyer-eyebrow">PEMESANAN</span><h2>Periksa dan lengkapi pesanan</h2></div>
                </div>
                {selectedCartItems.length ? (
                  <form
                      className="buyer-checkout-form"
                      onSubmit={async (event) => {
                        event.preventDefault();
                        const profile = dashboard.profile;
                        if (guest) {
                          if (!wallet.address) {
                            showToast('Hubungkan Phantom sebelum konfirmasi pembelian.', 'warning');
                            return;
                          }
                          const shipping = {
                            recipientName: checkoutForm.recipientName ?? '',
                            recipientPhone: checkoutForm.recipientPhone ?? '',
                            shippingAddress: checkoutForm.shippingAddress ?? '',
                            shippingCity: checkoutForm.shippingCity ?? '',
                            shippingDistrict: checkoutForm.shippingDistrict ?? '',
                            shippingPostalCode: checkoutForm.shippingPostalCode ?? '',
                            orderNote: checkoutForm.orderNote ?? '',
                          };
                          try {
                            setSaving(true);
                            const quote = await createGuestCheckoutQuote({
                              ...shipping,
                              walletAddress: wallet.address,
                              items: selectedCartItems.map((item) => ({
                                bookId: item.bookId,
                                quantity: item.quantity,
                              })),
                            });
                            const idempotencyKey = globalThis.crypto.randomUUID().replaceAll('-', '');
                            const prepared = await prepareGuestCheckout({ quote, idempotencyKey });
                            const network = quote.network === 'mainnet' || quote.network === 'mainnet-beta'
                              ? 'mainnet-beta'
                              : quote.network === 'testnet'
                                ? 'testnet'
                                : 'devnet';
                            const connection = new Connection(
                              network === 'mainnet-beta'
                                ? 'https://api.mainnet-beta.solana.com'
                                : 'https://api.devnet.solana.com',
                              'confirmed',
                            );
                            const transaction = new Transaction();
                            transaction.feePayer = new PublicKey(wallet.address);
                            const blockhash = await connection.getLatestBlockhash('confirmed');
                            transaction.recentBlockhash = blockhash.blockhash;
                            transaction.lastValidBlockHeight = blockhash.lastValidBlockHeight;
                            transaction.add(SystemProgram.transfer({
                              fromPubkey: new PublicKey(wallet.address),
                              toPubkey: new PublicKey(quote.walletRecipient),
                              lamports: prepared.lamports,
                            }));
                            if (prepared.memo) {
                              transaction.add(new TransactionInstruction({
                                keys: [],
                                programId: new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'),
                                data: new TextEncoder().encode(prepared.memo),
                              }));
                            }
                            const sent = await signAndSendTransaction(transaction);
                            if (!sent.ok) {
                              showToast(sent.cancelled ? 'Konfirmasi transaksi dibatalkan.' : sent.error, 'warning');
                              return;
                            }
                            const confirmed = await confirmGuestCheckout({
                              orderId: prepared.orderId,
                              trackingToken: prepared.trackingToken,
                              signature: sent.signature,
                            });
                            setGuestCart([]);
                            setCheckoutForm({});
                            showToast(
                              confirmed.paymentStatus === 'Confirmed'
                                ? 'Pembayaran terverifikasi. Pesanan dikirim ke Seller.'
                                : 'Transaksi dikirim dan menunggu konfirmasi jaringan.',
                              'parcel',
                            );
                            navigateToTab('orders', { replaceCurrent: true });
                            setDashboard((current) => ({
                              ...current,
                              orders: [{
                                order_id: prepared.orderId,
                                createdAt: new Date().toISOString(),
                                status: 'pending',
                                statusLabel: 'Menunggu konfirmasi Seller',
                                payment_status: confirmed.paymentStatus,
                                total: quote.total,
                                items: quote.items,
                                recipient_name: shipping.recipientName,
                                shipping_address: shipping.shippingAddress,
                                shipping_city: shipping.shippingCity,
                                shipping_district: shipping.shippingDistrict,
                                shipping_postal_code: shipping.shippingPostalCode,
                                order_note: shipping.orderNote,
                                trackingToken: prepared.trackingToken,
                              }],
                            }));
                          } catch (error) {
                            showToast(error.message || 'Pembelian Phantom gagal diproses.', 'warning');
                          } finally {
                            setSaving(false);
                          }
                          return;
                        }
                        const succeeded = await runAction(async () => {
                          await checkoutBuyerOrder({
                            bookIds: selectedCartItems.map((item) => item.bookId),
                            recipientName: checkoutForm.recipientName ?? profile.displayName,
                            recipientPhone: checkoutForm.recipientPhone ?? profile.phone,
                            shippingAddress: checkoutForm.shippingAddress ?? profile.address,
                            shippingCity: checkoutForm.shippingCity ?? '',
                            shippingDistrict: checkoutForm.shippingDistrict ?? '',
                            shippingPostalCode: checkoutForm.shippingPostalCode ?? '',
                            orderNote: checkoutForm.orderNote ?? '',
                            paymentMethod: 'simulasi',
                          });
                          onCatalogRefresh();
                        }, 'Pesanan simulasi berhasil dibuat.', { toastType: 'parcel' });
                        if (succeeded) {
                          setCheckoutForm({});
                          navigateToTab('orders', { replaceCurrent: true });
                        }
                      }}
                    >
                      <h3>Informasi pengiriman</h3>
                      <div className="buyer-checkout-review">
                        <strong>Ringkasan pesanan</strong>
                        {selectedCartItems.map(({ bookId, book, quantity }) => (
                          <div key={bookId}>
                            <span>{book?.title || bookId} × {quantity}</span>
                            <span>{formatter.format((Number(book?.price) || 0) * quantity)}</span>
                          </div>
                        ))}
                        <div className="buyer-checkout-total"><span>Total</span><strong>{formatter.format(selectedCartTotal)}</strong></div>
                      </div>
                      <label>Nama penerima
                        <input
                          value={checkoutForm.recipientName ?? dashboard.profile.displayName}
                          onChange={(event) => setCheckoutForm((current) => ({ ...current, recipientName: event.target.value }))}
                          required
                          minLength={2}
                          maxLength={80}
                        />
                      </label>
                      <label>Nomor telepon
                        <input
                          type="tel"
                          value={checkoutForm.recipientPhone ?? dashboard.profile.phone}
                          onChange={(event) => setCheckoutForm((current) => ({ ...current, recipientPhone: event.target.value }))}
                          required
                          minLength={6}
                          maxLength={32}
                        />
                      </label>
                      <label>Alamat lengkap
                        <textarea
                          value={checkoutForm.shippingAddress ?? dashboard.profile.address}
                          onChange={(event) => setCheckoutForm((current) => ({ ...current, shippingAddress: event.target.value }))}
                          required
                          minLength={8}
                          maxLength={300}
                          rows={3}
                        />
                      </label>
                      <div className="buyer-checkout-address-grid">
                        <label>Kota
                          <input
                            value={checkoutForm.shippingCity ?? ''}
                            onChange={(event) => setCheckoutForm((current) => ({ ...current, shippingCity: event.target.value }))}
                            required
                            minLength={2}
                            maxLength={80}
                          />
                        </label>
                        <label>Kecamatan
                          <input
                            value={checkoutForm.shippingDistrict ?? ''}
                            onChange={(event) => setCheckoutForm((current) => ({ ...current, shippingDistrict: event.target.value }))}
                            required
                            minLength={2}
                            maxLength={100}
                          />
                        </label>
                        <label>Kode pos
                          <input
                            inputMode="numeric"
                            pattern="[0-9]{5}"
                            value={checkoutForm.shippingPostalCode ?? ''}
                            onChange={(event) => setCheckoutForm((current) => ({
                              ...current,
                              shippingPostalCode: event.target.value.replace(/\D/g, '').slice(0, 5),
                            }))}
                            required
                            minLength={5}
                            maxLength={5}
                          />
                        </label>
                      </div>
                      <label>Catatan untuk penjual <span className="buyer-optional-label">Opsional</span>
                        <textarea
                          value={checkoutForm.orderNote ?? ''}
                          onChange={(event) => setCheckoutForm((current) => ({ ...current, orderNote: event.target.value }))}
                          maxLength={300}
                          rows={2}
                        />
                      </label>
                      {guest ? (
                        <div className="buyer-wallet-checkout">
                          <button
                            type="button"
                            className="buyer-secondary-button"
                            onClick={() => connect()}
                            disabled={wallet.status === 'connecting'}
                          >
                            {wallet.status === 'connected' ? `Phantom terhubung: ${wallet.address.slice(0, 5)}…${wallet.address.slice(-4)}` : 'Hubungkan Phantom'}
                          </button>
                          {wallet.error && <p className="buyer-feedback is-error" role="alert">{wallet.error}</p>}
                          <small>Pembayaran hanya diproses setelah verifikasi transaksi Solana confirmed.</small>
                        </div>
                      ) : (
                        <p>Pembayaran dan pengiriman pada akun legacy tetap menggunakan alur yang sudah tersedia.</p>
                      )}
                      <button type="submit" className="buyer-primary-button" disabled={saving || selectedCartItems.some((item) => !item.book)}>
                        {saving ? 'Memproses…' : (guest ? 'Konfirmasi Pembelian dengan Phantom' : 'Buat pesanan')}
                      </button>
                    </form>
                ) : (
                  <div className="buyer-empty-state">
                    <p>Tidak ada buku yang dipilih. Kembali ke keranjang untuk memilih buku yang akan dipesan.</p>
                    <button type="button" className="buyer-secondary-button" onClick={navigateBack}>Kembali ke Keranjang</button>
                  </div>
                )}
              </section>
            )}

            {activeTab === 'orders' && (
              <section className="buyer-section-panel">
                <BuyerBackButton onClick={navigateBack} />
                {orderRefreshError && <p className="buyer-feedback is-error" role="alert">{orderRefreshError}</p>}
                <div className="buyer-section-heading">
                  <div><span className="buyer-eyebrow">PESANAN & PEMBAYARAN</span><h2>Riwayat pesanan</h2></div>
                  <span>{dashboard.orders.length} pesanan</span>
                </div>
                {dashboard.orders.length ? (
                  <div className="buyer-order-list">
                    {dashboard.orders.map((order) => (
                      <article className="buyer-order-card" key={order.order_id}>
                        <header>
                          <div><strong>{order.order_id}</strong><span>{new Date(order.createdAt).toLocaleDateString('id-ID')}</span></div>
                          <span className={order.isDemo ? 'buyer-status-pill is-demo' : 'buyer-status-pill'}>
                            {order.isDemo ? 'Riwayat demo' : 'Checkout simulasi'}
                          </span>
                        </header>
                        <p className={`buyer-order-current-status is-${order.status || 'unknown'}`}>
                          Status terbaru: <strong>{order.statusLabel || order.processingStatus}</strong>
                        </p>
                        <div className="buyer-order-items">
                          {order.items.map((item) => (
                            <div key={`${order.order_id}-${item.bookId}`}>
                              <span>{item.title} × {item.quantity}</span>
                              <strong>{formatter.format(item.price * item.quantity)}</strong>
                            </div>
                          ))}
                        </div>
                        {order.status === 'rejected' ? (
                          <p className="buyer-order-rejection">
                            Pesanan ditolak Seller{order.rejectionReason ? `: ${order.rejectionReason}` : '.'}
                          </p>
                        ) : ['packing', 'shipping', 'delivered'].includes(order.status) ? (
                          (() => {
                            const stage = getBuyerOrderStage(order);
                            const stageIndex = stage === 'arrived' ? 2 : stage === 'shipping' ? 1 : 0;
                            return (
                              <div className={`buyer-order-progress is-${stage}`}>
                                <BuyerOrderMascot stage={stage} />
                                <div>
                                  <span className="buyer-order-stage-label">{order.statusLabel}</span>
                                  <ol aria-label="Status pelacakan pesanan">
                                    {['Packing', 'Pengiriman', 'Sampai'].map((step, index) => (
                                      <li className={index <= stageIndex ? 'active' : ''} key={step}>{step}</li>
                                    ))}
                                  </ol>
                                </div>
                              </div>
                            );
                          })()
                        ) : (
                          <p className="buyer-order-awaiting-status">{order.statusLabel || 'Menunggu konfirmasi Seller'}</p>
                        )}
                        <dl>
                          <div><dt>Pembayaran</dt><dd>{order.payment_status === 'simulasi' ? 'Simulasi' : 'Riwayat demo'}</dd></div>
                          <div><dt>Status pemrosesan toko</dt><dd>{order.processingStatus}</dd></div>
                          <div><dt>Status pengiriman toko</dt><dd>{order.shippingStatus}</dd></div>
                          <div><dt>Penerima</dt><dd>{order.recipient_name}</dd></div>
                          <div><dt>Alamat</dt><dd>{order.shipping_address}, {order.shipping_district}, {order.shipping_city} {order.shipping_postal_code}</dd></div>
                        </dl>
                        {order.order_note && <p className="buyer-order-note">Catatan: {order.order_note}</p>}
                        {order.trackingCodes.length > 0 && (
                          <p className="buyer-tracking">Kode pelacakan: {order.trackingCodes.join(', ')}</p>
                        )}
                        {order.statusHistory?.length > 0 && (
                          <details className="buyer-order-history">
                            <summary>Riwayat perubahan status</summary>
                            <ol>
                              {order.statusHistory.map((event, index) => (
                                <li key={`${event.createdAt}-${index}`}>
                                  <strong>{event.statusLabel}</strong>
                                  <span>{new Date(event.createdAt).toLocaleString('id-ID')}</span>
                                  {event.note && <small>{event.note}</small>}
                                </li>
                              ))}
                            </ol>
                          </details>
                        )}
                        <footer><span>Total pesanan</span><strong>{formatter.format(order.total)}</strong></footer>
                      </article>
                    ))}
                  </div>
                ) : <p className="buyer-empty-state">Belum ada pesanan. Pesanan yang dibuat melalui checkout akan tampil di sini.</p>}
              </section>
            )}

            {activeTab === 'purchased' && (
              <section className="buyer-section-panel">
                <BuyerBackButton onClick={navigateBack} />
                <div className="buyer-section-heading">
                  <div><span className="buyer-eyebrow">KOLEKSI MILIKMU</span><h2>Buku yang Pernah Dibeli</h2></div>
                  <span>{purchasedBookCount} buku</span>
                </div>
                {purchasedBooks.length ? (
                  <div className="buyer-saved-grid">
                    {purchasedBooks.map((book) => {
                      const ownership = book.order.isDemo ? [] : (book.ownership || []);
                      const bookFacts = [
                        ['ID buku', book.bookId],
                        ['Penulis', book.author],
                        ['Penerbit', book.publisher],
                        ['ISBN', book.isbn || book.ISBN],
                        ['Genre', book.category],
                        ['Tahun terbit', book.year],
                        ['Kondisi', book.condition],
                        ['Toko', book.business],
                        ['Lokasi toko', book.businessLocation],
                        ['Stok saat checkout', book.stock],
                        ['Jumlah', book.quantity],
                        ['Subtotal buku', formatter.format((Number(book.price) || 0) * (Number(book.quantity) || 1))],
                      ].filter(([, value]) => value !== undefined && value !== null && value !== '');
                      return (
                        <article className="buyer-saved-card buyer-purchased-card" key={book.purchaseKey}>
                          <BookCover book={book} />
                          <div className="buyer-saved-details">
                            <strong>{book.title}</strong>
                            <small>{formatter.format(Number(book.price) || 0)} per buku</small>
                            {book.order.isDemo && (
                              <small className="buyer-purchased-demo-label">
                                Data simulasi · bukan transaksi nyata
                              </small>
                            )}
                            <dl className="buyer-purchased-facts">
                              {bookFacts.map(([label, value]) => (
                                <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                              ))}
                              <div><dt>Pembeli saat transaksi</dt><dd>{ownership[0]?.buyerName || 'Tidak tercatat'}</dd></div>
                              <div><dt>Tanggal pembelian</dt><dd>{new Date(book.order.createdAt).toLocaleString('id-ID')}</dd></div>
                              <div><dt>Status</dt><dd>{book.order.statusLabel}</dd></div>
                              <div><dt>Metode pembayaran</dt><dd>{book.order.payment_method || 'Tidak tercatat'}</dd></div>
                              <div><dt>Status pembayaran</dt><dd>{book.order.payment_status || 'Tidak tercatat'}</dd></div>
                              <div><dt>ID pesanan</dt><dd>{book.order.order_id}</dd></div>
                              <div><dt>ID transaksi toko</dt><dd>{book.transactionId || 'Tidak tercatat'}</dd></div>
                              <div><dt>Total pesanan</dt><dd>{formatter.format(Number(book.order.total) || 0)}</dd></div>
                            </dl>
                            {book.description && <p className="buyer-purchased-description">{book.description}</p>}
                            <section className="buyer-purchased-ownership">
                              <h3>Hash dan riwayat kepemilikan</h3>
                              {book.order.isDemo ? (
                                <p>Data simulasi; bukan bukti transaksi atau kepemilikan nyata.</p>
                              ) : ownership.length ? ownership.map((record, index) => (
                                <article className="buyer-purchased-copy" key={`${record.digitalId || 'unlinked'}:${index}`}>
                                  <strong>{record.identityTracked ? `Salinan ${index + 1}` : 'Identitas salinan tidak tercatat'}</strong>
                                  {record.digitalId && <small>ID salinan: {record.digitalId}</small>}
                                  {record.hash && (
                                    <details>
                                      <summary>Lihat hash salinan terkait transaksi</summary>
                                      <code>{record.hash}</code>
                                    </details>
                                  )}
                                  {record.isCurrentOwner === true ? (
                                    <p>Pemilik saat ini: {record.buyerName || 'Pembeli tercatat'}</p>
                                  ) : record.isCurrentOwner === false ? (
                                    <p>Kepemilikan salinan ini tercatat berpindah; identitas pemilik berikutnya dirahasiakan.</p>
                                  ) : (
                                    <p>Kepemilikan salinan spesifik tidak dapat diverifikasi dari data transaksi.</p>
                                  )}
                                  {record.previousOwners.length ? (
                                    <ol>
                                      {record.previousOwners.map((previousOwner) => (
                                        <li key={`${previousOwner.label}:${previousOwner.acquiredAt}`}>
                                          {previousOwner.label} · {new Date(previousOwner.acquiredAt).toLocaleString('id-ID')}
                                        </li>
                                      ))}
                                    </ol>
                                  ) : record.identityTracked ? (
                                    <p>Belum ada riwayat pemilik sebelumnya yang tercatat di BookLoop.</p>
                                  ) : (
                                    <p>Riwayat pemilik sebelumnya tidak tersedia untuk salinan ini.</p>
                                  )}
                                </article>
                              )) : (
                                <p>Data kepemilikan atau hash salinan tidak tercatat untuk transaksi lama ini.</p>
                              )}
                            </section>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <p className="buyer-empty-state">Buku yang selesai dipesan akan tercatat di sini. Hash tidak ditampilkan sebelum pembelian.</p>
                )}
              </section>
            )}

            {activeTab === 'profile' && (
              <section className="buyer-section-panel buyer-profile-panel">
                <BuyerBackButton onClick={navigateBack} />
                <header className="buyer-profile-hero">
                  <BuyerAvatar
                    name={dashboard.profile.displayName}
                    className="buyer-profile-hero-avatar"
                  />
                  <div>
                    <span className="buyer-eyebrow">AKUN PEMBACA BOOKLOOP</span>
                    <h2>{dashboard.profile.displayName}</h2>
                    <p>{dashboard.profile.email}</p>
                  </div>
                  <button type="button" className="buyer-profile-orders-link" onClick={() => navigateToTab('orders')}>
                    Riwayat pesanan
                  </button>
                </header>
                <div className="buyer-profile-summary" aria-label="Ringkasan aktivitas">
                  <div><strong>{dashboard.wishlist.length}</strong><span>Buku favorit</span></div>
                  <div><strong>{purchasedBookCount}</strong><span>Riwayat pembelian</span></div>
                  <div><strong>{dashboard.orders.length}</strong><span>Pesanan</span></div>
                </div>
                <div className="buyer-profile-settings-heading">
                  <span className="buyer-eyebrow">PREFERENSI</span>
                  <h3>Kelola informasi akun</h3>
                </div>
                <button
                  type="button"
                  className="buyer-primary-button buyer-profile-settings-link"
                  onClick={() => navigateToTab('profile-settings')}
                >
                  Pengaturan Profil
                </button>
              </section>
            )}

            {activeTab === 'profile-settings' && (
              <section className="buyer-section-panel buyer-profile-settings-panel">
                <BuyerBackButton onClick={navigateBack} />
                <div className="buyer-section-heading">
                  <div><span className="buyer-eyebrow">PREFERENSI AKUN</span><h2>Pengaturan Profil</h2></div>
                </div>
                <form
                  className="buyer-profile-form"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    const succeeded = await runAction(
                      () => saveBuyerProfile({
                        displayName: profileForm.displayName ?? dashboard.profile.displayName,
                        phone: profileForm.phone ?? dashboard.profile.phone,
                        address: profileForm.address ?? dashboard.profile.address,
                      }),
                      'Profil berhasil disimpan.',
                      { toastType: 'check' },
                    );
                    if (succeeded) {
                      setProfileForm({});
                      navigateToTab('profile', { replaceCurrent: true });
                    }
                  }}
                >
                  <div className="buyer-profile-fields">
                    <label>Nama
                    <input
                      value={profileForm.displayName ?? dashboard.profile.displayName}
                      onChange={(event) => setProfileForm((current) => ({ ...current, displayName: event.target.value }))}
                      required
                      minLength={2}
                      maxLength={80}
                    />
                    </label>
                    <label>Email
                    <input value={dashboard.profile.email} readOnly />
                    </label>
                    <label>Nomor telepon
                    <input
                      type="tel"
                      value={profileForm.phone ?? dashboard.profile.phone}
                      onChange={(event) => setProfileForm((current) => ({ ...current, phone: event.target.value }))}
                      maxLength={32}
                    />
                    </label>
                    <label>Alamat pengiriman
                    <textarea
                      value={profileForm.address ?? dashboard.profile.address}
                      onChange={(event) => setProfileForm((current) => ({ ...current, address: event.target.value }))}
                      maxLength={300}
                      rows={4}
                    />
                    </label>
                  </div>
                  <div className="buyer-profile-form-actions">
                    <button className="buyer-primary-button" type="submit" disabled={saving}>
                      {saving ? 'Menyimpan…' : 'Simpan'}
                    </button>
                    <button
                      className="buyer-secondary-button"
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setProfileForm({});
                        navigateBack();
                      }}
                    >
                      Batal
                    </button>
                  </div>
                  <p>Email dan kata sandi dikelola dengan aman; email hanya dapat dilihat di halaman ini.</p>
                </form>
              </section>
            )}
          </div>
        )}
      </main>

      {toast && (
        <div
          key={toast.id}
          className={`buyer-toast is-${toast.type}`}
          role={toast.type === 'alert' ? 'alert' : 'status'}
          aria-live={toast.type === 'alert' ? 'assertive' : 'polite'}
          aria-atomic="true"
          onAnimationEnd={(event) => {
            if (event.target !== event.currentTarget) return;
            setToast((current) => (current?.id === toast.id ? null : current));
          }}
        >
          <BuyerChibiIcon
            type={toast.type}
            className="buyer-toast-icon"
          />
          <span>{toast.message}</span>
        </div>
      )}
      {!guest && user?.role === 'buyer' && <MaoChat />}
    </div>
  );
}

// ==============================
// APLIKASI UTAMA
// ==============================

function App() {
  const {
    wallet,
    session,
    connect,
    signMessage,
    refreshSession,
    logoutSession,
  } = usePhantomWallet();
  const [routePage, setRoutePage] = useState(() => pageFromPath(window.location.pathname));
  const [adminAuth, setAdminAuth] = useState({ status: 'checking', user: null, error: '' });
  const [buyerAuth, setBuyerAuth] = useState({ status: 'checking', user: null, error: '' });
  const sellerUser = session.status === 'authenticated' && session.user?.role === 'seller'
    ? session.user
    : null;
  const adminUser = adminAuth.status === 'authenticated' && adminAuth.user?.role === 'admin'
    ? adminAuth.user
    : null;
  const buyerUser = buyerAuth.status === 'authenticated' ? buyerAuth.user : null;
  const page = routePage === 'admin-dashboard'
    && adminAuth.status === 'checking'
    ? routePage
    : routePage === 'seller-dashboard' && session.status === 'checking'
    ? routePage
    : routePage === 'buyer-dashboard' && buyerAuth.status === 'checking'
      ? routePage
      : authorizedPage(routePage, { adminUser, sellerUser }, buyerUser);
  const currentUser = userForPage(page, { adminUser, sellerUser });
  const [transitionActive, setTransitionActive] = useState(false);
  const [transitionDirection, setTransitionDirection] = useState('forward');
  const navigationLockedRef = useRef(false);
  const historyIndexRef = useRef(
    Number.isInteger(window.history.state?.bookloopIndex)
      ? window.history.state.bookloopIndex
      : 0,
  );
  const transitionTimersRef = useRef([]);
  const [inventoryRead] = useState(() => (
    readLocalData(INVENTORY_STORAGE_KEY, INITIAL_BOOKS, Array.isArray, 'inventaris Simpul Aksara')
  ));
  const [profileRead] = useState(() => (
    readLocalData(PROFILE_STORAGE_KEY, INITIAL_SHOP_PROFILE, isRecord, 'profil UMKM')
  ));
  const [activityRead] = useState(() => (
    readLocalData(ACTIVITY_STORAGE_KEY, [], Array.isArray, 'aktivitas toko')
  ));
  const [transactionRead] = useState(() => (
    readLocalData(TRANSACTIONS_STORAGE_KEY, [], Array.isArray, 'transaksi')
  ));
  const [historyUsageRead] = useState(() => (
    readLocalData(
      DEMO_HISTORY_HASH_USAGE_STORAGE_KEY,
      [],
      (value) => Array.isArray(value) && value.every((hash) => typeof hash === 'string'),
      'penggunaan hash riwayat simulasi',
    )
  ));
  const [books, setBooks] = useState([]);
  const [shops, setShops] = useState([]);
  const [catalogReady, setCatalogReady] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [loadedShopId, setLoadedShopId] = useState('');
  const [sellerDataError, setSellerDataError] = useState('');
  const [sellerDataRetry, setSellerDataRetry] = useState(0);
  const loadedShopIdRef = useRef('');
  const sellerDataRef = useRef({
    shopId: '',
    books: [],
    profile: { ...INITIAL_SHOP_PROFILE, ...profileRead.value },
    activities: [],
    transactions: [],
    usedHistoryHashes: collectUsedDemoHistoryHashes(
      inventoryRead.value,
      historyUsageRead.value,
    ),
  });
  const [usedHistoryHashes, setUsedHistoryHashes] = useState(() => (
    collectUsedDemoHistoryHashes(inventoryRead.value, historyUsageRead.value)
  ));
  const [profile, setProfile] = useState({
    ...INITIAL_SHOP_PROFILE,
    ...profileRead.value,
  });
  const [activities, setActivities] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [historyUsageError, setHistoryUsageError] = useState(historyUsageRead.error);
  const [storageMessages, setStorageMessages] = useState(() => (
    [
      inventoryRead.error,
      profileRead.error,
      activityRead.error,
      transactionRead.error,
      historyUsageRead.error,
    ].filter(Boolean)
  ));

  useEffect(() => () => {
    transitionTimersRef.current.forEach((timer) => window.clearTimeout(timer));
  }, []);

  useEffect(() => {
    const state = window.history.state && typeof window.history.state === 'object'
      ? window.history.state
      : {};
    if (!Number.isInteger(state.bookloopIndex)) {
      window.history.replaceState(
        { ...state, bookloopIndex: historyIndexRef.current },
        '',
        window.location.href,
      );
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    getBuyerSession()
      .then((user) => {
        if (!cancelled) setBuyerAuth({ status: 'authenticated', user, error: '' });
      })
      .catch((error) => {
        if (cancelled) return;
        if (error.status === 401) {
          setBuyerAuth({ status: 'anonymous', user: null, error: '' });
        } else {
          setBuyerAuth({
            status: 'error',
            user: null,
            error: error.message || 'Sesi Pembeli tidak dapat diperiksa.',
          });
        }
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    getAdminSession()
      .then((user) => {
        if (!cancelled) setAdminAuth({ status: 'authenticated', user, error: '' });
      })
      .catch((error) => {
        if (cancelled) return;
        if (error.status === 401 || error.status === 503) {
          setAdminAuth({ status: 'anonymous', user: null, error: '' });
        } else {
          setAdminAuth({
            status: 'error',
            user: null,
            error: error.message || 'Sesi Admin tidak dapat diperiksa.',
          });
        }
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadPublicCatalog() {
      try {
        const catalog = await getPublicCatalog();
        if (cancelled) return;
        if (!Array.isArray(catalog.books) || !Array.isArray(catalog.shops)) {
          throw new Error('Backend mengembalikan format katalog yang tidak valid.');
        }
        setShops(catalog.shops);
        setBooks((current) => {
          const currentShopId = loadedShopIdRef.current;
          if (!currentShopId) return catalog.books;
          const activeShopBooks = current.filter((book) => book.shopId === currentShopId);
          return [
            ...catalog.books.filter((book) => book.shopId !== currentShopId),
            ...activeShopBooks,
          ];
        });
        setCatalogError('');
      } catch (error) {
        console.error('Katalog BookLoop gagal dimuat dari backend.', error);
        if (!cancelled) setCatalogError(error.message || 'Katalog gagal dimuat dari backend.');
      } finally {
        if (!cancelled) setCatalogReady(true);
      }
    }

    loadPublicCatalog();
    return () => { cancelled = true; };
  }, [catalogRetry]);

  useEffect(() => {
    if (session.status !== 'authenticated' || session.user?.role !== 'seller') {
      loadedShopIdRef.current = '';
      setLoadedShopId('');
      return undefined;
    }

    let cancelled = false;
    const shopId = session.user.shopId;
    async function loadSellerCatalog() {
      loadedShopIdRef.current = '';
      setLoadedShopId('');
      setSellerDataError('');
      try {
        let data = await getSellerCatalog();
        if (data.legacyImportPending) {
          const legacyReads = [
            inventoryRead,
            profileRead,
            activityRead,
            transactionRead,
            historyUsageRead,
          ];
          const legacyReadError = legacyReads.map((read) => read.error).filter(Boolean);
          if (legacyReadError.length) {
            throw new Error(`Data lama Simpul Aksara tidak dapat dipindahkan dengan aman. ${legacyReadError.join(' ')}`);
          }
          const hasLegacyData = legacyReads.some((read) => read.hasStoredValue);
          let legacyState = null;
          if (hasLegacyData) {
            const legacyBooks = await Promise.all(
              inventoryRead.value.map((book) => ensureBookHashes({
                ...book,
                shopId: 'simpul-aksara',
              })),
            );
            legacyState = {
              books: legacyBooks,
              profile: { ...INITIAL_SHOP_PROFILE, ...profileRead.value },
              activities: activityRead.value,
              transactions: transactionRead.value,
              usedHistoryHashes: collectUsedDemoHistoryHashes(
                legacyBooks,
                historyUsageRead.value,
              ),
            };
          }
          data = await bootstrapSellerCatalog(legacyState);
        }
        if (cancelled) return;
        if (data.shopId !== shopId || !Array.isArray(data.books)) {
          throw new Error('Backend mengembalikan data toko yang tidak sesuai dengan akun.');
        }
        sellerDataRef.current = {
          shopId,
          books: data.books,
          profile: data.profile,
          activities: data.activities,
          transactions: data.transactions,
          usedHistoryHashes: data.usedHistoryHashes,
        };
        setBooks((current) => [
          ...current.filter((book) => book.shopId !== shopId),
          ...data.books,
        ]);
        setProfile(data.profile);
        setActivities(data.activities);
        setTransactions(data.transactions);
        setUsedHistoryHashes(data.usedHistoryHashes);
        setHistoryUsageError('');
        setCatalogError('');
        setStorageMessages([]);
        loadedShopIdRef.current = shopId;
        setLoadedShopId(shopId);
      } catch (error) {
        console.error('Data toko Seller gagal dimuat dari backend.', error);
        if (!cancelled) {
          setSellerDataError(error.message || 'Data toko gagal dimuat dari backend.');
        }
      }
    }

    loadSellerCatalog();
    return () => { cancelled = true; };
  }, [
    activityRead,
    historyUsageRead,
    inventoryRead,
    profileRead,
    sellerDataRetry,
    session.status,
    session.user?.email,
    session.user?.role,
    session.user?.shopId,
    transactionRead,
  ]);

  const runPageTransition = useCallback((update, direction = 'forward') => {
    if (navigationLockedRef.current) return false;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      update();
      return true;
    }

    navigationLockedRef.current = true;
    setTransitionDirection(direction);
    setTransitionActive(true);
    transitionTimersRef.current = [
      window.setTimeout(update, 430),
      window.setTimeout(() => {
        setTransitionActive(false);
        navigationLockedRef.current = false;
        transitionTimersRef.current = [];
      }, 900),
    ];
    return true;
  }, []);

  const navigate = useCallback((nextPage, replace = false, direction = 'forward') => {
    const currentRoutePath = stripBasePath(window.location.pathname, import.meta.env.BASE_URL);
    const nextPath = PAGE_PATHS[nextPage]
      || (nextPage === 'public-book' && /^\/book\/[^/]+$/.test(currentRoutePath)
        ? window.location.pathname
        : '');
    if (!nextPath) throw new Error(`Rute BookLoop tidak dikenal: ${nextPage}`);
    if (navigationLockedRef.current || (page === nextPage && window.location.pathname === nextPath)) return;

    const updateRoute = () => {
      if (window.location.pathname !== nextPath) {
        const currentState = window.history.state && typeof window.history.state === 'object'
          ? window.history.state
          : {};
        if (replace) {
          window.history.replaceState(
            { ...currentState, bookloopIndex: historyIndexRef.current },
            '',
            nextPath,
          );
        } else {
          historyIndexRef.current += 1;
          window.history.pushState(
            { ...currentState, bookloopIndex: historyIndexRef.current },
            '',
            nextPath,
          );
        }
      }
      setRoutePage(nextPage);
    };

    const transitionAllowed = (
      page === 'home' && ['buyer-login', 'library', 'management-login'].includes(nextPage)
    ) || (
      nextPage === 'home' && ['buyer-login', 'library', 'management-login'].includes(page)
    ) || (
      page === 'buyer-login' && nextPage === 'buyer-dashboard'
    ) || (
      page === 'buyer-dashboard' && nextPage === 'home'
    ) || (
      page === 'management-login' && nextPage === 'seller-dashboard'
    ) || (
      page === 'seller-dashboard' && nextPage === 'home'
    );
    if (transitionAllowed) runPageTransition(updateRoute, direction);
    else updateRoute();
  }, [page, runPageTransition]);

  useEffect(() => {
    function handlePopState(event) {
      if (navigationLockedRef.current) {
        const currentPath = PAGE_PATHS[page];
        if (currentPath) {
          const state = window.history.state && typeof window.history.state === 'object'
            ? window.history.state
            : {};
          window.history.replaceState(
            { ...state, bookloopIndex: historyIndexRef.current },
            '',
            currentPath,
          );
        }
        return;
      }
      const nextHistoryIndex = event.state?.bookloopIndex;
      const direction = Number.isInteger(nextHistoryIndex)
        ? (nextHistoryIndex < historyIndexRef.current ? 'backward' : 'forward')
        : 'backward';
      if (Number.isInteger(nextHistoryIndex)) historyIndexRef.current = nextHistoryIndex;
      const requestedPage = pageFromPath(window.location.pathname);
      if (
        requestedPage === 'admin-dashboard'
        && adminAuth.status === 'checking'
      ) return;
      if (requestedPage === 'seller-dashboard' && session.status === 'checking') return;
      if (requestedPage === 'buyer-dashboard' && buyerAuth.status === 'checking') return;
      navigate(
        authorizedPage(requestedPage, { adminUser, sellerUser }, buyerUser),
        true,
        direction,
      );
    }

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [adminAuth.status, adminUser, buyerAuth.status, buyerUser, navigate, page, sellerUser, session.status]);

  function handleManagementLogin(user) {
    if (user.role !== 'seller' && user.role !== 'admin') {
      throw new Error('Role akun tidak valid.');
    }
    if (user.role === 'seller') {
      if (
        !user.email
        || !user.shopId
        || !user.walletAddress
        || !user.expiresAt
      ) {
        throw new Error('Backend belum mengonfirmasi sesi wallet Penjual.');
      }
      setAdminAuth({ status: 'anonymous', user: null, error: '' });
    } else {
      if (!user.email || !user.expiresAt) {
        throw new Error('Backend belum mengonfirmasi sesi Admin.');
      }
      setAdminAuth({ status: 'authenticated', user, error: '' });
    }
    navigate(user.role === 'admin' ? 'admin-dashboard' : 'seller-dashboard');
  }

  function handleBuyerLogin(user) {
    if (user?.role !== 'buyer' || !user.email || !user.expiresAt) {
      throw new Error('Backend belum mengonfirmasi sesi Pembeli.');
    }
    setBuyerAuth({ status: 'authenticated', user, error: '' });
    navigate('buyer-dashboard');
  }

  const handleBuyerLogout = useCallback(async () => {
    try {
      await revokeBuyerSession();
    } catch (error) {
      console.error('Sesi Pembeli gagal dicabut di backend.', error);
      throw error;
    }
    setBuyerAuth({ status: 'anonymous', user: null, error: '' });
    navigate('home', false, 'backward');
  }, [navigate]);

  const handleLogout = useCallback(async () => {
    if (currentUser?.role === 'seller') {
      try {
        await logoutSession();
      } catch (error) {
        console.error('Sesi wallet gagal dicabut di backend.', error);
        throw error;
      }
    } else if (currentUser?.role === 'admin') {
      try {
        await revokeAdminSession();
      } catch (error) {
        console.error('Sesi Admin gagal dicabut di backend.', error);
        throw error;
      }
      setAdminAuth({ status: 'anonymous', user: null, error: '' });
    }
    navigate('home', false, 'backward');
  }, [currentUser, logoutSession, navigate]);

  useEffect(() => {
    if (
      routePage === 'admin-dashboard'
      && adminAuth.status === 'checking'
    ) return;
    if (routePage === 'seller-dashboard' && session.status === 'checking') return;
    if (routePage === 'buyer-dashboard' && buyerAuth.status === 'checking') return;
    const expectedPath = page === 'public-book'
      ? window.location.pathname
      : PAGE_PATHS[page];
    if (expectedPath && window.location.pathname !== expectedPath) {
      const state = window.history.state && typeof window.history.state === 'object'
        ? window.history.state
        : {};
      window.history.replaceState(
        Number.isInteger(state.bookloopIndex)
          ? { ...state }
          : { ...state, bookloopIndex: historyIndexRef.current },
        '',
        expectedPath,
      );
    }
  }, [adminAuth.status, buyerAuth.status, page, routePage, session.status]);

  async function persistSellerData(nextState = {}) {
    const shopId = currentUser?.shopId;
    if (currentUser?.role !== 'seller' || !shopId || loadedShopId !== shopId) {
      setStorageMessages((current) => [...new Set([
        ...current,
        'Perubahan toko dibatalkan karena sesi atau data toko belum siap.',
      ])]);
      return false;
    }

    const currentState = sellerDataRef.current.shopId === shopId
      ? sellerDataRef.current
      : {
        books: books.filter((book) => book.shopId === shopId),
        profile,
        activities,
        transactions,
        usedHistoryHashes,
      };
    const state = {
      books: nextState.books || currentState.books,
      profile: nextState.profile || currentState.profile,
      activities: nextState.activities || currentState.activities,
      transactions: nextState.transactions || currentState.transactions,
      usedHistoryHashes: nextState.usedHistoryHashes || currentState.usedHistoryHashes,
    };
    try {
      const saved = nextState.submission
        ? await submitSellerBook(
          state,
          nextState.submission.bookId,
          nextState.submission.documents,
        )
        : await saveSellerCatalog(state);
      if (saved.shopId !== shopId || !Array.isArray(saved.books)) {
        throw new Error('Backend menyimpan data ke toko yang tidak sesuai.');
      }
      sellerDataRef.current = {
        shopId,
        books: saved.books,
        profile: saved.profile,
        activities: saved.activities,
        transactions: saved.transactions,
        usedHistoryHashes: saved.usedHistoryHashes,
      };
      setBooks((current) => [
        ...current.filter((book) => book.shopId !== shopId),
        ...saved.books,
      ]);
      setProfile(saved.profile);
      setActivities(saved.activities);
      setTransactions(saved.transactions);
      setUsedHistoryHashes(saved.usedHistoryHashes);
      setHistoryUsageError('');
      setStorageMessages([]);
      return true;
    } catch (error) {
      console.error('Perubahan data toko gagal disimpan ke backend.', error);
      setStorageMessages((current) => [...new Set([
        ...current,
        error.message || 'Perubahan toko gagal disimpan ke backend.',
      ])]);
      return false;
    }
  }

  async function saveBooks(nextBooks, submission) {
    if (historyUsageError) {
      setStorageMessages((current) => [...new Set([
        ...current,
        'Perubahan buku dibatalkan karena daftar penggunaan hash riwayat tidak dapat dibaca.',
      ])]);
      return false;
    }

    const nextUsedHashes = collectUsedDemoHistoryHashes(nextBooks, usedHistoryHashes);
    const saved = await persistSellerData({
      books: nextBooks,
      usedHistoryHashes: nextUsedHashes,
      ...(submission ? { submission } : {}),
    });
    return saved ? { books: sellerDataRef.current.books } : false;
  }

  function saveShopProfile(nextProfile) {
    return persistSellerData({ profile: nextProfile });
  }

  function saveActivities(nextActivities) {
    return persistSellerData({ activities: nextActivities });
  }

  const roles = [
    {
      title: 'Pembeli',
      type: 'buyer',
      description: 'Jelajahi buku bekas berkualitas dan kelola koleksi buku milikmu.',
    },
  ];

  let pageContent;
  if (page === 'management-login') {
    pageContent = (
      <ManagementLogin
        onBack={() => navigate('home', false, 'backward')}
        onLogin={handleManagementLogin}
        wallet={wallet}
        connect={connect}
        signMessage={signMessage}
        refreshSession={refreshSession}
        sessionError={session.status === 'error' ? session.error : ''}
      />
    );
  } else if (page === 'buyer-login') {
    pageContent = (
      <BuyerLogin
        onBack={() => navigate('home', false, 'backward')}
        onLogin={handleBuyerLogin}
        sessionError={buyerAuth.status === 'error' ? buyerAuth.error : ''}
      />
    );
  } else if (page === 'buyer-dashboard') {
    if (buyerAuth.status === 'checking') {
      pageContent = (
        <main className="auth-page" role="status">
          Memeriksa sesi Pembeli…
        </main>
      );
    } else if (buyerUser) {
      pageContent = (
        <BuyerDashboard
          user={buyerUser}
          books={books}
          shops={shops}
          catalogReady={catalogReady}
          catalogError={catalogError}
          onCatalogRefresh={() => setCatalogRetry((retry) => retry + 1)}
          onLogout={handleBuyerLogout}
        />
      );
    } else {
      pageContent = (
        <BuyerDashboard
          guest
          user={null}
          books={books}
          shops={shops}
          catalogReady={catalogReady}
          catalogError={catalogError}
          onCatalogRefresh={() => setCatalogRetry((retry) => retry + 1)}
          onLogout={() => {}}
        />
      );
    }
  } else if (page === 'public-book') {
    pageContent = (
      <PublicBookPage
        books={books}
        profile={profile}
        transactions={transactions}
        digitalId={digitalIdFromPath(window.location.pathname)}
      />
    );
  } else if (page === 'admin-dashboard' || page === 'seller-dashboard') {
    if (
      page === 'admin-dashboard'
      && adminAuth.status === 'checking'
    ) {
      pageContent = (
        <main className="auth-page" role="status">
          Memeriksa sesi Admin…
        </main>
      );
    } else if (page === 'seller-dashboard' && session.status === 'checking') {
      pageContent = (
        <main className="auth-page" role="status">
          Memeriksa sesi wallet dengan backend…
        </main>
      );
    } else if (!currentUser) {
      pageContent = (
        <ManagementLogin
          onBack={() => navigate('home', false, 'backward')}
          onLogin={handleManagementLogin}
          wallet={wallet}
          connect={connect}
          signMessage={signMessage}
          refreshSession={refreshSession}
          sessionError={session.status === 'error' ? session.error : ''}
        />
      );
    } else if (currentUser.role === 'admin') {
      pageContent = (
        <AdminDashboard
          onLogout={handleLogout}
          admin={currentUser}
        />
      );
    } else if (loadedShopId !== currentUser.shopId) {
      pageContent = sellerDataError ? (
        <main className="auth-page" role="alert">
          <p>Data Seller tidak dapat dimuat: {sellerDataError}</p>
          <button type="button" onClick={() => setSellerDataRetry((retry) => retry + 1)}>
            Coba lagi
          </button>
        </main>
      ) : (
        <main className="auth-page" role="status">
          Memuat katalog dan profil toko…
        </main>
      );
    } else {
      pageContent = (
        <SellerDashboard
          email={currentUser.email}
          shopId={currentUser.shopId}
          walletAddress={currentUser.walletAddress}
          walletNetwork={currentUser.network}
          walletSessionStatus={session.status}
          books={books.filter((book) => book.shopId === currentUser.shopId)}
          usedHistoryHashes={usedHistoryHashes}
          historyUsageError={historyUsageError}
          onBooksChange={saveBooks}
          profile={profile}
          onProfileChange={saveShopProfile}
          activities={activities}
          onActivitiesChange={saveActivities}
          transactions={transactions}
          storageError={storageMessages.join(' ')}
          onLogout={handleLogout}
        />
      );
    }
  } else {
    pageContent = (
    <div className="app">
      <nav className="navbar">
        <div className="brand">
          <div className="logo">
            Book<span>Loop.</span>
          </div>

          <div className="brand-credit">
            <span>by covencat</span>
            <WalkingCat />
          </div>
        </div>

        {page === 'library' ? (
          <button
            className="library-back-button"
            type="button"
            onClick={() => navigate('home', false, 'backward')}
          >
            ← Kembali ke Beranda
          </button>
        ) : (
          <div className="nav-label">
            Cerita baru dimulai di sini
          </div>
        )}
      </nav>

      <main>
        {page === 'library' ? (
          <BookLoopLibrary
            books={books}
            shops={shops}
            profile={profile}
            catalogReady={catalogReady}
            catalogError={catalogError}
            onRetry={() => {
              setCatalogReady(false);
              setCatalogError('');
              setCatalogRetry((attempt) => attempt + 1);
            }}
          />
        ) : (
          <>
            <section className="hero">
              <div className="magic-illustration">
                <MagicBook />
              </div>

              <div className="hero-tag">
                TEMUKAN · KUMPULKAN · BAGIKAN
              </div>

              <h1>
                Setiap buku punya
                <br />
                <span>cerita berikutnya.</span>
              </h1>

              <p>
                Temukan buku preloved, hubungkan diri dengan sesama
                pecinta buku, dan berikan kesempatan kedua bagi
                setiap cerita untuk menemukan pemilik barunya.
              </p>

              <button
                className="library-cta"
                type="button"
                onClick={() => navigate('library')}
              >
                Jelajahi Library
              </button>
            </section>

            <section className="role-section">
              <div className="role-heading">
                <h2>Selamat datang di BookLoop</h2>
                <p>Pilih peranmu untuk melanjutkan.</p>
              </div>

              <div className="role-container">
                {roles.map((role) => (
                  <div className="role-card" key={role.title}>
                    <div className="role-icon">
                      <RoleCat type={role.type} />
                    </div>

                    <h3>{role.title}</h3>
                    <p>{role.description}</p>

                    <button
                      onClick={() => {
                        navigate('buyer-login');
                      }}
                    >
                      Masuk sebagai {role.title}
                    </button>
                  </div>
                ))}
              </div>

            </section>
          </>
        )}
      </main>

      <footer className="footer">
        <span>© 2026 BookLoop by covencat</span>
        <a
          href={PAGE_PATHS['management-login']}
          onClick={(event) => {
            event.preventDefault();
            navigate('management-login');
          }}
        >
          Portal Management
        </a>
      </footer>
    </div>
  );
  }

  return (
    <>
      {pageContent}
      <PageTransition active={transitionActive} direction={transitionDirection} />
    </>
  );
}

export default App;
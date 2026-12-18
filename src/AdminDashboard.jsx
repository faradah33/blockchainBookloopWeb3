import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  decideAdminBookSubmission,
  getAdminBookSubmission,
  getAdminBookSubmissionDocuments,
  getAdminBookSubmissions,
  getAdminDashboard,
  createAdminSeller,
  updateAdminBookVisibility,
  updateAdminBuyerStatus,
  updateAdminSellerStatus,
} from './services/phantomAuth.js';
import { BookCover } from './SellerDashboard.jsx';
import { appPath } from './appPaths.js';
import './AdminDashboard.css';

const SECTIONS = [
  { id: 'overview', icon: 'home', label: 'Beranda' },
  { id: 'buyers', icon: 'users', label: 'Buyer' },
  { id: 'sellers', icon: 'store', label: 'Seller & Toko' },
  { id: 'submissions', icon: 'review', label: 'Pengajuan Buku' },
  { id: 'catalog', icon: 'book', label: 'Katalog Buku' },
  { id: 'orders', icon: 'orders', label: 'Transaksi' },
  { id: 'analytics', icon: 'chart', label: 'Analitik' },
  { id: 'activity', icon: 'activity', label: 'Aktivitas' },
];

const ADMIN_ICON_PATHS = {
  home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9" /><path d="M9 20v-6h6v6" /></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
  store: <><path d="M3 10h18l-1.5-6h-15L3 10Z" /><path d="M5 10v10h14V10M9 20v-6h6v6" /><path d="M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" /></>,
  review: <><path d="M8 4h8l4 4v12H4V4h4Z" /><path d="M14 4v5h5M8 14l2.2 2.2L16 11.5" /></>,
  book: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5z" /><path d="M4 17.5A2.5 2.5 0 0 1 6.5 15H20M8 7h8M8 10h7" /></>,
  orders: <><path d="M6 3h12l2 3v15H4V6l2-3Z" /><path d="M8 3v5h8V3M8 13h8M8 17h5" /></>,
  chart: <><path d="M3 3v18h18" /><path d="m7 14 4-4 3 3 6-7" /></>,
  activity: <><path d="M3 12h4l3-8 4 16 3-8h4" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  refresh: <><path d="M20 7v5h-5" /><path d="M4 17v-5h5" /><path d="M5.6 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.4-3" /></>,
  check: <><path d="m5 12 4 4L19 6" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  reject: <><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6m0-6-6 6" /></>,
  wallet: <><rect x="3" y="5" width="18" height="15" rx="2" /><path d="M3 9h18M16 14h2" /><path d="M6 5V3h12v2" /></>,
};

function AdminIcon({ name, size = 18, className = '' }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ADMIN_ICON_PATHS[name]}
    </svg>
  );
}

const STATUS_LABELS = {
  pending: 'Menunggu konfirmasi',
  accepted: 'Diterima',
  rejected: 'Ditolak',
  packing: 'Packing',
  shipping: 'Pengiriman',
  delivered: 'Sampai',
};
const BOOK_APPROVAL_LABELS = {
  pending: 'Menunggu Persetujuan',
  approved: 'Disetujui',
  rejected: 'Ditolak',
};
const BOOK_APPROVAL_BADGE_LABELS = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
};
const BOOK_DOCUMENT_LABELS = {
  cover_front: 'Cover depan',
  cover_back: 'Cover belakang',
  interior: 'Bagian dalam / halaman',
  condition: 'Kondisi fisik keseluruhan',
  damage: 'Detail kerusakan',
  video: 'Video kondisi',
};

const formatMoney = (value) => `Rp ${Number(value || 0).toLocaleString('id-ID')}`;
const formatCompactMoney = (value) => new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  notation: 'compact',
  maximumFractionDigits: 1,
}).format(value);
const formatDate = (value) => {
  if (!value) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
};

function AdminDashboard({ admin, onLogout }) {
  const [section, setSection] = useState('overview');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [orderStatus, setOrderStatus] = useState('all');
  const [busyAction, setBusyAction] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [sellerEmail, setSellerEmail] = useState('');
  const [sellerPassword, setSellerPassword] = useState('');
  const [submissions, setSubmissions] = useState([]);
  const [submissionsLoading, setSubmissionsLoading] = useState(false);
  const [selectedSubmission, setSelectedSubmission] = useState(null);
  const [submissionDocuments, setSubmissionDocuments] = useState([]);
  const [submissionDocumentsLoading, setSubmissionDocumentsLoading] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');

  const loadData = useCallback(async (background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await getAdminDashboard();
      if (!result || !result.summary || !Array.isArray(result.orders)) {
        throw new Error('Backend mengembalikan data Dashboard Admin yang tidak valid.');
      }
      setData(result);
      setError('');
    } catch (loadError) {
      setError(loadError.message || 'Data Dashboard Admin tidak dapat dimuat.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadSubmissions = useCallback(async () => {
    setSubmissionsLoading(true);
    try {
      const result = await getAdminBookSubmissions();
      if (!Array.isArray(result.submissions)) {
        throw new Error('Backend mengembalikan daftar pengajuan yang tidak valid.');
      }
      setSubmissions(result.submissions);
      setActionError('');
    } catch (loadError) {
      setActionError(loadError.message || 'Pengajuan buku tidak dapat dimuat.');
    } finally {
      setSubmissionsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { loadData(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      loadData(true);
      if (section === 'submissions') loadSubmissions();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [loadData, loadSubmissions, section]);

  const filteredBuyers = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('id-ID');
    return (data?.buyers || []).filter((buyer) => (
      !needle
      || `${buyer.displayName} ${buyer.email}`.toLocaleLowerCase('id-ID').includes(needle)
    ));
  }, [data?.buyers, query]);

  const filteredBooks = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('id-ID');
    return (data?.books || []).filter((book) => (
      book.approvalStatus === 'approved'
      && (
        !needle
        || `${book.title} ${book.author} ${book.category} ${book.business}`
          .toLocaleLowerCase('id-ID').includes(needle)
      )
    ));
  }, [data?.books, query]);

  const filteredOrders = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('id-ID');
    return (data?.orders || []).filter((order) => (
      (orderStatus === 'all' || order.status === orderStatus)
      && (!needle || [
        order.order_id,
        order.buyerName,
        order.buyerEmail,
        order.recipientName,
        ...order.items.map((item) => item.title),
      ].join(' ').toLocaleLowerCase('id-ID').includes(needle))
    ));
  }, [data?.orders, orderStatus, query]);

  const allSubmissions = useMemo(() => {
    const catalogSubmissions = (data?.books || []).filter((submission) => submission.submittedAt);
    const uniqueSubmissions = new Map();
    for (const submission of [...catalogSubmissions, ...submissions]) {
      uniqueSubmissions.set(`${submission.shopId}-${submission.id}`, submission);
    }
    return [...uniqueSubmissions.values()].sort((left, right) => (
      new Date(right.submittedAt || 0).getTime() - new Date(left.submittedAt || 0).getTime()
    ));
  }, [data?.books, submissions]);

  const filteredSubmissions = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('id-ID');
    return allSubmissions.filter((submission) => (
      !needle
      || `${submission.title} ${submission.author} ${submission.category} ${submission.business} ${submission.seller?.email}`
        .toLocaleLowerCase('id-ID').includes(needle)
    ));
  }, [allSubmissions, query]);
  const pendingSubmissionCount = allSubmissions.filter(
    (submission) => submission.approvalStatus === 'pending',
  ).length;

  function selectSection(nextSection) {
    setSection(nextSection);
    setQuery('');
    setActionError('');
    setActionNotice('');
    setSelectedSubmission(null);
    if (nextSection === 'submissions') loadSubmissions();
  }

  async function openSubmission(bookId) {
    setBusyAction(`submission:${bookId}`);
    setActionError('');
    setSubmissionDocumentsLoading(true);
    try {
      const [result, mediaResult] = await Promise.all([
        getAdminBookSubmission(bookId),
        getAdminBookSubmissionDocuments(bookId),
      ]);
      if (!Array.isArray(mediaResult.documents)) {
        throw new Error('Backend mengembalikan dokumentasi pengajuan yang tidak valid.');
      }
      setSelectedSubmission(result.submission);
      setSubmissionDocuments(mediaResult.documents);
      setRejectionReason('');
    } catch (loadError) {
      setActionError(loadError.message || 'Detail pengajuan buku tidak dapat dimuat.');
    } finally {
      setBusyAction('');
      setSubmissionDocumentsLoading(false);
    }
  }

  async function decideSubmission(decision) {
    if (!selectedSubmission) return;
    const key = `submission:${selectedSubmission.id}`;
    setBusyAction(key);
    setActionError('');
    setActionNotice('');
    try {
      await decideAdminBookSubmission(
        selectedSubmission.id,
        decision,
        decision === 'reject' ? rejectionReason.trim() : '',
      );
      setActionNotice(decision === 'approve'
        ? 'Pengajuan buku berhasil disetujui dan diterbitkan.'
        : 'Pengajuan buku ditolak. Alasan penolakan tersimpan.');
      setSelectedSubmission(null);
      setSubmissionDocuments([]);
      setRejectionReason('');
      await Promise.all([loadSubmissions(), loadData(true)]);
    } catch (decisionError) {
      setActionError(decisionError.message || 'Keputusan pengajuan buku gagal disimpan.');
    } finally {
      setBusyAction('');
    }
  }

  async function changeBuyerStatus(buyer) {
    const status = buyer.status === 'active' ? 'suspended' : 'active';
    const key = `buyer:${buyer.email}`;
    setBusyAction(key);
    setActionError('');
    setActionNotice('');
    try {
      await updateAdminBuyerStatus(buyer.email, status);
      setActionNotice(status === 'active' ? 'Akun Buyer berhasil diaktifkan.' : 'Akun Buyer berhasil ditangguhkan.');
      await loadData(true);
    } catch (actionFailure) {
      setActionError(actionFailure.message || 'Status akun Buyer gagal diperbarui.');
    } finally {
      setBusyAction('');
    }
  }

  async function createSeller(event) {
    event.preventDefault();
    const email = sellerEmail.trim();
    setBusyAction('seller:create');
    setActionError('');
    setActionNotice('');
    try {
      await createAdminSeller({
        email,
        password: sellerPassword,
        shopId: 'simpul-aksara',
      });
      setSellerEmail('');
      setSellerPassword('');
      setActionNotice('Akun Seller Simpul Aksara berhasil dibuat. Wallet akan ditautkan saat Seller login pertama kali.');
      await loadData(true);
    } catch (actionFailure) {
      setActionError(actionFailure.message || 'Akun Seller tidak dapat dibuat.');
    } finally {
      setBusyAction('');
    }
  }

  async function changeSellerStatus(seller) {
    const status = seller.status === 'active' ? 'suspended' : 'active';
    const key = `seller:${seller.email}`;
    setBusyAction(key);
    setActionError('');
    setActionNotice('');
    try {
      await updateAdminSellerStatus(seller.email, status);
      setActionNotice(status === 'active' ? 'Akun Seller berhasil diaktifkan.' : 'Akun Seller ditangguhkan dan seluruh sesi aktif dicabut.');
      await loadData(true);
    } catch (actionFailure) {
      setActionError(actionFailure.message || 'Status akun Seller gagal diperbarui.');
    } finally {
      setBusyAction('');
    }
  }

  async function changeBookVisibility(book) {
    const visible = book.isPublic === false || book.archived === true;
    const key = `book:${book.id}`;
    setBusyAction(key);
    setActionError('');
    setActionNotice('');
    try {
      await updateAdminBookVisibility(book.id, visible);
      setActionNotice(visible ? 'Buku berhasil ditampilkan di katalog.' : 'Buku berhasil disembunyikan dari katalog.');
      await loadData(true);
    } catch (actionFailure) {
      setActionError(actionFailure.message || 'Visibilitas buku gagal diperbarui.');
    } finally {
      setBusyAction('');
    }
  }

  if (loading) {
    return (
      <main className="admin-loading" role="status">
        <span className="admin-loading-spinner" aria-hidden="true" />
        Memuat data Admin dari backend…
      </main>
    );
  }

  const currentSection = SECTIONS.find((item) => item.id === section);
  const title = currentSection?.label || 'Beranda';

  return (
    <div className="admin-shell">
      <header className="admin-topbar">
        <div className="admin-topbar-context">
          <span className="admin-topbar-status"><i /> PANEL ADMIN</span>
          <strong>{title}</strong>
        </div>
        <div className="admin-topbar-actions">
          <button
            type="button"
            className="admin-refresh-button"
            onClick={() => {
              loadData(true);
              if (section === 'submissions') loadSubmissions();
            }}
            disabled={refreshing}
          >
            <AdminIcon name="refresh" size={16} />
            {refreshing ? 'Memuat…' : 'Perbarui data'}
          </button>
          <div className="admin-profile">
            <span className="admin-profile-avatar" aria-hidden="true">
              {(admin.displayName || 'A').slice(0, 1).toLocaleUpperCase('id-ID')}
            </span>
            <span><strong>{admin.displayName || 'Admin'}</strong><small>{admin.email}</small></span>
          </div>
          <button type="button" className="admin-logout" onClick={onLogout}>Keluar</button>
        </div>
      </header>

      <div className="admin-layout">
        <aside className="admin-sidebar" aria-label="Navigasi Admin">
          <a
            className="admin-sidebar-brand"
            href={appPath('/management/admin', import.meta.env.BASE_URL)}
            aria-label="BookLoop Admin"
          >
            <span className="admin-brand-mark"><AdminIcon name="book" size={23} /></span>
            <span>Book<span>Loop</span><small>ADMIN CONSOLE</small></span>
          </a>
          <div className="admin-sidebar-menu">
            <span className="admin-sidebar-section-label">MENU UTAMA</span>
            <nav>
              {SECTIONS.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={section === item.id ? 'is-active' : ''}
                  aria-current={section === item.id ? 'page' : undefined}
                  onClick={() => selectSection(item.id)}
                >
                  <AdminIcon name={item.icon} size={18} />
                  {item.label}
                </button>
              ))}
            </nav>
          </div>
          <div className="admin-sidebar-footer">
            <span className="admin-live-dot" />
            Terhubung ke BookLoop
          </div>
        </aside>

        <main className="admin-main">
          <div className="admin-page-heading">
            <div>
              <span className="admin-eyebrow">BOOKLOOP · PENGELOLAAN PLATFORM</span>
              <h1>{title}</h1>
              <p>Pantau data dan aktivitas marketplace dari backend BookLoop.</p>
            </div>
            {section !== 'overview' && section !== 'analytics' && section !== 'activity' && (
              <label className="admin-search">
                <AdminIcon name="search" size={17} />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={section === 'buyers' ? 'Cari nama atau email Buyer' : section === 'catalog' || section === 'submissions' ? 'Cari judul, penulis, toko…' : 'Cari pesanan atau Buyer…'}
                  aria-label="Cari data"
                />
              </label>
            )}
          </div>

          {(error || actionError) && (
            <div className="admin-alert" role="alert">
              <span>{error || actionError}</span>
              {error && <button type="button" onClick={() => loadData()}>Coba lagi</button>}
            </div>
          )}
          {actionNotice && (
            <div className="admin-notice" role="status">
              <AdminIcon name="check" size={17} />
              <span>{actionNotice}</span>
              <button type="button" onClick={() => setActionNotice('')} aria-label="Tutup notifikasi" title="Tutup notifikasi">×</button>
            </div>
          )}

          {data && section === 'overview' && (
            <Overview data={data} onSelect={selectSection} />
          )}
          {data && section === 'buyers' && (
            <BuyerManagement
              buyers={filteredBuyers}
              busyAction={busyAction}
              onChangeStatus={changeBuyerStatus}
            />
          )}
          {data && section === 'sellers' && (
            <SellerManagement
              sellers={data.sellers}
              shops={data.shops}
              books={data.books}
              busyAction={busyAction}
              email={sellerEmail}
              password={sellerPassword}
              onEmailChange={setSellerEmail}
              onPasswordChange={setSellerPassword}
              onCreate={createSeller}
              onChangeStatus={changeSellerStatus}
            />
          )}
          {section === 'submissions' && (
            <BookSubmissions
              key={selectedSubmission?.id || 'submission-list'}
              submissions={filteredSubmissions}
              loading={submissionsLoading}
              pendingCount={pendingSubmissionCount}
              selectedSubmission={selectedSubmission}
              documents={submissionDocuments}
              documentsLoading={submissionDocumentsLoading}
              rejectionReason={rejectionReason}
              busyAction={busyAction}
              onOpen={openSubmission}
              onReasonChange={setRejectionReason}
              onDecision={decideSubmission}
            />
          )}
          {data && section === 'catalog' && (
            <CatalogManagement
              books={filteredBooks}
              busyAction={busyAction}
              onChangeVisibility={changeBookVisibility}
            />
          )}
          {data && section === 'orders' && (
            <OrderManagement
              orders={filteredOrders}
              orderStatus={orderStatus}
              onStatusChange={setOrderStatus}
            />
          )}
          {data && section === 'analytics' && <Analytics data={data} />}
          {data && section === 'activity' && <ActivityLog activities={data.activities} />}
          {!data && !error && <div className="admin-empty">Belum ada data untuk ditampilkan.</div>}
          <footer className="admin-page-footer">BookLoop Admin · Data diperbarui dari database bersama</footer>
        </main>
      </div>
    </div>
  );
}

function Overview({ data, onSelect }) {
  const { summary, monthlySales, activities } = data;
  const books = data.books || [];
  const submittedBooks = books.filter((book) => book.submittedAt);
  const cards = [
    {
      label: 'Total buku',
      value: books.length,
      note: `${summary.bookCount} disetujui di katalog`,
      icon: 'book',
      tone: 'purple',
    },
    {
      label: 'Seller terdaftar',
      value: summary.sellerCount,
      note: 'Akun Seller di database BookLoop',
      icon: 'store',
      tone: 'lavender',
    },
    {
      label: 'Buyer terdaftar',
      value: summary.buyerCount,
      note: 'Akun dari database BookLoop',
      icon: 'users',
      tone: 'blue',
    },
    {
      label: 'Total transaksi',
      value: summary.orderCount,
      note: `${summary.completedOrderCount} pesanan selesai`,
      icon: 'orders',
      tone: 'green',
    },
    {
      label: 'Pengajuan pending',
      value: books.filter((book) => book.approvalStatus === 'pending').length,
      note: 'Menunggu pemeriksaan Admin',
      icon: 'clock',
      tone: 'amber',
    },
    {
      label: 'Pengajuan approved',
      value: submittedBooks.filter((book) => book.approvalStatus === 'approved').length,
      note: 'Pengajuan Seller yang diterbitkan',
      icon: 'check',
      tone: 'green',
    },
    {
      label: 'Pengajuan rejected',
      value: submittedBooks.filter((book) => book.approvalStatus === 'rejected').length,
      note: 'Pengajuan Seller yang ditolak',
      icon: 'reject',
      tone: 'red',
    },
    {
      label: 'Pendapatan selesai',
      value: formatMoney(summary.revenue),
      note: 'Dari pesanan berstatus sampai',
      icon: 'wallet',
      tone: 'purple',
    },
  ];
  const maxOrders = Math.max(1, ...monthlySales.map((item) => item.orderCount));
  return (
    <>
      <section className="admin-metric-grid" aria-label="Ringkasan BookLoop">
        {cards.map((card) => (
          <article className="admin-metric-card" key={card.label}>
            <span className={`admin-metric-icon tone-${card.tone}`}>
              <AdminIcon name={card.icon} size={19} />
            </span>
            <span className="admin-metric-label">{card.label}</span>
            <strong>{card.value}</strong>
            <small>{card.note}</small>
          </article>
        ))}
      </section>

      <section className="admin-content-grid">
        <article className="admin-panel admin-chart-panel">
          <div className="admin-panel-heading">
            <div><span className="admin-eyebrow">AKTIVITAS MARKETPLACE</span><h2>Tren transaksi</h2><p>Jumlah pesanan yang tercatat setiap bulan.</p></div>
            <span className="admin-chart-legend"><i /> Data aktual</span>
          </div>
          <div className="admin-chart" role="img" aria-label="Grafik jumlah transaksi enam bulan terakhir">
            {monthlySales.map((month) => (
              <div className="admin-chart-column" key={month.month}>
                <span>{month.orderCount}</span>
                <div
                  className={month.orderCount ? '' : 'is-empty'}
                  style={{ height: `${month.orderCount ? (month.orderCount / maxOrders) * 100 : 0}%` }}
                />
                <small>{month.label}</small>
              </div>
            ))}
          </div>
          <div className="admin-chart-total">
            <span>Pendapatan pesanan selesai</span>
            <strong>{formatMoney(summary.revenue)}</strong>
          </div>
        </article>
        <article className="admin-panel admin-activity-panel">
          <div className="admin-panel-heading">
            <div><span className="admin-eyebrow">PEMANTAUAN</span><h2>Aktivitas terbaru</h2></div>
            <button type="button" className="admin-text-button" onClick={() => onSelect('activity')}>Lihat semua</button>
          </div>
          <ActivityList activities={activities.slice(0, 6)} />
        </article>
      </section>
      <OrderValueTrendChart monthlySales={monthlySales} />
      <div className="admin-overview-bottom">
        <article className="admin-summary-strip">
          <span className="tone-purple"><AdminIcon name="book" size={18} /></span><div><strong>{summary.soldBooks} buku terjual</strong><small>Dihitung dari pesanan yang telah sampai</small></div>
        </article>
        <article className="admin-summary-strip">
          <span className="tone-red"><AdminIcon name="reject" size={18} /></span><div><strong>{summary.rejectedOrderCount} pesanan ditolak</strong><small>Tidak dihitung sebagai pendapatan</small></div>
        </article>
      </div>
    </>
  );
}

function OrderValueTrendChart({ monthlySales }) {
  const maxOrderValue = Math.max(0, ...monthlySales.map((month) => Number(month.orderValue || 0)));
  const scaleMax = maxOrderValue || 1;
  const plot = { left: 76, right: 704, top: 20, bottom: 154 };
  const points = monthlySales.map((month, index) => {
    const orderValue = Number(month.orderValue || 0);
    const x = monthlySales.length === 1
      ? (plot.left + plot.right) / 2
      : plot.left + (index / (monthlySales.length - 1)) * (plot.right - plot.left);
    return {
      x,
      y: plot.bottom - (orderValue / scaleMax) * (plot.bottom - plot.top),
      label: month.label,
      orderValue,
    };
  });
  const path = points.map((point, index) => (
    `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`
  )).join(' ');

  return (
    <article className="admin-panel admin-line-chart-panel">
      <div className="admin-panel-heading">
        <div>
          <span className="admin-eyebrow">TRANSAKSI PEMBELI</span>
          <h2>Nilai pesanan per bulan</h2>
          <p>Total nilai pesanan berjalan dan selesai; pesanan yang ditolak tidak dihitung.</p>
        </div>
        <span className="admin-chart-legend"><i /> Data aktual</span>
      </div>
      <svg
        className="admin-line-chart"
        viewBox="0 0 720 218"
        role="img"
        aria-label="Grafik garis nilai pesanan berjalan dan selesai selama enam bulan terakhir"
      >
        <title>Nilai pesanan Buyer</title>
        {[0, 0.5, 1].map((fraction) => {
          const y = plot.bottom - fraction * (plot.bottom - plot.top);
          return (
            <g key={fraction}>
              <line className="admin-line-chart-grid" x1={plot.left} y1={y} x2={plot.right} y2={y} />
              <text className="admin-line-chart-axis-label" x={plot.left - 10} y={y + 4} textAnchor="end">
                {formatCompactMoney(maxOrderValue * fraction)}
              </text>
            </g>
          );
        })}
        {points.length > 1 && <path className="admin-line-chart-path" d={path} />}
        {points.map((point) => (
          <g key={point.label}>
            <circle className="admin-line-chart-point" cx={point.x} cy={point.y} r="4.5">
              <title>{point.label}: {formatMoney(point.orderValue)}</title>
            </circle>
            <text className="admin-line-chart-month" x={point.x} y="190" textAnchor="middle">
              {point.label}
            </text>
          </g>
        ))}
      </svg>
      <p className="admin-line-chart-note">
        {maxOrderValue === 0
          ? 'Belum ada pesanan berjalan atau selesai pada periode ini.'
          : 'Nilai pesanan bukan pendapatan terealisasi; omzet baru dihitung setelah status Sampai.'}
      </p>
    </article>
  );
}

function BuyerManagement({ buyers, busyAction, onChangeStatus }) {
  if (!buyers.length) return <EmptyState>Buyer tidak ditemukan.</EmptyState>;
  return (
    <section className="admin-panel admin-table-panel">
      <div className="admin-panel-heading"><div><span className="admin-eyebrow">AKUN PEMBELI</span><h2>{buyers.length} Buyer</h2></div></div>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead><tr><th>Buyer</th><th>Terdaftar</th><th>Pesanan</th><th>Favorit</th><th>Status</th><th>Tindakan</th></tr></thead>
          <tbody>
            {buyers.map((buyer) => (
              <tr key={buyer.email}>
                <td><strong>{buyer.displayName}</strong><small>{buyer.email}</small><details className="admin-row-details"><summary>Detail akun</summary><p>Telepon: {buyer.phone || 'Tidak tersedia'}</p><p>Alamat profil: {buyer.address || 'Tidak tersedia'}</p></details></td>
                <td>{formatDate(buyer.createdAt)}</td>
                <td>{buyer.orderCount}</td>
                <td>{buyer.wishlistCount}</td>
                <td><StatusBadge status={buyer.status} label={buyer.status === 'active' ? 'Aktif' : 'Ditangguhkan'} /></td>
                <td><button type="button" className={buyer.status === 'active' ? 'admin-action-button is-danger' : 'admin-action-button'} disabled={busyAction === `buyer:${buyer.email}`} onClick={() => onChangeStatus(buyer)}>{busyAction === `buyer:${buyer.email}` ? 'Menyimpan…' : buyer.status === 'active' ? 'Tangguhkan' : 'Aktifkan'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="admin-note">Penangguhan akan mencabut semua sesi aktif Buyer. Kata sandi dan data autentikasi tidak ditampilkan.</p>
    </section>
  );
}

function SellerManagement({
  sellers,
  shops,
  books,
  busyAction,
  email,
  password,
  onEmailChange,
  onPasswordChange,
  onCreate,
  onChangeStatus,
}) {
  const sellerAccounts = sellers.filter((seller) => seller.email);
  return (
    <section className="admin-seller-management">
      <article className="admin-panel">
        <div className="admin-panel-heading">
          <div><span className="admin-eyebrow">AKUN SELLER</span><h2>Buat akun Simpul Aksara</h2><p>Password awal disetel Admin; Seller menautkan Phantom saat login pertama.</p></div>
        </div>
        <form className="admin-seller-create-form" onSubmit={onCreate}>
          <label>Email Seller
            <input
              type="email"
              value={email}
              onChange={(event) => onEmailChange(event.target.value)}
              autoComplete="email"
              required
            />
          </label>
          <label>Password awal
            <input
              type="password"
              value={password}
              onChange={(event) => onPasswordChange(event.target.value)}
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
            />
          </label>
          <button type="submit" className="admin-action-button is-primary" disabled={busyAction === 'seller:create'}>
            {busyAction === 'seller:create' ? 'Membuat…' : 'Buat akun'}
          </button>
        </form>
        <p className="admin-note">Password di-hash di backend dan tidak ditampilkan kembali. Pengelolaan akun untuk toko lain ditunda sampai status pesanan multi-toko dipisahkan.</p>
      </article>

      <section className="admin-panel admin-table-panel">
        <div className="admin-panel-heading">
          <div><span className="admin-eyebrow">AKSES DAN STATUS</span><h2>{sellerAccounts.length} akun Seller</h2></div>
        </div>
        {!sellerAccounts.length ? <EmptyState>Belum ada akun Seller.</EmptyState> : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Akun</th><th>Toko</th><th>Wallet Phantom</th><th>Status</th><th>Dibuat</th><th>Aksi</th><th>Aktivitas</th></tr></thead>
              <tbody>
                {sellerAccounts.map((seller) => (
                  <tr key={seller.email}>
                    <td><strong>{seller.email}</strong></td>
                    <td>{seller.shopName}</td>
                    <td>{seller.walletAddress ? <code>{seller.walletAddress}</code> : 'Belum ditautkan'}</td>
                    <td><StatusBadge status={seller.status} label={seller.status === 'active' ? 'Aktif' : 'Ditangguhkan'} /></td>
                    <td>{formatDate(seller.createdAt)}</td>
                    <td>
                      <button
                        type="button"
                        className={seller.status === 'active' ? 'admin-action-button is-danger' : 'admin-action-button'}
                        disabled={busyAction === `seller:${seller.email}`}
                        onClick={() => onChangeStatus(seller)}
                      >
                        {busyAction === `seller:${seller.email}`
                          ? 'Menyimpan…'
                          : seller.status === 'active' ? 'Tangguhkan' : 'Aktifkan'}
                      </button>
                    </td>
                    <td>
                      <details className="admin-row-details">
                        <summary>Riwayat Seller</summary>
                        <ul>
                          {(seller.recentActivities || []).map((activity) => (
                            <li key={activity.id}>{activity.title} · {formatDate(activity.createdAt)}</li>
                          ))}
                          {!seller.recentActivities?.length && <li>Belum ada aktivitas tercatat.</li>}
                        </ul>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="admin-shop-grid">
        {shops.map((shop) => {
          const shopSellers = sellerAccounts.filter((seller) => seller.shopId === shop.id);
          const count = books.filter((book) => (
            book.shopId === shop.id && book.approvalStatus === 'approved'
          )).length;
          return (
            <article className="admin-shop-card" key={shop.id}>
              <div className="admin-shop-card-top"><span className="admin-shop-icon">▦</span><StatusBadge status={shopSellers.some((seller) => seller.status === 'active') ? 'active' : 'demo'} label={shopSellers.some((seller) => seller.status === 'active') ? 'Seller aktif' : 'Display-only'} /></div>
              <h2>{shop.name}</h2>
              <p>{shop.location}</p>
              <div className="admin-shop-stat"><strong>{count}</strong><span>buku dalam katalog</span></div>
              <small>{shopSellers.length ? `${shopSellers.length} akun Seller` : 'Tidak ada akun Seller yang dapat login'}</small>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function BookSubmissions({
  submissions: filteredSubmissions,
  loading,
  pendingCount,
  selectedSubmission,
  documents,
  documentsLoading,
  rejectionReason,
  busyAction,
  onOpen,
  onReasonChange,
  onDecision,
}) {
  const [expandedDocument, setExpandedDocument] = useState(null);
  const selectedBusy = selectedSubmission
    ? busyAction === `submission:${selectedSubmission.id}`
    : false;
  return (
    <section className="admin-submissions">
      <div className="admin-panel admin-submission-list">
        <div className="admin-panel-heading">
          <div><span className="admin-eyebrow">MODERASI KATALOG</span><h2>Semua pengajuan buku</h2><p>Periksa status pengajuan dan dokumentasi sebelum mengambil keputusan.</p></div>
          <span className="admin-submission-count">{pendingCount} pending</span>
        </div>
        {!filteredSubmissions.length && !loading ? (
          <EmptyState>Belum ada pengajuan buku yang tercatat.</EmptyState>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table admin-submission-table">
              <thead>
                <tr><th>Buku</th><th>Toko & Seller</th><th>Kategori</th><th>Tanggal pengajuan</th><th>Status</th><th>Aksi</th></tr>
              </thead>
              <tbody>
                {loading && !filteredSubmissions.length ? (
                  <tr><td className="admin-submission-loading" colSpan="6">Memuat pengajuan dari database…</td></tr>
                ) : filteredSubmissions.map((submission) => (
                  <tr key={`${submission.shopId}-${submission.id}`}>
                    <td><strong>{submission.title}</strong><small>{submission.author}</small></td>
                    <td><strong>{submission.business}</strong><small>{submission.seller?.email || submission.submittedBy || 'Identitas Seller tidak tersedia'}</small></td>
                    <td>{submission.category || '—'}</td>
                    <td>{formatDate(submission.submittedAt)}</td>
                    <td>
                      <StatusBadge
                        status={submission.approvalStatus}
                        label={BOOK_APPROVAL_BADGE_LABELS[submission.approvalStatus] || submission.approvalStatus}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="admin-action-button is-primary"
                        disabled={busyAction === `submission:${submission.id}`}
                        onClick={() => onOpen(submission.id)}
                      >
                        {busyAction === `submission:${submission.id}`
                          ? 'Memuat…'
                          : submission.approvalStatus === 'pending' ? 'Periksa detail' : 'Lihat detail'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedSubmission && (
        <article className="admin-panel admin-submission-detail">
          <div className="admin-panel-heading">
            <div><span className="admin-eyebrow">DETAIL PENGAJUAN</span><h2>{selectedSubmission.title}</h2></div>
            <StatusBadge
              status={selectedSubmission.approvalStatus === 'pending' ? 'pending' : selectedSubmission.approvalStatus}
              label={BOOK_APPROVAL_LABELS[selectedSubmission.approvalStatus] || selectedSubmission.approvalStatus}
            />
          </div>
          <div className="admin-submission-content">
            <div className="admin-submission-cover"><BookCover book={selectedSubmission} /></div>
            <dl className="admin-submission-fields">
              <div><dt>Judul buku</dt><dd>{selectedSubmission.title}</dd></div>
              <div><dt>Penulis</dt><dd>{selectedSubmission.author}</dd></div>
              <div><dt>Penerbit</dt><dd>{selectedSubmission.publisher || '—'}</dd></div>
              <div><dt>Tahun terbit</dt><dd>{selectedSubmission.year || '—'}</dd></div>
              <div><dt>Kategori</dt><dd>{selectedSubmission.category || '—'}</dd></div>
              <div><dt>Kondisi</dt><dd>{selectedSubmission.condition || '—'}</dd></div>
              <div><dt>Harga</dt><dd>{formatMoney(selectedSubmission.price)}</dd></div>
              <div><dt>Stok</dt><dd>{selectedSubmission.stock}</dd></div>
              <div><dt>Toko</dt><dd>{selectedSubmission.seller?.shopName || selectedSubmission.business}</dd></div>
              <div><dt>Seller pengaju</dt><dd>{selectedSubmission.seller?.ownerName} · {selectedSubmission.seller?.email}</dd></div>
              <div><dt>Tanggal pengajuan</dt><dd>{formatDate(selectedSubmission.submittedAt)}</dd></div>
              {selectedSubmission.rejectionReason && (
                <div className="admin-submission-description">
                  <dt>Alasan penolakan</dt><dd>{selectedSubmission.rejectionReason}</dd>
                </div>
              )}
              <div className="admin-submission-description"><dt>Deskripsi / keterangan</dt><dd>{selectedSubmission.description || 'Tidak ada deskripsi.'}</dd></div>
            </dl>
          </div>
          <section className="admin-submission-documents">
            <div className="admin-submission-documents-heading">
              <div><h3>Dokumentasi Kondisi Buku</h3><p>Foto dan video yang diunggah Seller untuk pemeriksaan fisik.</p></div>
              {documentsLoading && <span className="admin-muted">Memuat dokumentasi…</span>}
            </div>
            {!documentsLoading && !documents.length ? (
              <p className="admin-submission-no-documents">Seller belum mengunggah dokumentasi.</p>
            ) : (
              <div className="admin-document-grid">
                {documents.map((document) => (
                  <article className="admin-document-card" key={document.id}>
                    {document.kind === 'video' ? (
                      <video src={document.dataUrl} controls preload="metadata" />
                    ) : (
                      <button
                        type="button"
                        className="admin-document-image-button"
                        onClick={() => setExpandedDocument(document)}
                        aria-label={`Perbesar foto ${document.fileName}`}
                      >
                        <img src={document.dataUrl} alt={document.fileName} />
                      </button>
                    )}
                    <strong>{BOOK_DOCUMENT_LABELS[document.kind] || 'Dokumentasi'}</strong>
                    <small>{document.fileName}</small>
                  </article>
                ))}
              </div>
            )}
          </section>
          {selectedSubmission.approvalStatus === 'pending' && (
            <div className="admin-submission-actions">
              <button
                type="button"
                className="admin-action-button is-approve"
                disabled={selectedBusy}
                onClick={() => onDecision('approve')}
              >
                {selectedBusy ? 'Menyimpan…' : 'Setujui (ACC)'}
              </button>
              <label>
                Alasan penolakan wajib diisi
                <textarea
                  value={rejectionReason}
                  onChange={(event) => onReasonChange(event.target.value)}
                  rows="3"
                  maxLength="1000"
                  required
                />
              </label>
              <button
                type="button"
                className="admin-action-button is-reject"
                disabled={selectedBusy || !rejectionReason.trim()}
                onClick={() => onDecision('reject')}
              >
                {selectedBusy ? 'Menyimpan…' : 'Tolak pengajuan'}
              </button>
            </div>
          )}
        </article>
      )}
      {expandedDocument && (
        <div className="admin-document-lightbox" role="dialog" aria-modal="true" aria-label="Foto dokumentasi diperbesar" onClick={() => setExpandedDocument(null)}>
          <button type="button" className="admin-document-lightbox-close" onClick={() => setExpandedDocument(null)}>Tutup</button>
          <img
            src={expandedDocument.dataUrl}
            alt={BOOK_DOCUMENT_LABELS[expandedDocument.kind] || expandedDocument.fileName}
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}
    </section>
  );
}

function CatalogManagement({ books, busyAction, onChangeVisibility }) {
  if (!books.length) return <EmptyState>Buku tidak ditemukan.</EmptyState>;
  return (
    <section className="admin-panel admin-table-panel">
      <div className="admin-panel-heading"><div><span className="admin-eyebrow">KATALOG BERSAMA</span><h2>{books.length} buku</h2></div></div>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead><tr><th>Buku</th><th>Toko</th><th>Kategori / Tahun</th><th>Harga</th><th>Stok</th><th>Kondisi</th><th>Persetujuan / Visibilitas</th><th></th></tr></thead>
          <tbody>
            {books.map((book) => {
              const visible = book.isPublic !== false && book.archived !== true;
              return (
                <tr key={`${book.shopId}-${book.id}`}>
                  <td><strong>{book.title}</strong><small>{book.author}{book.publisher ? ` · ${book.publisher}` : ''}</small><details className="admin-row-details"><summary>Deskripsi</summary><p>{book.description || 'Tidak ada deskripsi.'}</p>{book.isbn && <p>ISBN: {book.isbn}</p>}</details></td>
                  <td>{book.business}<small>{book.businessLocation}</small></td>
                  <td>{book.category}<small>{book.year || 'Tahun tidak tercatat'}</small></td>
                  <td>{formatMoney(book.price)}</td>
                  <td>{book.stock}</td>
                  <td>{book.condition || '—'}</td>
                  <td>
                    <StatusBadge
                      status={book.approvalStatus === 'approved' ? (visible ? 'active' : 'suspended') : book.approvalStatus}
                      label={BOOK_APPROVAL_LABELS[book.approvalStatus] || (visible ? 'Tampil' : 'Disembunyikan')}
                    />
                    {book.approvalStatus === 'approved' && (
                      <small className="admin-visibility-state">
                        {visible ? 'Tampil di katalog' : 'Disembunyikan'}
                      </small>
                    )}
                  </td>
                  <td><button type="button" className="admin-action-button" disabled={busyAction === `book:${book.id}` || book.approvalStatus !== 'approved'} onClick={() => onChangeVisibility(book)}>{busyAction === `book:${book.id}` ? 'Menyimpan…' : visible ? 'Sembunyikan' : 'Tampilkan'}</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="admin-note">Menyembunyikan buku hanya mengubah visibilitas katalog; data buku dan riwayat transaksi tidak dihapus.</p>
    </section>
  );
}

function OrderManagement({ orders, orderStatus, onStatusChange }) {
  return (
    <section className="admin-panel admin-table-panel">
      <div className="admin-panel-heading"><div><span className="admin-eyebrow">TRANSAKSI CHECKOUT</span><h2>{orders.length} pesanan</h2></div>
        <label className="admin-status-filter">Status
          <select value={orderStatus} onChange={(event) => onStatusChange(event.target.value)}>
            <option value="all">Semua status</option>
            {Object.entries(STATUS_LABELS).map(([status, label]) => <option value={status} key={status}>{label}</option>)}
          </select>
        </label>
      </div>
      {!orders.length ? <EmptyState>Pesanan tidak ditemukan.</EmptyState> : (
        <div className="admin-order-list">
          {orders.map((order) => (
            <article className="admin-order-card" key={order.order_id}>
              <div className="admin-order-summary">
                <div><strong>{order.order_id}</strong><small>{order.buyerName} · {order.buyerEmail} · {formatDate(order.createdAt)}</small></div>
                <StatusBadge status={order.status} label={order.statusLabel || STATUS_LABELS[order.status] || order.status} />
                <strong>{formatMoney(order.total)}</strong>
              </div>
              <details>
                <summary>Lihat detail pesanan, penerima, dan riwayat</summary>
                <div className="admin-order-detail-grid">
                  <div><span>Nama penerima</span><strong>{order.recipientName}</strong></div>
                  <div><span>Telepon</span><strong>{order.recipientPhone}</strong></div>
                  <div><span>Alamat</span><strong>{[order.shippingAddress, order.shippingDistrict, order.shippingCity, order.shippingPostalCode].filter(Boolean).join(', ')}</strong></div>
                  <div><span>Pembayaran</span><strong>{order.paymentMethod} · {order.paymentStatus}</strong></div>
                  <div><span>Catatan</span><strong>{order.orderNote || 'Tidak ada catatan'}</strong></div>
                </div>
                <h3>Buku yang dipesan</h3>
                <ul className="admin-order-items">{order.items.map((item) => <li key={`${item.bookId}-${item.shopId}`}>{item.title} × {item.quantity}<span>{formatMoney(item.unitPrice)}</span><small>{item.business}</small></li>)}</ul>
                {order.rejectionReason && <p className="admin-rejection-note">Alasan penolakan: {order.rejectionReason}</p>}
                <h3>Riwayat status</h3>
                <ol className="admin-status-history">{order.statusHistory.map((event, index) => <li key={`${event.createdAt}-${index}`}><strong>{event.statusLabel}</strong><span>{event.actorRole} · {formatDate(event.createdAt)}</span>{event.note && <small>{event.note}</small>}</li>)}</ol>
              </details>
            </article>
          ))}
        </div>
      )}
      <p className="admin-note">Admin memantau transaksi; tindakan menerima, menolak, dan mengubah status tetap menjadi kewenangan Seller.</p>
    </section>
  );
}

function Analytics({ data }) {
  const maxRevenue = Math.max(1, ...data.monthlySales.map((item) => item.revenue));
  return (
    <div className="admin-analytics-grid">
      <article className="admin-panel admin-chart-panel">
        <div className="admin-panel-heading"><div><span className="admin-eyebrow">PENDAPATAN TERKONFIRMASI</span><h2>Penjualan enam bulan</h2></div></div>
        <div className="admin-chart admin-revenue-chart" role="img" aria-label="Grafik pendapatan dari pesanan selesai">
          {data.monthlySales.map((month) => (
            <div className="admin-chart-column" key={month.month}>
              <span>{formatMoney(month.revenue)}</span>
              <div
                className={month.revenue ? '' : 'is-empty'}
                style={{ height: `${month.revenue ? (month.revenue / maxRevenue) * 100 : 0}%` }}
              />
              <small>{month.label}</small>
            </div>
          ))}
        </div>
        <p className="admin-note">Pendapatan hanya menjumlahkan pesanan berstatus Sampai. Pesanan ditolak dan yang masih diproses tidak dihitung.</p>
      </article>
      <article className="admin-panel">
        <div className="admin-panel-heading"><div><span className="admin-eyebrow">BUKU TERJUAL</span><h2>Terlaris</h2></div></div>
        {data.bestsellers.length ? <ol className="admin-bestseller-list">{data.bestsellers.map((book) => <li key={book.bookId}><strong>{book.title}</strong><span>{book.quantity} terjual</span></li>)}</ol> : <EmptyState>Belum ada pesanan selesai.</EmptyState>}
      </article>
      <article className="admin-panel admin-analytics-kpis">
        <div><span>Buku terjual</span><strong>{data.summary.soldBooks}</strong></div>
        <div><span>Pesanan selesai</span><strong>{data.summary.completedOrderCount}</strong></div>
        <div><span>Pesanan ditolak</span><strong>{data.summary.rejectedOrderCount}</strong></div>
        <div><span>Pendapatan selesai</span><strong>{formatMoney(data.summary.revenue)}</strong></div>
      </article>
    </div>
  );
}

function ActivityLog({ activities }) {
  return (
    <section className="admin-panel admin-activity-log">
      <div className="admin-panel-heading"><div><span className="admin-eyebrow">JEJAK PERUBAHAN</span><h2>{activities.length} aktivitas terbaru</h2></div></div>
      <ActivityList activities={activities} />
    </section>
  );
}

function ActivityList({ activities }) {
  if (!activities.length) return <EmptyState>Belum ada aktivitas tercatat.</EmptyState>;
  return (
    <ul className="admin-activity-list">
      {activities.map((activity) => (
        <li key={activity.id}>
          <span className={`admin-activity-dot is-${activity.type}`} />
          <div><strong>{activity.title}</strong><p>{activity.description}</p><small>{activity.actor} · {formatDate(activity.createdAt)}</small></div>
        </li>
      ))}
    </ul>
  );
}

function StatusBadge({ status, label }) {
  return <span className={`admin-status-badge is-${status}`}>{label}</span>;
}

function EmptyState({ children }) {
  return <p className="admin-empty">{children}</p>;
}

export default AdminDashboard;

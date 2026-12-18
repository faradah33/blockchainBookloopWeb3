import { getApiRequestUrl } from './apiRequestUrl.js';

const API_BASE_URL = (import.meta.env.VITE_BOOKLOOP_API_BASE_URL || '').replace(/\/$/, '');

async function request(path, {
  method = 'POST',
  body,
  unavailableMessage = 'Layanan verifikasi sedang tidak tersedia. Silakan coba lagi.',
} = {}) {
  const url = getApiRequestUrl(path, API_BASE_URL, {
    production: import.meta.env.PROD,
    pageOrigin: window.location.origin,
  });
  let response;
  try {
    response = await fetch(url, {
      method,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(method === 'GET' ? {} : { 'X-BookLoop-Request': '1' }),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error(unavailableMessage);
  }

  let payload = {};
  try {
    payload = await response.json();
  } catch {
    if (response.status !== 204) {
      throw new Error(unavailableMessage);
    }
  }
  if (!response.ok) {
    const error = new Error(
      payload.code === 'seller_auth_not_configured'
      || payload.code === 'admin_auth_not_configured'
      || (response.status >= 500 && payload.code !== 'mao_not_configured')
        ? unavailableMessage
        : payload.message || unavailableMessage,
    );
    error.status = response.status;
    error.code = payload.code;
    throw error;
  }
  return payload;
}

export function createSellerWalletLogin(email, password) {
  return request('/api/phantom/seller/login', {
    body: { email, password },
  });
}

export function createSellerWalletNonce(publicKey) {
  return request('/api/phantom/seller/nonce', {
    body: { publicKey },
  });
}

export function verifySellerWalletSignature(proof) {
  return request('/api/phantom/seller/verify', { body: proof });
}

export function revokeSellerWalletSession() {
  return request('/api/phantom/seller/logout');
}

export function getSellerWalletSession() {
  return request('/api/phantom/seller/session', { method: 'GET' });
}

export function getPublicCatalog(filters = {}) {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      searchParams.set(key, String(value));
    }
  }
  const query = searchParams.toString();
  return request(`/api/catalog${query ? `?${query}` : ''}`, {
    method: 'GET',
    unavailableMessage: 'Layanan katalog sementara tidak dapat diakses.',
  });
}

export function getPublicBook(bookId) {
  return request(`/api/catalog/${encodeURIComponent(bookId)}`, {
    method: 'GET',
    unavailableMessage: 'Layanan katalog sementara tidak dapat diakses.',
  });
}

export function getSellerCatalog() {
  return request('/api/phantom/seller/catalog', { method: 'GET' });
}

export function getSellerOrders() {
  return request('/api/phantom/seller/orders', {
    method: 'GET',
    unavailableMessage: 'Daftar pesanan Seller sementara tidak dapat dimuat.',
  });
}

export function transitionSellerOrder(orderId, action, reason = '') {
  return request(`/api/phantom/seller/orders/${encodeURIComponent(orderId)}/actions`, {
    body: { action, ...(reason ? { reason } : {}) },
    unavailableMessage: 'Status pesanan tidak dapat diperbarui saat ini.',
  });
}

export function bootstrapSellerCatalog(legacyState) {
  return request('/api/phantom/seller/catalog/bootstrap', {
    body: { ...(legacyState ? { legacyState } : {}) },
  });
}

export function saveSellerCatalog(data) {
  return request('/api/phantom/seller/catalog', {
    method: 'PUT',
    body: data,
  });
}

export function submitSellerBook(data, bookId, documents) {
  return request('/api/phantom/seller/catalog/submission', {
    body: { catalog: data, bookId, documents },
    unavailableMessage: 'Pengajuan buku dan dokumentasi tidak dapat disimpan saat ini.',
  });
}

export function getSellerBookDocuments(bookId) {
  return request(`/api/phantom/seller/books/${encodeURIComponent(bookId)}/documents`, {
    method: 'GET',
    unavailableMessage: 'Dokumentasi buku tidak dapat dimuat saat ini.',
  });
}

export function beginSellerWalletChange(email, password) {
  return request('/api/phantom/seller/wallet/change/login', {
    body: { email, password },
  });
}

export function createSellerWalletChangeNonce(publicKey) {
  return request('/api/phantom/seller/wallet/change/nonce', {
    body: { publicKey },
  });
}

export function verifySellerWalletChange(proof) {
  return request('/api/phantom/seller/wallet/change/verify', { body: proof });
}

export function cancelSellerWalletChange() {
  return request('/api/phantom/seller/wallet/change/cancel');
}

export function loginAdminAccount(credentials) {
  return request('/api/admin/login', {
    body: credentials,
    unavailableMessage: 'Akun Admin belum dikonfigurasi di backend.',
  });
}

export function getAdminSession() {
  return request('/api/admin/session', {
    method: 'GET',
    unavailableMessage: 'Sesi Admin tidak dapat diperiksa saat ini.',
  });
}

export function revokeAdminSession() {
  return request('/api/admin/logout');
}

export function getAdminDashboard() {
  return request('/api/admin/dashboard', {
    method: 'GET',
    unavailableMessage: 'Data Dashboard Admin tidak dapat dimuat saat ini.',
  });
}

export function getAdminBookSubmissions() {
  return request('/api/admin/book-submissions', {
    method: 'GET',
    unavailableMessage: 'Pengajuan buku tidak dapat dimuat saat ini.',
  });
}

export function getAdminBookSubmission(bookId) {
  return request(`/api/admin/book-submissions/${encodeURIComponent(bookId)}`, {
    method: 'GET',
    unavailableMessage: 'Detail pengajuan buku tidak dapat dimuat saat ini.',
  });
}

export function getAdminBookSubmissionDocuments(bookId) {
  return request(`/api/admin/book-submissions/${encodeURIComponent(bookId)}/documents`, {
    method: 'GET',
    unavailableMessage: 'Dokumentasi pengajuan buku tidak dapat dimuat saat ini.',
  });
}

export function decideAdminBookSubmission(bookId, decision, reason = '') {
  return request(
    `/api/admin/book-submissions/${encodeURIComponent(bookId)}/${decision}`,
    {
      body: { ...(reason ? { reason } : {}) },
      unavailableMessage: 'Keputusan pengajuan buku tidak dapat disimpan saat ini.',
    },
  );
}

export function updateAdminBuyerStatus(email, status) {
  return request(`/api/admin/buyers/${encodeURIComponent(email)}/status`, {
    body: { status },
    unavailableMessage: 'Status akun Buyer tidak dapat diperbarui saat ini.',
  });
}

export function createAdminSeller(account) {
  return request('/api/admin/sellers', {
    body: account,
    unavailableMessage: 'Akun Seller tidak dapat dibuat saat ini.',
  });
}

export function updateAdminSellerStatus(email, status) {
  return request(`/api/admin/sellers/${encodeURIComponent(email)}/status`, {
    body: { status },
    unavailableMessage: 'Status akun Seller tidak dapat diperbarui saat ini.',
  });
}

export function updateAdminBookVisibility(bookId, visible) {
  return request(`/api/admin/books/${encodeURIComponent(bookId)}/visibility`, {
    body: { visible },
    unavailableMessage: 'Visibilitas buku tidak dapat diperbarui saat ini.',
  });
}

export function registerBuyerAccount(account) {
  return request('/api/buyer/register', { body: account });
}

export function loginBuyerAccount(credentials) {
  return request('/api/buyer/login', { body: credentials });
}

export function getBuyerSession() {
  return request('/api/buyer/session', { method: 'GET' });
}

export function revokeBuyerSession() {
  return request('/api/buyer/logout');
}

export function getBuyerDashboard() {
  return request('/api/buyer/dashboard', { method: 'GET' });
}

export function saveBuyerProfile(profile) {
  return request('/api/buyer/profile', { method: 'PUT', body: profile });
}

export function setBuyerWishlist(bookId, saved) {
  return request('/api/buyer/wishlist', { body: { bookId, saved } });
}

export function addBuyerCartItem(bookId, quantity = 1) {
  return request('/api/buyer/cart', { body: { bookId, quantity } });
}

export function removeBuyerCartItem(bookId) {
  return request(`/api/buyer/cart/${encodeURIComponent(bookId)}`, { method: 'DELETE' });
}

export function checkoutBuyerOrder(order) {
  return request('/api/buyer/checkout', { body: order });
}

export function createGuestCheckoutQuote(order) {
  return request('/api/buyer/guest/quote', { body: order });
}

export function prepareGuestCheckout(order) {
  return request('/api/buyer/guest/checkout/prepare', { body: order });
}

export function confirmGuestCheckout(order) {
  return request('/api/buyer/guest/checkout/confirm', { body: order });
}

export function trackGuestOrder(orderId, trackingToken) {
  return request(`/api/buyer/track/${encodeURIComponent(orderId)}`, {
    body: { trackingToken },
  });
}

export function getMaoStatus() {
  return request('/api/mao/status', {
    method: 'GET',
    unavailableMessage: 'Status asisten Mao tidak dapat dimuat saat ini.',
  });
}

export function getMaoConversations() {
  return request('/api/mao/conversations', {
    method: 'GET',
    unavailableMessage: 'Riwayat percakapan Mao tidak dapat dimuat saat ini.',
  });
}

export function createMaoConversation() {
  return request('/api/mao/conversations', {
    unavailableMessage: 'Percakapan Mao baru tidak dapat dibuat saat ini.',
  });
}

export function getMaoConversation(conversationId) {
  return request(`/api/mao/conversations/${encodeURIComponent(conversationId)}`, {
    method: 'GET',
    unavailableMessage: 'Percakapan Mao tidak dapat dimuat saat ini.',
  });
}

export function deleteMaoConversation(conversationId) {
  return request(`/api/mao/conversations/${encodeURIComponent(conversationId)}`, {
    method: 'DELETE',
    unavailableMessage: 'Percakapan Mao tidak dapat dihapus saat ini.',
  });
}

export function sendMaoMessage(conversationId, message) {
  return request('/api/mao/chat', {
    body: { conversationId, message },
    unavailableMessage: 'Mao tidak dapat menjawab saat ini. Coba lagi nanti.',
  });
}

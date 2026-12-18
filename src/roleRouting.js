export function authorizedPage(requestedPage, { adminUser, sellerUser }, buyerUser) {
  if (requestedPage === 'buyer-dashboard') {
    return buyerUser?.role === 'buyer' ? 'buyer-dashboard' : 'buyer-login';
  }
  if (requestedPage === 'buyer-login') {
    return buyerUser?.role === 'buyer' ? 'buyer-dashboard' : 'buyer-login';
  }

  if (requestedPage === 'admin-dashboard') {
    if (adminUser?.role === 'admin') return 'admin-dashboard';
    if (sellerUser?.role === 'seller') return 'seller-dashboard';
    return 'management-login';
  }

  if (requestedPage === 'seller-dashboard') {
    if (sellerUser?.role === 'seller') return 'seller-dashboard';
    if (adminUser?.role === 'admin') return 'admin-dashboard';
    return 'management-login';
  }

  return requestedPage;
}

export function userForPage(page, { adminUser, sellerUser }) {
  if (page === 'admin-dashboard' && adminUser?.role === 'admin') return adminUser;
  if (page === 'seller-dashboard' && sellerUser?.role === 'seller') return sellerUser;
  return null;
}

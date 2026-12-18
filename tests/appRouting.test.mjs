import assert from 'node:assert/strict';
import test from 'node:test';
import { authorizedPage, userForPage } from '../src/roleRouting.js';

const adminUser = { role: 'admin', email: 'admin@example.test' };
const sellerUser = { role: 'seller', email: 'seller@example.test', shopId: 'shop-1' };
const buyerUser = { role: 'buyer', email: 'buyer@example.test' };

test('Admin route prefers the Admin session when a Seller session also exists', () => {
  const users = { adminUser, sellerUser };

  assert.equal(authorizedPage('admin-dashboard', users, null), 'admin-dashboard');
  assert.equal(userForPage('admin-dashboard', users), adminUser);
});

test('Seller route stays on the Seller dashboard when an Admin session also exists', () => {
  const users = { adminUser, sellerUser };

  assert.equal(authorizedPage('seller-dashboard', users, null), 'seller-dashboard');
  assert.equal(userForPage('seller-dashboard', users), sellerUser);
});

test('dashboard routes fall back only to another authenticated management role', () => {
  assert.equal(authorizedPage('admin-dashboard', { sellerUser }, null), 'seller-dashboard');
  assert.equal(authorizedPage('seller-dashboard', { adminUser }, null), 'admin-dashboard');
  assert.equal(authorizedPage('admin-dashboard', {}, null), 'management-login');
});

test('Buyer login and dashboard remain isolated from management sessions', () => {
  const managementUsers = { adminUser, sellerUser };

  assert.equal(authorizedPage('buyer-login', managementUsers, null), 'buyer-login');
  assert.equal(authorizedPage('buyer-dashboard', managementUsers, buyerUser), 'buyer-dashboard');
  assert.equal(authorizedPage('buyer-dashboard', managementUsers, null), 'buyer-login');
  assert.equal(authorizedPage('buyer-dashboard', managementUsers, adminUser), 'buyer-login');
  assert.equal(authorizedPage('buyer-dashboard', managementUsers, sellerUser), 'buyer-login');
});

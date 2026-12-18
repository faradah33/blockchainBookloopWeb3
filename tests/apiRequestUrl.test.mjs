import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getApiRequestUrl } from '../src/services/apiRequestUrl.js';

test('uses the Vite API proxy path during local development when no base is set', () => {
  assert.equal(
    getApiRequestUrl('/api/buyer/session', '', { production: false }),
    '/api/buyer/session',
  );
});

test('requires a backend URL in production instead of requesting the Pages origin', () => {
  assert.throws(
    () => getApiRequestUrl('/api/buyer/session', '', {
      production: true,
      pageOrigin: 'https://faradah33.github.io',
    }),
    /VITE_BOOKLOOP_API_BASE_URL/,
  );
});

test('builds API requests against the configured backend origin', () => {
  assert.equal(
    getApiRequestUrl('/api/catalog', 'https://api.example.test/', { production: true }),
    'https://api.example.test/api/catalog',
  );
});

test('rejects insecure, path-based, and GitHub Pages backend URLs in production', () => {
  assert.throws(
    () => getApiRequestUrl('/api/catalog', 'http://api.example.test', { production: true }),
    /HTTPS/,
  );
  assert.throws(
    () => getApiRequestUrl('/api/catalog', 'https://api.example.test/api', { production: true }),
    /origin saja/,
  );
  assert.throws(
    () => getApiRequestUrl('/api/catalog', 'https://faradah33.github.io', {
      production: true,
      pageOrigin: 'https://faradah33.github.io',
    }),
    /GitHub Pages/,
  );
});

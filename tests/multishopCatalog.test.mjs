import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getInitialCatalogCounts,
  INITIAL_CATALOG_BOOKS,
  INITIAL_SHOPS,
} from '../src/data/marketplaceSeed.js';

const expectedShops = {
  'simpul-aksara': 20,
  'ruang-baca': 24,
  'lembar-lama': 22,
  'pustaka-kecil': 18,
};

const expectedCategories = {
  'ruang-baca': {
    Bisnis: 6,
    'Sains & Logika': 6,
    Pendidikan: 4,
    Hukum: 4,
    'Pemahaman Diri & Perspektif Tokoh': 4,
  },
  'lembar-lama': {
    Sejarah: 10,
    Hukum: 6,
    'Seni & Musik': 4,
    'Pemahaman Diri & Perspektif Tokoh': 2,
  },
  'pustaka-kecil': {
    Pendidikan: 8,
    'Sains & Logika': 2,
    Bisnis: 4,
    'Pemahaman Diri & Perspektif Tokoh': 4,
  },
};

test('seeds exactly 84 distinct, simulated books across the four shops', () => {
  const counts = getInitialCatalogCounts();
  assert.deepEqual(
    Object.fromEntries(counts.map((shop) => [shop.id, shop.count])),
    expectedShops,
  );
  assert.equal(INITIAL_SHOPS.length, 4);
  assert.equal(INITIAL_CATALOG_BOOKS.length, 84);
  assert.equal(new Set(INITIAL_CATALOG_BOOKS.map((book) => book.id)).size, 84);
  assert.equal(new Set(INITIAL_CATALOG_BOOKS.map((book) => book.digitalId)).size, 84);
  assert.equal(new Set(INITIAL_CATALOG_BOOKS.map((book) => book.coverVariant)).size, 84);
  assert.ok(INITIAL_CATALOG_BOOKS.every((book) => (
    book.stock === 1
    && book.isSimulation === true
    && book.title
    && book.author
    && book.publisher
    && book.description
    && book.condition
    && book.price > 0
    && book.year > 0
    && book.business
  )));
});

test('matches each new shop category allocation exactly', () => {
  for (const [shopId, expected] of Object.entries(expectedCategories)) {
    const actual = INITIAL_CATALOG_BOOKS
      .filter((book) => book.shopId === shopId)
      .reduce((totals, book) => {
        totals[book.category] = (totals[book.category] || 0) + 1;
        return totals;
      }, {});
    assert.deepEqual(actual, expected, shopId);
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getPublicCatalogPage,
  getPublicCatalogPageCount,
  PUBLIC_CATALOG_PAGE_SIZE,
  sortPublicBooks,
} from '../src/data/publicCatalog.js';
import { INITIAL_CATALOG_BOOKS } from '../src/data/marketplaceSeed.js';

test('orders the complete catalog by newest year and then title', () => {
  const orderedBooks = sortPublicBooks(INITIAL_CATALOG_BOOKS);

  assert.equal(orderedBooks.length, 84);
  assert.ok(orderedBooks.every((book, index) => (
    index === 0
    || Number(orderedBooks[index - 1].year) > Number(book.year)
    || (
      Number(orderedBooks[index - 1].year) === Number(book.year)
      && orderedBooks[index - 1].title.localeCompare(book.title, 'id-ID') <= 0
    )
  )));
});

test('pages 84 books as 18, 18, 18, 18, and 12 without overlap', () => {
  const orderedBooks = sortPublicBooks(INITIAL_CATALOG_BOOKS);
  const pageCount = getPublicCatalogPageCount(orderedBooks.length);
  const pages = Array.from({ length: pageCount }, (_, index) => (
    getPublicCatalogPage(orderedBooks, index + 1)
  ));

  assert.equal(PUBLIC_CATALOG_PAGE_SIZE, 18);
  assert.equal(pageCount, 5);
  assert.deepEqual(pages.map((page) => page.length), [18, 18, 18, 18, 12]);
  assert.equal(new Set(pages.flat().map((book) => book.id)).size, 84);
  assert.equal(getPublicCatalogPage(orderedBooks, 0).length, 0);
});

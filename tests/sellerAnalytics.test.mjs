import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMonthlyCategorySales } from '../src/data/sellerAnalytics.js';

const categories = ['History', 'Art'];
const months = [
  { year: 2026, monthIndex: 0 },
  { year: 2026, monthIndex: 1 },
];

test('monthly category totals use completed Seller sales and keep empty months at zero', () => {
  const books = [
    { id: 'history-book', category: 'History' },
    { id: 'art-book', category: 'Art' },
  ];
  const transactions = [
    {
      createdAt: '2026-01-15T12:00:00.000Z',
      paymentStatus: 'paid',
      processingStatus: 'completed',
      items: [{ bookId: 'history-book', quantity: 2 }],
    },
    {
      createdAt: '2026-01-20T12:00:00.000Z',
      paymentStatus: 'pending',
      processingStatus: 'completed',
      items: [{ bookId: 'art-book', quantity: 4 }],
    },
    {
      createdAt: '2026-01-25T12:00:00.000Z',
      paymentStatus: 'paid',
      processingStatus: 'completed',
      items: [{ bookId: 'another-shop-book', category: 'Art', quantity: 9 }],
    },
  ];

  assert.deepEqual(buildMonthlyCategorySales(months, transactions, books, categories), [
    { categoryCounts: { History: 2, Art: 0 }, source: 'actual' },
    { categoryCounts: { History: 0, Art: 0 }, source: 'empty' },
  ]);
});

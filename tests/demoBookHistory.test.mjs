import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectUsedDemoHistoryHashes,
  DEMO_BOOK_HISTORY,
  findDemoBookHistory,
} from '../src/data/demoBookHistory.js';

test('demo history catalog contains 10 to 15 unique SHA-256-shaped hashes', () => {
  const hashes = DEMO_BOOK_HISTORY.map((record) => record.hash);

  assert.ok(hashes.length >= 10 && hashes.length <= 15);
  assert.equal(new Set(hashes).size, hashes.length);
  assert.ok(hashes.every((hash) => /^[a-f0-9]{64}$/.test(hash)));
  assert.ok(DEMO_BOOK_HISTORY.every((record) => (
    record.history.length >= 1
    && record.history.length <= 4
    && record.history.every((entry) => entry.note.includes('Data Simulasi'))
  )));
});

test('history lookup normalizes a manually entered hash', () => {
  const record = DEMO_BOOK_HISTORY[0];

  assert.equal(findDemoBookHistory(`  ${record.hash.toUpperCase()}  `), record);
  assert.equal(findDemoBookHistory('f'.repeat(64)), undefined);
});

test('used history hashes retain previous assignments after book deletion', () => {
  const previouslyUsed = [DEMO_BOOK_HISTORY[0].hash];
  const books = [{ demoHistoryHash: DEMO_BOOK_HISTORY[1].hash }];

  assert.deepEqual(
    collectUsedDemoHistoryHashes(books, previouslyUsed),
    previouslyUsed.concat(DEMO_BOOK_HISTORY[1].hash),
  );
});

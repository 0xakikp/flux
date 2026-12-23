// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatRate, parseRate } from '../src/rate.ts';

test('limits show in the largest unit that keeps them exact', () => {
  assert.equal(formatRate(0), 'off');
  assert.equal(formatRate(524288000), '500M');
  assert.equal(formatRate(1536), '1.5K');
  assert.equal(formatRate(1.5 * 1024 ** 2), '1.5M');
  assert.equal(formatRate(2 * 1024 ** 3), '2G');
  assert.equal(formatRate(1000), '1000B');
});

test('a formatted limit reads back as the same number of bytes', () => {
  for (const bps of [1, 1000, 1024, 1536, 524288000, 1.25 * 1024 ** 2, 3 * 1024 ** 3, 123456789])
    assert.equal(parseRate(formatRate(bps), 'M'), bps);
});

test('both limits accept the same input; only the default unit differs', () => {
  assert.equal(parseRate('1.5M', ''), 1.5 * 1024 ** 2);
  assert.equal(parseRate('500k', 'M'), 500 * 1024);
  assert.equal(parseRate('5', 'M'), 5 * 1024 ** 2);
  assert.equal(parseRate('5', ''), 5);
  assert.equal(parseRate('5B', 'M'), 5);
  assert.equal(parseRate('2 MB/s', ''), 2 * 1024 ** 2);
  assert.equal(parseRate('off', 'M'), 0);
  assert.equal(parseRate('0', ''), 0);
  for (const bad of ['', 'fast', '-1M', '1e9', '5T', '1.2.3K']) assert.equal(parseRate(bad, 'M'), null);
});

// Run after npm run build. The engine's rate parser must accept exactly what the app's does.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aria2Rate, parseRate } from '../dist/utils/rate.js';
import { parseRate as appParse } from '../../frontend/src/rate.ts';

test('engine and app parse limits identically', () => {
  const inputs = ['off', 'unlimited', '0', '5', '5B', '1K', '1.5M', '500k', '2G', '2 MB/s', '0.5K', '', 'x', '-1', '5T', '1e3'];
  for (const text of inputs)
    for (const unit of ['', 'K', 'M']) assert.equal(parseRate(text, unit), appParse(text, unit), text + ' / ' + unit);
});

test('the upload limit takes decimals, like the download limit', () => {
  assert.equal(parseRate('1.5M', ''), 1572864);
  assert.equal(parseRate('1.5M', 'M'), 1572864);
});

test('limits are stored in whole units aria2 accepts', () => {
  assert.equal(aria2Rate(0), '0');
  assert.equal(aria2Rate(480 * 1024), '480K');
  assert.equal(aria2Rate(1572864), '1536K');
  assert.equal(aria2Rate(2 * 1024 ** 2), '2M');
  assert.equal(aria2Rate(1000), '1000');
});

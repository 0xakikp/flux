// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tabFromKey, tabPanel } from '../src/tabModel.ts';

test('arrow keys wrap around, Home and End jump, other keys do nothing', () => {
  assert.equal(tabFromKey('ArrowRight', 0, 3), 1);
  assert.equal(tabFromKey('ArrowRight', 2, 3), 0);
  assert.equal(tabFromKey('ArrowLeft', 0, 3), 2);
  assert.equal(tabFromKey('Home', 2, 3), 0);
  assert.equal(tabFromKey('End', 0, 3), 2);
  assert.equal(tabFromKey('ArrowDown', 0, 3), null);
  assert.equal(tabFromKey('Enter', 0, 3), null);
});

test('a panel is labelled by its tab, with ids safe for names with spaces', () => {
  assert.deepEqual(tabPanel(':r1:', 'Status bar'), {
    role: 'tabpanel',
    id: ':r1:-panel-status-bar',
    'aria-labelledby': ':r1:-tab-status-bar',
  });
});

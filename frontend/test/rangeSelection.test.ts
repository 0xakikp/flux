// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rangeSelection } from '../src/queueSelection.ts';

const order = ['a', 'b', 'c', 'd', 'e'];
const ids = (set: Set<string> | null) => (set ? [...set].sort() : set);

test('Shift+arrows select from the anchor, and moving back shrinks the range', () => {
  assert.deepEqual(ids(rangeSelection(order, new Set(), 'b', 'd')), ['b', 'c', 'd']);
  assert.deepEqual(ids(rangeSelection(order, new Set(), 'b', 'c')), ['b', 'c']);
  // Past the anchor the range flips direction.
  assert.deepEqual(ids(rangeSelection(order, new Set(), 'b', 'a')), ['a', 'b']);
});

test('what was selected before the range began is kept', () => {
  assert.deepEqual(ids(rangeSelection(order, new Set(['e']), 'a', 'b')), ['a', 'b', 'e']);
});

test('an anchor or row that is no longer listed selects nothing new', () => {
  assert.equal(rangeSelection(order, new Set(), 'gone', 'b'), null);
  assert.equal(rangeSelection(order, new Set(), 'a', 'gone'), null);
});

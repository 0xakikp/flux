// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { announcement } from '../src/announce.ts';

test('one change names the file; several are counted', () => {
  assert.equal(announcement(['a.iso'], []), 'a.iso finished.');
  assert.equal(announcement(['a.iso', 'b.zip'], []), '2 transfers finished.');
  assert.equal(announcement([], ['c.pkg']), 'c.pkg failed.');
  assert.equal(announcement(['a.iso'], ['c.pkg', 'd.pkg']), 'a.iso finished. 2 transfers failed.');
  assert.equal(announcement([], []), '');
});

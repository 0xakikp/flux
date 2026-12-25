// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { countdown, setupSteps } from '../src/pairingModel.ts';

test('a request counts down to the engine’s expiry, as the extension does', () => {
  const at = 1_000_000;
  assert.equal(countdown(at + 120_000, at), '2:00');
  assert.equal(countdown(at + 61_500, at), '1:02');
  assert.equal(countdown(at + 400, at), '0:01');
  assert.equal(countdown(at - 5000, at), '0:00');
  // The extension's popup uses the same arithmetic (extension/present.js), so both read alike.
  const present = readFileSync(new URL('../../extension/present.js', import.meta.url), 'utf8');
  assert.match(present, /Math\.max\(0, Math\.ceil\(\(until - now\) \/ 1000\)\)/);
});

test('the setup steps follow what the engine has seen', () => {
  const base = { reachable: true, pending: false, connected: 0, allowed: false };
  assert.deepEqual(setupSteps(base), ['current', 'waiting', 'waiting']);
  assert.deepEqual(setupSteps({ ...base, pending: true }), ['done', 'done', 'current']);
  assert.deepEqual(setupSteps({ ...base, connected: 1 }), ['done', 'done', 'waiting']);
  assert.deepEqual(setupSteps({ ...base, allowed: true }), ['done', 'done', 'done']);
});

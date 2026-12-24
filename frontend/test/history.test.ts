// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Job } from '../src/downloads.ts';
import { withKnownHistory } from '../src/history.ts';

const job = (fields: Partial<Job>) => ({ id: 'a', status: 'downloading', speed: 1, ...fields }) as Job;

test('a list refresh keeps the speed history progress messages brought', () => {
  const listed = job({ speed: 2 });
  const known = job({ speedHistory: [1, 1.5], uploadHistory: [0.1] });
  assert.deepEqual(withKnownHistory(listed, known), { ...listed, speedHistory: [1, 1.5], uploadHistory: [0.1] });
});

test('a history the engine sent wins, and nothing is invented when none is known', () => {
  const fresh = job({ speedHistory: [3] });
  assert.equal(withKnownHistory(fresh, job({ speedHistory: [1] })), fresh);
  const listed = job({});
  assert.equal(withKnownHistory(listed, undefined), listed, 'unchanged object, so its row does not re-render');
  assert.equal(withKnownHistory(listed, job({})), listed);
});

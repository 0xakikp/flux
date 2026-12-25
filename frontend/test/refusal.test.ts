// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refusal } from '../src/refusal.ts';

test("a refused request shows the engine's sentence, not the HTTP status name", () => {
  // Fastify's HTTP errors: the status name in `error`, the sentence in `message`.
  assert.equal(
    refusal({ statusCode: 404, error: 'Not Found', message: 'The engine no longer has this source open (FLUX may have restarted). Open it again.' }),
    'The engine no longer has this source open (FLUX may have restarted). Open it again.',
  );
  // The engine's own replies: the sentence in `error`.
  assert.equal(refusal({ error: 'Tor is on for new downloads. A direct connection for this download can be chosen only in FLUX itself.' }), 'Tor is on for new downloads. A direct connection for this download can be chosen only in FLUX itself.');
  assert.equal(refusal({ statusCode: 400, error: 'Bad Request' }), 'Bad Request', 'no sentence: the status name is all there is');
  assert.equal(refusal({}), undefined);
  assert.equal(refusal(undefined), undefined);
});

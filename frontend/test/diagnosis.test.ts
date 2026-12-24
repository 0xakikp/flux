// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { count, diagnosis } from '../src/diagnosis.ts';

test('engine messages map to a sentence a person can act on', () => {
  const cases: [string, RegExp][] = [
    ['curl: (22) The requested URL returned error: 404', /could not be found/],
    ["curl: (7) Failed to connect to 127.0.0.1 port 3198 after 0 ms: Couldn't connect to server", /refused the connection/],
    ['connect ECONNREFUSED 127.0.0.1:80', /refused the connection/],
    ['curl: (28) Operation timed out after 30000 milliseconds', /timed out/],
    ['curl: (6) Could not resolve host: example.invalid', /could not be resolved/],
    ['HTTP Error 403: Forbidden', /denied access/],
    // Seen when the disk filled during a review run: curl and aria2 report it as a write failure.
    ['curl: (23) Failure writing output to destination, passed 16384 returned 4294967295', /could not be written/],
    ['Exception: [DefaultBtProgressInfoFile.cc:213] errorCode=1 Failed to write into the segment', /could not be written/],
    ['ERROR: unable to write data: [Errno 28] No space left on device', /disk is full/],
    ['errorCode=9 Not enough disk space', /disk is full/],
  ];
  for (const [message, expected] of cases) assert.match(diagnosis(message), expected, message);
  assert.equal(diagnosis('something unusual'), 'something unusual');
  assert.match(diagnosis(''), /engine log/);
});

test('counts read naturally', () => {
  assert.equal(count(1, 'seed'), '1 seed');
  assert.equal(count(0, 'seed'), '0 seeds');
  assert.equal(count(4, 'peer'), '4 peers');
  assert.equal(count(undefined, 'peer'), '— peers');
});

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
    // Lost networks and routes (docs/design/NETWORK_RECOVERY.md).
    [
      "Gave up after waiting 30 minutes for the network. Last error: curl: (7) Failed to connect to example.com port 443 after 3 ms: Couldn't connect to server",
      /^FLUX waited 30 minutes for the network, then stopped\. /,
    ],
    ['curl: (7) Failed to connect to 10.255.255.1 port 80 after 3 ms: Network is unreachable', /network is unreachable/],
    ['curl: (56) Recv failure: Connection reset by peer', /cut off/],
    ['curl: (18) transfer closed with 734003 bytes remaining to read', /cut off/],
    ['curl: (5) Could not resolve proxy: proxy.invalid', /proxy could not be reached/],
    ["curl: (97) Can't complete SOCKS5 connection to example.invalid. (4)", /proxy could not be reached/],
    ['curl: (22) The requested URL returned error: 407', /proxy asked for a login/],
    ['curl: (22) The requested URL returned error: 502 (connect ECONNREFUSED 127.0.0.1:8080)', /refused the connection/],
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

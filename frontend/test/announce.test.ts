// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { announcement, statusNews } from '../src/announce.ts';

test('one change names the file; several are counted', () => {
  assert.equal(announcement(['a.iso'], []), 'a.iso finished.');
  assert.equal(announcement(['a.iso', 'b.zip'], []), '2 transfers finished.');
  assert.equal(announcement([], ['c.pkg']), 'c.pkg failed.');
  assert.equal(announcement(['a.iso'], ['c.pkg', 'd.pkg']), 'a.iso finished. 2 transfers failed.');
  assert.equal(announcement([], []), '');
});

test('finishes and failures are news; a first sighting and a stopped export are not', () => {
  const before = new Map([
    ['a', 'downloading'],
    ['b', 'downloading'],
    ['c', 'converting'],
    ['d', 'converting'],
    ['e', 'downloading'],
  ] as const);
  const news = statusNews(before, [
    { id: 'a', filename: 'a.iso', status: 'completed', type: 'http' },
    { id: 'b', filename: 'b.zip', status: 'error', type: 'http', error: 'HTTP 404' },
    // Stopped in Media Studio: the person asked for it, so it is not read out as a failure.
    { id: 'c', filename: 'long.webm', status: 'error', type: 'convert', error: 'Cancelled by user' },
    { id: 'd', filename: 'bad.webm', status: 'error', type: 'convert', error: 'FFmpeg exited with code 1' },
    { id: 'e', filename: 'linux.iso', status: 'seeding', type: 'magnet' },
    { id: 'f', filename: 'new.zip', status: 'error', type: 'http', error: 'HTTP 404' },
  ]);
  assert.deepEqual(news, { done: ['a.iso', 'linux.iso'], failed: ['b.zip', 'bad.webm'] });
});

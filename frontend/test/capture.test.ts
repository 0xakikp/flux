// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { droppedLinks, isTorrentFile, offersCapture } from '../src/capture.ts';

test('a URI list gives its links in order, without comments or repeats', () => {
  const list = '# dragged from a browser\r\nhttps://example.org/a.iso\r\nhttps://example.org/b.zip\r\nhttps://example.org/a.iso\r\n';
  assert.deepEqual(droppedLinks(list, 'ignored https://example.org/c'), ['https://example.org/a.iso', 'https://example.org/b.zip']);
});

test('links are found in dropped text, without the punctuation around them', () => {
  const text =
    'Get it here: https://example.org/file.tar.gz. Or the torrent (magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567), ' +
    'and https://en.example.org/wiki/Flux_(physics) too; ftp://example.org/no is not taken.';
  assert.deepEqual(droppedLinks('', text), [
    'https://example.org/file.tar.gz',
    'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567',
    'https://en.example.org/wiki/Flux_(physics)',
  ]);
  assert.deepEqual(droppedLinks('', 'no links at all'), []);
});

test('only .torrent files are taken, and only drags with files or text are offered', () => {
  assert.ok(isTorrentFile('Ubuntu 24.04.TORRENT'));
  assert.ok(!isTorrentFile('notes.torrent.txt'));
  assert.ok(offersCapture(['Files']));
  assert.ok(offersCapture(['text/uri-list', 'text/plain']));
  assert.ok(!offersCapture(['application/x-moz-node']));
});

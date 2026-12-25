// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clockLength, readLinks, torrentRoute } from '../src/newDownloadModel.ts';

test('pasted text reads as one link per word, each with what it names', () => {
  assert.deepEqual(readLinks('  https://example.com/files/report%20Q3.pdf\n\nhttp://127.0.0.1:3699/media/clip.mp4 '), [
    { text: 'https://example.com/files/report%20Q3.pdf', kind: 'web', name: 'report Q3.pdf', host: 'example.com' },
    { text: 'http://127.0.0.1:3699/media/clip.mp4', kind: 'web', name: 'clip.mp4', host: '127.0.0.1' },
  ]);
  assert.deepEqual(readLinks(''), []);
  assert.deepEqual(readLinks('   \n  '), []);
});

test('a link to a page names its host, and a broken escape is kept as written', () => {
  assert.equal(readLinks('https://example.com/')[0].name, 'example.com');
  assert.equal(readLinks('https://example.com/a%E0%A4%A')[0].name, 'a%E0%A4%A');
});

test('torrents and magnets are told apart; other schemes and plain words are not links', () => {
  assert.equal(readLinks('https://example.com/linux.TORRENT')[0].kind, 'torrent');
  assert.deepEqual(readLinks('magnet:?xt=urn:btih:abc&dn=Open+Data')[0], {
    text: 'magnet:?xt=urn:btih:abc&dn=Open+Data',
    kind: 'magnet',
    name: 'Open Data',
    host: '',
  });
  assert.equal(readLinks('magnet:?xt=urn:btih:abc')[0].name, 'Magnet link');
  assert.deepEqual(
    readLinks('ftp://example.com/a.iso file:///etc/hosts not-a-link').map((l) => l.kind),
    ['invalid', 'invalid', 'invalid'],
  );
});

test('a length reads as minutes and seconds', () => {
  assert.deepEqual([0, 42, 59.9, 60, 725, 4500].map(clockLength), ['0:00', '0:42', '0:59', '1:00', '12:05', '75:00']);
});

test('a torrent with Tor on for new downloads waits for a direct choice, then for its confirmation', () => {
  const plan = (o: Partial<Parameters<typeof torrentRoute>[0]>) =>
    torrentRoute({ torrent: true, torDefault: true, direct: false, confirmed: false, ...o });
  // Not chosen: nothing can be added, and nothing would say direct.
  assert.deepEqual(plan({}), { needsChoice: true, blocked: true, confirmFirst: false, useTor: undefined });
  // Chosen but not confirmed: Add asks first, still sending nothing direct.
  assert.deepEqual(plan({ direct: true }), { needsChoice: true, blocked: false, confirmFirst: true, useTor: undefined });
  // Confirmed: the one case that sends a direct connection.
  assert.deepEqual(plan({ direct: true, confirmed: true }), { needsChoice: true, blocked: false, confirmFirst: false, useTor: false });
  // A confirmation without the choice is not a choice.
  assert.equal(plan({ confirmed: true }).useTor, undefined);
  assert.equal(plan({ confirmed: true }).blocked, true);
});

test('without the Tor default, or for a web link, the torrent rule asks nothing and sends nothing', () => {
  for (const o of [
    { torrent: true, torDefault: false, direct: false, confirmed: false },
    { torrent: true, torDefault: false, direct: true, confirmed: true },
    { torrent: false, torDefault: true, direct: true, confirmed: true },
  ])
    assert.deepEqual(torrentRoute(o), { needsChoice: false, blocked: false, confirmFirst: false, useTor: undefined });
});

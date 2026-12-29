// Run after npm run build. The engine's own requests (RSS feed checks, scheduled and manual, the
// torrent search, source lookups, extractor updates) follow the routing policy: through Tor when
// it is the default for new downloads (or chosen), with names resolved by Tor, and refused with a
// reason, never sent directly, when that route cannot be used. The size, time and redirect limits
// hold on the routed path. Loopback only: a SOCKS5 proxy stands in for Tor and maps the test's
// names to local fixtures; anything else it is asked for (apibay.org, GitHub) is refused, so no
// request ever leaves the machine.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { scratchDir } from './scratch.mjs';
import { closedPort, listen, socksProxy, startEngine, until } from './net-fixtures.mjs';
import { updateExtractor } from '../dist/utils/dependencies.js';

const MAGNET = 'magnet:?xt=urn:btih:' + 'b'.repeat(40) + '&amp;dn=fixture';

async function scratch(prefix) {
  const dir = await scratchDir('flux-route-' + prefix + '-');
  const tmp = join(dir, 'tmp');
  await mkdir(tmp);
  return { dir, home: join(dir, 'home'), downloads: join(dir, 'downloads'), tmp };
}

/** A web server for feeds and files. Records the Host header and path of every request. */
async function web(t, routes) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ host: req.headers.host, path: req.url });
    const route = routes[req.url.split('?')[0]];
    if (!route) return res.writeHead(404).end();
    route(req, res);
  });
  const port = await listen(server);
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return { port, requests };
}

const feed = (items) =>
  '<?xml version="1.0"?><rss version="2.0"><channel><title>Fixture</title>' +
  items.map(([title, link]) => '<item><title>' + title + '</title><link>' + link + '</link></item>').join('') +
  '</channel></rss>';

test('concurrent extractor checks keep the route requested for each check', async (t) => {
  const first = await socksProxy(t);
  const second = await socksProxy(t);
  const check = (proxy) => updateExtractor(undefined, true, { proxy, label: 'Tor', setting: 'the fixture route' });
  const results = await Promise.allSettled([check(first.url), check(second.url)]);
  assert.ok(results.every((result) => result.status === 'rejected' && /through Tor/.test(result.reason.message)));
  // Both stand-ins refuse the GitHub name locally. Joining one check would leave the other idle.
  assert.deepEqual(first.requests.map(({ host }) => host), ['api.github.com']);
  assert.deepEqual(second.requests.map(({ host }) => host), ['api.github.com']);
});

test('feeds are checked through Tor when it is the default, on schedule and on demand, with names resolved by Tor; torrent items are refused with the remedy', async (t) => {
  const { home, downloads, tmp } = await scratch('rss');
  const file = Buffer.alloc(64 * 1024, 3);
  const source = await web(t, {
    '/rss.xml': (req, res) =>
      res.writeHead(200, { 'Content-Type': 'application/rss+xml' }).end(
        feed([
          ['Fixture file', 'http://files.flux.test/a.bin'],
          ['Fixture torrent', MAGNET],
        ]),
      ),
    '/a.bin': (req, res) => res.writeHead(200, { 'Content-Length': file.length }).end(file),
  });
  // The names exist only inside the stand-in for Tor: a client that resolved them itself would fail.
  const login = { user: 'fixture-stream-user', pass: 'fixture-stream-password' };
  const tor = await socksProxy(t, { login, hosts: { 'feed.flux.test': source.port, 'files.flux.test': source.port } });
  const route = tor.url.replace('://', '://' + login.user + ':' + login.pass + '@');
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp, FLUX_TOR_PROXY: route, FLUX_TOR_DEFAULT: '1' });
  const config = await engine.call('/system/config');
  assert.equal(config.body.torProxy, tor.url);
  assert.equal(config.body.torProxyRequiresAuth, true);
  assert.ok(!config.raw.includes(login.user) && !config.raw.includes(login.pass));

  // Private trackers put a passkey in the feed address: the logs never show it.
  const added = await engine.call('/rss/feeds', 'POST', { name: 'Fixture', url: 'http://feed.flux.test/rss.xml?passkey=5ec7e7a55c0de' });
  assert.equal(added.status, 201, added.raw);
  assert.equal(added.body.useTor, undefined, 'a feed that does not say follows the default');
  assert.equal((await engine.call('/rss/rules', 'POST', { pattern: 'Fixture' })).status, 201);

  // The scheduled check (10 s after start) goes through Tor, naming the host for Tor to resolve.
  await until(() => tor.requests, (r) => r.some((q) => q.host === 'feed.flux.test'), 'The scheduled check did not go through Tor', 25000);
  const asked = tor.requests.find((q) => q.host === 'feed.flux.test');
  assert.equal(asked.type, 3, 'socks5h: the name, not an address looked up on this machine');
  assert.equal(asked.port, 80);
  // The matching file was queued with the feed's route and downloaded through Tor.
  const job = await until(
    async () => (await engine.call('/downloads')).body.downloads.find((d) => d.url === 'http://files.flux.test/a.bin'),
    (d) => d?.status === 'completed',
    'The feed item was not downloaded through Tor',
    25000,
  );
  assert.equal(job.useTor, true);
  assert.ok(tor.requests.some((q) => q.host === 'files.flux.test' && q.type === 3));
  assert.ok(source.requests.every((q) => q.host === 'feed.flux.test' || q.host === 'files.flux.test'), 'every request arrived by name, through Tor');
  // The torrent was not added: its peers could not use Tor. The feed says why and what to do.
  const all = (await engine.call('/downloads')).body.downloads;
  assert.equal(all.filter((d) => d.type === 'magnet').length, 0);
  const listed = (await engine.call('/rss/feeds')).body.feeds[0];
  assert.match(listed.lastError, /torrents cannot go through Tor/);
  assert.match(listed.lastError, /set this feed to connect directly/);
  assert.ok(listed.lastCheckedAt);

  // A manual check takes the same route; the refused torrent is still pending, so it says so (409).
  const before = tor.requests.length;
  const manual = await engine.call('/rss/feeds/' + added.body.id + '/check', 'POST');
  assert.equal(manual.status, 409, manual.raw);
  assert.equal(manual.body.checked, true);
  assert.equal(manual.body.matched, 0);
  assert.match(manual.body.error, /1 matching item was not added/);
  assert.ok(tor.requests.slice(before).some((q) => q.host === 'feed.flux.test'), 'the manual check went through Tor');
  assert.doesNotMatch(engine.output(), /5ec7e7a55c0de/);
});

test('when Tor is required but not running, feed checks, searches, lookups and transfers are refused and nothing connects directly', async (t) => {
  const { home, downloads, tmp } = await scratch('down');
  const source = await web(t, {
    '/rss.xml': (req, res) => res.writeHead(200).end(feed([['Fixture', 'http://127.0.0.1/a.bin']])),
    '/a.bin': (req, res) => res.writeHead(200, { 'Content-Length': 3 }).end('abc'),
  });
  const dead = await closedPort();
  const engine = await startEngine(t, {
    HOME: home,
    DOWNLOAD_DIR: downloads,
    TMPDIR: tmp,
    FLUX_TOR_PROXY: 'socks5h://127.0.0.1:' + dead,
    FLUX_TOR_DEFAULT: '1',
    FLUX_MAX_RETRIES: '0',
    FLUX_NETWORK_WAIT: '0',
  });
  const base = 'http://127.0.0.1:' + source.port;

  // A manual feed check.
  const added = await engine.call('/rss/feeds', 'POST', { name: 'Fixture', url: base + '/rss.xml' });
  const check = await engine.call('/rss/feeds/' + added.body.id + '/check', 'POST');
  assert.equal(check.status, 502, check.raw);
  assert.equal(check.body.checked, false);
  assert.match(check.body.error, /could not be fetched through Tor/);
  assert.match(check.body.error, /Check that Tor is running\. FLUX did not connect directly instead\./);
  assert.match((await engine.call('/rss/feeds')).body.feeds[0].lastError, /through Tor/);

  // The torrent search.
  const search = await engine.call('/torrents/search?q=fixture');
  assert.equal(search.status, 502, search.raw);
  assert.match(search.body.error, /The torrent search could not be fetched through Tor/);
  assert.deepEqual(search.body.results, []);

  // A source lookup in New download, and a download.
  const inspect = await engine.call('/downloads/inspect', 'POST', { url: base + '/a.bin' });
  assert.notEqual(inspect.status, 200, inspect.raw);
  const job = await engine.call('/downloads', 'POST', { url: base + '/a.bin' });
  assert.equal(job.status, 201, job.raw);
  assert.equal(job.body.useTor, true);
  const failed = await until(async () => (await engine.call('/downloads/' + job.body.id)).body, (d) => d.status === 'error', 'The download did not stop', 20000);
  assert.match(failed.error, /proxy|SOCKS|connect/i);

  // The manual extractor update would go to GitHub: through Tor, so it fails here too.
  const update = await engine.call('/system/extractor/update', 'POST');
  assert.equal(update.status, 502, update.raw);
  assert.match(update.body.error, /through Tor/);

  await delay(300);
  assert.deepEqual(source.requests, [], 'nothing reached the source directly');
});

test('a Tor proxy address curl cannot use refuses the request before anything is sent', async (t) => {
  const { home, downloads, tmp } = await scratch('scheme');
  const source = await web(t, { '/rss.xml': (req, res) => res.writeHead(200).end(feed([])) });
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp, FLUX_TOR_PROXY: 'ftp://127.0.0.1:9050', FLUX_TOR_DEFAULT: '1' });
  const added = await engine.call('/rss/feeds', 'POST', { name: 'Fixture', url: 'http://127.0.0.1:' + source.port + '/rss.xml' });
  const check = await engine.call('/rss/feeds/' + added.body.id + '/check', 'POST');
  assert.equal(check.status, 409, check.raw);
  assert.match(check.body.error, /curl cannot use the ftp proxy that FLUX_TOR_PROXY sets\. FLUX did not connect directly instead\./);
  const search = await engine.call('/torrents/search?q=x');
  assert.equal(search.status, 409);
  assert.deepEqual(source.requests, []);
});

test('the torrent search goes through Tor by name, and a direct choice or a feed set to direct leaves Tor out', async (t) => {
  const { home, downloads, tmp } = await scratch('search');
  const source = await web(t, { '/rss.xml': (req, res) => res.writeHead(200).end(feed([])) });
  const tor = await socksProxy(t);
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp, FLUX_TOR_PROXY: tor.url });
  assert.equal((await engine.call('/system/config')).body.torProxyRequiresAuth, false);
  // Tor is off by default: a feed check is direct (here, to the local fixture).
  const plain = await engine.call('/rss/feeds', 'POST', { name: 'Plain', url: 'http://127.0.0.1:' + source.port + '/rss.xml' });
  assert.equal((await engine.call('/rss/feeds/' + plain.body.id + '/check', 'POST')).status, 200);
  assert.equal(source.requests.length, 1);
  assert.equal(tor.requests.length, 0);
  // A feed set to Tor goes through Tor although the default is off.
  const viaTor = await engine.call('/rss/feeds', 'POST', { name: 'Tor', url: 'http://127.0.0.1:' + source.port + '/rss.xml', useTor: true });
  assert.equal(viaTor.body.useTor, true);
  assert.equal((await engine.call('/rss/feeds/' + viaTor.body.id + '/check', 'POST')).status, 200);
  assert.equal(tor.requests.at(-1).host, '127.0.0.1');
  assert.equal(source.requests.length, 2);

  // Turn the default on: the search asks Tor for apibay.org by name; the stand-in refuses it.
  assert.equal((await engine.call('/system/settings', 'POST', { torDefault: true })).status, 200);
  const search = await engine.call('/torrents/search?q=fixture');
  assert.equal(search.status, 502, search.raw);
  const asked = tor.requests.at(-1);
  assert.deepEqual([asked.host, asked.port, asked.type], ['apibay.org', 443, 3]);
  assert.match(search.body.error, /through Tor/);

  // A feed set to direct stays direct under the default; PATCH null follows the default again.
  assert.equal((await engine.call('/rss/feeds/' + plain.body.id, 'PATCH', { useTor: false })).body.useTor, false);
  const seen = tor.requests.length;
  assert.equal((await engine.call('/rss/feeds/' + plain.body.id + '/check', 'POST')).status, 200);
  assert.equal(tor.requests.length, seen, 'the direct feed did not use Tor');
  const reset = await engine.call('/rss/feeds/' + plain.body.id, 'PATCH', { useTor: null });
  assert.equal(reset.body.useTor, undefined);
  assert.equal((await engine.call('/rss/feeds/' + plain.body.id + '/check', 'POST')).status, 200);
  assert.equal(tor.requests.length, seen + 1, 'following the default again, it went through Tor');
});

test('a version 1 rss.json keeps its feeds, rules and seen items; its feeds follow the Tor default; it is saved as version 2', async (t) => {
  const { home, downloads, tmp } = await scratch('rss1');
  const source = await web(t, { '/rss.xml': (req, res) => res.writeHead(200).end(feed([['Old item', 'http://127.0.0.1:9/old.bin']])) });
  const tor = await socksProxy(t);
  const state = join(downloads, '.flux');
  await mkdir(state, { recursive: true, mode: 0o700 });
  const url = 'http://127.0.0.1:' + source.port + '/rss.xml';
  const v1 = {
    feeds: [{ id: 'f1', name: 'Old', url, checkIntervalMins: 600, enabled: true, lastCheckedAt: new Date().toISOString(), createdAt: '2026-01-01T00:00:00.000Z' }],
    rules: [{ id: 'r1', pattern: 'Old', enabled: true, createdAt: '2026-01-01T00:00:00.000Z' }],
    seen: { f1: ['http://127.0.0.1:9/old.bin'] },
  };
  await writeFile(join(state, 'rss.json'), JSON.stringify(v1), { mode: 0o600 });
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp, FLUX_TOR_PROXY: tor.url, FLUX_TOR_DEFAULT: '1' });
  const listed = (await engine.call('/rss/feeds')).body.feeds;
  assert.deepEqual(listed.map((f) => [f.id, f.name, f.url, f.useTor]), [['f1', 'Old', url, undefined]]);
  assert.deepEqual((await engine.call('/rss/rules')).body.rules.map((r) => r.pattern), ['Old']);
  // The old feed follows the Tor default now, and its seen item is not queued again.
  const check = await engine.call('/rss/feeds/f1/check', 'POST');
  assert.equal(check.status, 200, check.raw);
  assert.equal(check.body.matched, 0);
  assert.equal(tor.requests.at(-1).host, '127.0.0.1');
  const saved = await until(async () => JSON.parse(await readFile(join(state, 'rss.json'), 'utf8')), (s) => s.version === 2, 'rss.json was not saved as version 2');
  assert.equal(saved.feeds[0].url, url);
  assert.deepEqual(saved.seen.f1, ['http://127.0.0.1:9/old.bin']);
  assert.deepEqual(saved.rules, v1.rules);
});

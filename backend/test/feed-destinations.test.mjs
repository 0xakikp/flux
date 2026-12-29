// Run after npm run build. F-14 (docs/SECURITY_REVIEW.md): what FLUX fetches on its own never
// reaches this Mac, link-local or multicast addresses, and reaches private ranges only for a feed
// that is itself on this Mac or the local network. That covers a feed's redirects, the items it
// adds and their redirects, a feed torrent's HTTP trackers, and the redirects of the torrent search
// and extractor update. The feed's own origin, which the person entered, is always allowed. Every
// hop is checked, names after they are resolved, and through Tor no name is resolved here.
// Loopback fixtures only. An "internal service" on another loopback port must see no request.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { scratchDir } from './scratch.mjs';
import { listen, socksProxy, startEngine, until } from './net-fixtures.mjs';
import { addressKind, checkDestination, feedPolicy, hostKind, resolver } from '../dist/utils/destinations.js';
import { FetchError, routedFetch } from '../dist/services/routed-fetch.js';
import { BandwidthGate } from '../dist/services/bandwidth.js';

async function scratch(prefix) {
  const dir = await scratchDir('flux-dest-' + prefix + '-');
  const tmp = join(dir, 'tmp');
  await mkdir(tmp);
  return { dir, home: join(dir, 'home'), downloads: join(dir, 'downloads'), tmp };
}

/** A loopback web server: `routes` by path, every request recorded. */
async function web(t, routes = {}) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ method: req.method, host: req.headers.host, path: req.url });
    const route = routes[req.url.split('?')[0]];
    if (!route) return res.writeHead(404).end();
    route(req, res);
  });
  const port = await listen(server);
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return { port, requests, base: 'http://127.0.0.1:' + port };
}

const rss = (items) =>
  '<?xml version="1.0"?><rss version="2.0"><channel><title>Fixture</title>' +
  items.map(([title, link]) => '<item><title>' + title + '</title><link>' + link.replaceAll('&', '&amp;') + '</link></item>').join('') +
  '</channel></rss>';

const file = Buffer.alloc(48 * 1024, 7);
const serveFile = (req, res) => res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': file.length }).end(req.method === 'HEAD' ? undefined : file);

/** Resolves names from `map` while a test runs, counting the lookups. */
function fakeResolver(t, map) {
  const asked = [];
  const real = resolver.lookup;
  resolver.lookup = async (name) => {
    asked.push(name);
    if (Object.hasOwn(map, name)) return map[name];
    throw Object.assign(new Error('getaddrinfo ENOTFOUND ' + name), { code: 'ENOTFOUND' });
  };
  t.after(() => (resolver.lookup = real));
  return asked;
}

test('addresses on this Mac, link-local, multicast and reserved ones are local; RFC 1918, CGNAT and ULA are private; numeric and mapped forms count', () => {
  for (const ip of ['127.0.0.1', '127.255.255.254', '0.0.0.0', '0.1.2.3', '169.254.169.254', '224.0.0.251', '239.255.255.250', '255.255.255.255', '::1', '::', 'fe80::1', 'fe80::1%en0', 'ff02::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::7f00:1', '64:ff9b::7f00:1', '[::1]'])
    assert.equal(addressKind(ip), 'local', ip);
  for (const ip of ['10.0.0.1', '172.16.0.1', '172.31.255.255', '192.168.1.1', '100.64.0.1', '100.127.255.255', 'fc00::1', 'fd12:3456::1', 'fec0::1', '::ffff:192.168.1.1', '64:ff9b::c0a8:101', '64:ff9b::10.0.0.1'])
    assert.equal(addressKind(ip), 'private', ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '192.169.0.1', '198.18.0.1', '2606:4700::1111', '::ffff:8.8.8.8'])
    assert.equal(addressKind(ip), 'public', ip);
  // Names that always mean this Mac, and IPv4 addresses in numeric forms curl and browsers accept.
  for (const host of ['localhost', 'LOCALHOST.', 'a.b.localhost', '2130706433', '0x7f.1', '0177.0.0.1', '[::1]', '[::ffff:127.0.0.1]'])
    assert.equal(hostKind(host), 'local', host);
  assert.equal(hostKind('192.168.0.1'), 'private');
  assert.equal(hostKind('feed.example'), undefined, 'a name is known only once it is resolved');
});

test('a name is checked by every address it resolves to, and the checked addresses are the ones to connect to; through a route nothing is resolved here', async (t) => {
  const asked = fakeResolver(t, {
    'rebind.flux.test': ['127.0.0.1'],
    'mixed.flux.test': ['93.184.215.14', '10.0.0.5'],
    'public.flux.test': ['93.184.215.14', '2606:2800:21f:cb07:6820:80da:af6b:8b2c'],
    'nas.flux.test': ['192.168.1.20'],
    'meta.flux.test': ['169.254.169.254'],
  });
  const open = { private: false };
  await assert.rejects(checkDestination('rebind.flux.test', 80, open, { resolve: true }), (err) => {
    assert.equal(err.status, 403);
    assert.match(err.message, /rebind\.flux\.test \(127\.0\.0\.1\)/);
    assert.match(err.message, /on this Mac/);
    return true;
  });
  await assert.rejects(checkDestination('meta.flux.test', 80, open, { resolve: true }), /169\.254\.169\.254/);
  // One address the policy does not allow is enough to refuse the name.
  await assert.rejects(checkDestination('mixed.flux.test', 443, open, { resolve: true }), /10\.0\.0\.5\).*local network/);
  assert.deepEqual(await checkDestination('mixed.flux.test', 443, { private: true }, { resolve: true }), ['93.184.215.14', '10.0.0.5']);
  assert.deepEqual(await checkDestination('public.flux.test', 443, open, { resolve: true }), ['93.184.215.14', '2606:2800:21f:cb07:6820:80da:af6b:8b2c']);
  // A private address is allowed only for a feed on the local network; this Mac never is.
  await assert.rejects(checkDestination('nas.flux.test', 80, open, { resolve: true }), /local network/);
  assert.deepEqual(await checkDestination('nas.flux.test', 80, { private: true }, { resolve: true }), ['192.168.1.20']);
  await assert.rejects(checkDestination('rebind.flux.test', 80, { private: true }, { resolve: true }), /on this Mac/);

  // Through Tor or an HTTP proxy the name goes to the route unresolved; written-out addresses and
  // localhost are still refused.
  const before = asked.length;
  assert.equal(await checkDestination('rebind.flux.test', 80, open, { resolve: false }), undefined);
  assert.equal(asked.length, before, 'no lookup on this Mac through a route');
  await assert.rejects(checkDestination('localhost', 80, open, { resolve: false }), /on this Mac/);
  await assert.rejects(checkDestination('10.1.2.3', 80, open, { resolve: false }), /local network/);
  await assert.rejects(checkDestination('[::1]', 80, open, { resolve: false }), /on this Mac/);

  // The origin the person entered is allowed whatever its address, and only that host and port.
  const feed = { private: true, origin: 'http://127.0.0.1:9117' };
  assert.deepEqual(await checkDestination('127.0.0.1', 9117, feed, { resolve: true }), ['127.0.0.1']);
  await assert.rejects(checkDestination('127.0.0.1', 9118, feed, { resolve: true }), /on this Mac/);
  await assert.rejects(checkDestination('localhost', 9117, feed, { resolve: true }), /on this Mac/);

  // A feed's policy comes from the address the person entered.
  assert.deepEqual(await feedPolicy('http://127.0.0.1:9117/api?apikey=x', true), feed);
  assert.deepEqual(await feedPolicy('http://nas.flux.test/rss', true), { private: true, origin: 'http://nas.flux.test' });
  assert.deepEqual(await feedPolicy('https://public.flux.test/rss', true), { private: false, origin: 'https://public.flux.test' });
  const counted = asked.length;
  assert.deepEqual(await feedPolicy('http://nas.flux.test/rss', false), { private: false, origin: 'http://nas.flux.test' });
  assert.equal(asked.length, counted, 'a feed through Tor is not looked up here');
});

/** A request through the gate for `lease`: plain HTTP (absolute form) or CONNECT. */
function viaGate(lease, method, target) {
  const { port } = new URL(lease.proxy);
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      method,
      path: target,
      headers: { 'Proxy-Authorization': 'Basic ' + Buffer.from(lease.user + ':' + lease.pass).toString('base64') },
    });
    req.on('connect', (res, socket) => {
      socket.destroy();
      resolve(res.statusCode);
    });
    req.on('response', (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', reject);
    req.end();
  });
}

test('the gate checks every connection of a feed transfer after resolving it, and through Tor sends the name unresolved', async (t) => {
  const internal = await web(t, { '/secret.bin': serveFile });
  const source = await web(t, { '/a.bin': serveFile });
  const asked = fakeResolver(t, { 'internal.flux.test': ['127.0.0.1'], 'nas.flux.test': ['192.168.7.7'] });
  const gate = new BandwidthGate();
  t.after(() => gate.stop());
  const refusals = [];
  const lease = await gate.open('feed-item', { destinations: { private: false, origin: source.base }, onRefused: (m) => refusals.push(m), metered: false });
  t.after(() => lease.close());

  // A name that resolves to this Mac, a written-out loopback address and localhost: refused, both
  // as a tunnel and as a plain request, before anything reaches the service.
  for (const [method, target] of [
    ['CONNECT', 'internal.flux.test:' + internal.port],
    ['GET', 'http://internal.flux.test:' + internal.port + '/secret.bin'],
    ['CONNECT', '127.0.0.1:' + internal.port],
    ['GET', 'http://localhost:' + internal.port + '/secret.bin'],
    ['CONNECT', '[::ffff:127.0.0.1]:' + internal.port],
    ['CONNECT', '2130706433:' + internal.port],
    ['CONNECT', 'nas.flux.test:80'],
  ])
    assert.equal(await viaGate(lease, method, target), 403, method + ' ' + target);
  assert.deepEqual(internal.requests, [], 'the internal service saw nothing');
  assert.ok(asked.includes('internal.flux.test'), 'the gate resolved the name itself');
  assert.match(lease.refusal(), /FLUX did not connect to nas\.flux\.test \(192\.168\.7\.7\)/);
  assert.equal(refusals.length, 7);
  // The feed's own origin is allowed.
  assert.equal(await viaGate(lease, 'GET', source.base + '/a.bin'), 200);
  assert.equal(source.requests.length, 1);

  // Through Tor (socks5h) the name goes to Tor unresolved; an address on this Mac is still refused.
  const tor = await socksProxy(t, { hosts: { 'files.flux.test': source.port } });
  const routed = await gate.open('feed-item-tor', { upstream: tor.url, destinations: { private: false }, metered: false });
  t.after(() => routed.close());
  const lookups = asked.length;
  assert.equal(await viaGate(routed, 'GET', 'http://files.flux.test/a.bin'), 200);
  assert.equal(tor.requests.at(-1).type, 3, 'socks5h: the name, not an address looked up here');
  assert.equal(asked.length, lookups, 'no lookup on this Mac');
  assert.equal(await viaGate(routed, 'CONNECT', '127.0.0.1:' + internal.port), 403);
  assert.ok(tor.requests.every((r) => r.host !== '127.0.0.1'), 'Tor was not asked for the loopback address');
  assert.deepEqual(internal.requests, []);
});

test("FLUX's own requests follow redirects one at a time and never to this Mac; the feed's origin may redirect within itself", async (t) => {
  const internal = await web(t, { '/feed.xml': (req, res) => res.writeHead(200).end(rss([])) });
  const routes = {
    '/out': (req, res) => res.writeHead(302, { Location: internal.base + '/feed.xml' }).end(),
    '/localhost': (req, res) => res.writeHead(302, { Location: 'http://localhost:' + internal.port + '/feed.xml' }).end(),
    '/inside': (req, res) => res.writeHead(301, { Location: '/feed.xml' }).end(),
    '/feed.xml': (req, res) => res.writeHead(200).end(rss([])),
  };
  for (let n = 1; n <= 4; n++) routes['/hop/' + n] = (req, res) => res.writeHead(302, { Location: n > 1 ? '/hop/' + (n - 1) : '/feed.xml' }).end();
  const feed = await web(t, routes);
  const options = { timeoutMs: 8000, maxBytes: 1 << 20, maxRedirects: 3, what: 'The feed', destinations: { private: true, origin: feed.base } };
  for (const path of ['/out', '/localhost'])
    await assert.rejects(routedFetch(feed.base + path, options), (err) => {
      assert.ok(err instanceof FetchError, String(err));
      assert.match(err.message, /^The feed was not fetched\. FLUX did not connect to (127\.0\.0\.1|localhost): that address is on this Mac/);
      return true;
    });
  assert.deepEqual(internal.requests, [], 'the redirect target saw nothing');
  const inside = await routedFetch(feed.base + '/inside', options);
  assert.equal(inside.status, 200);
  assert.match(inside.url, /\/feed\.xml$/);
  // The redirect limit holds on this path too.
  assert.equal((await routedFetch(feed.base + '/hop/3', options)).status, 200);
  await assert.rejects(routedFetch(feed.base + '/hop/4', options), /redirected more than 3 times/);
  // The torrent search and the extractor update have no origin of their own: a loopback address is refused at once.
  await assert.rejects(routedFetch(internal.base + '/feed.xml', { ...options, destinations: { private: false } }), /on this Mac/);
  assert.deepEqual(internal.requests, []);
});

test('a feed on this Mac cannot send FLUX to another local service: its redirects and items are refused, its own origin works', async (t) => {
  const { home, downloads, tmp } = await scratch('loop');
  const internal = await web(t, { '/admin/reboot.bin': serveFile, '/private/data.bin': serveFile, '/secret.bin': serveFile, '/announce': (req, res) => res.writeHead(200).end('d8:intervali60e5:peers0:e') });
  const magnet = 'magnet:?xt=urn:btih:' + 'd'.repeat(40) + '&dn=fixture&tr=' + encodeURIComponent(internal.base + '/announce');
  let source;
  source = await web(t, {
    '/rss.xml': (req, res) =>
      res.writeHead(200, { 'Content-Type': 'application/rss+xml' }).end(
        rss([
          ['Fixture one', internal.base + '/admin/reboot.bin?confirm=1'],
          ['Fixture two', 'http://localhost:' + internal.port + '/private/data.bin'],
          ['Fixture three', 'http://[::1]:' + internal.port + '/secret.bin'],
          ['Fixture own', source.base + '/own.bin'],
          ['Fixture hop', source.base + '/hop.bin'],
          ['Fixture magnet', magnet],
        ]),
      ),
    '/redirect.xml': (req, res) => res.writeHead(302, { Location: internal.base + '/admin/reboot.bin' }).end(),
    '/own.bin': serveFile,
    '/hop.bin': (req, res) => res.writeHead(302, { Location: internal.base + '/secret.bin' }).end(),
  });
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp, FLUX_MAX_RETRIES: '1', FLUX_NETWORK_WAIT: '0', FLUX_TORRENT_TIMEOUT: '1' });
  assert.equal((await engine.call('/rss/rules', 'POST', { pattern: 'Fixture' })).status, 201);

  // A feed that redirects to another local service is not followed there.
  const moved = await engine.call('/rss/feeds', 'POST', { name: 'Moved', url: source.base + '/redirect.xml' });
  const refused = await engine.call('/rss/feeds/' + moved.body.id + '/check', 'POST');
  assert.equal(refused.status, 502, refused.raw);
  assert.match(refused.body.error, /FLUX did not connect to 127\.0\.0\.1: that address is on this Mac/);

  const added = await engine.call('/rss/feeds', 'POST', { name: 'Local', url: source.base + '/rss.xml' });
  const check = await engine.call('/rss/feeds/' + added.body.id + '/check', 'POST');
  assert.equal(check.status, 409, check.raw);
  assert.equal(check.body.matched, 3, 'its own two items and the magnet were added');
  assert.match(check.body.error, /^3 matching items were not added: FLUX did not add 127\.0\.0\.1: that address is on this Mac/);

  const jobs = async () => (await engine.call('/downloads')).body.downloads;
  const own = await until(async () => (await jobs()).find((d) => d.url === source.base + '/own.bin'), (d) => d?.status === 'completed', 'The feed\'s own item was not downloaded', 20000);
  assert.equal(own.size, file.length);
  // The item on the feed's origin that redirects to another local service stops at the gate.
  const hop = await until(async () => (await jobs()).find((d) => d.url === source.base + '/hop.bin'), (d) => d?.status === 'error', 'The redirecting item did not stop', 20000);
  assert.match(hop.error, /FLUX did not connect to 127\.0\.0\.1: that address is on this Mac/);
  assert.equal(hop.retries ?? 0, 0, 'a refusal is not retried');
  // The magnet's HTTP tracker on another local port is refused at the gate, and the job log says so.
  const torrent = await until(async () => (await jobs()).find((d) => d.type === 'magnet'), Boolean, 'The magnet was not added');
  await until(async () => (await engine.call('/downloads/' + torrent.id + '/logs')).body.logs.join('\n'), (log) => /FLUX did not connect to 127\.0\.0\.1/.test(log), 'The tracker announce was not refused', 20000);
  assert.equal((await engine.call('/downloads/' + torrent.id, 'DELETE')).status, 200);

  assert.deepEqual(internal.requests, [], 'the internal service saw no request, not even a HEAD or an announce');
  assert.deepEqual(
    (await jobs()).map((d) => d.url).filter((u) => u.includes(':' + internal.port + '/')),
    [],
    'nothing pointing at it was queued',
  );
});

test('through Tor, feed items on private or loopback addresses are refused and the rest go by name, never resolved here', async (t) => {
  const { home, downloads, tmp } = await scratch('tor');
  const internal = await web(t, { '/x.bin': serveFile });
  const source = await web(t, {
    '/rss.xml': (req, res) =>
      res.writeHead(200).end(
        rss([
          ['Fixture lan', 'http://192.168.0.1/x.bin'],
          ['Fixture cgnat', 'http://100.64.0.9/x.bin'],
          ['Fixture ula', 'http://[fd00::9]/x.bin'],
          ['Fixture loop', internal.base + '/x.bin'],
          ['Fixture named', 'http://files.flux.test/a.bin'],
        ]),
      ),
    '/a.bin': serveFile,
  });
  const tor = await socksProxy(t, { hosts: { 'feed.flux.test': source.port, 'files.flux.test': source.port } });
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp, FLUX_TOR_PROXY: tor.url, FLUX_TOR_DEFAULT: '1' });
  await engine.call('/rss/rules', 'POST', { pattern: 'Fixture' });
  const added = await engine.call('/rss/feeds', 'POST', { name: 'Tor', url: 'http://feed.flux.test/rss.xml' });
  const check = await engine.call('/rss/feeds/' + added.body.id + '/check', 'POST');
  assert.equal(check.body.matched, 1, check.raw);
  assert.match(check.body.error, /^4 matching items were not added: FLUX did not add 192\.168\.0\.1: that address is on the local network, and this feed is not/);
  const job = await until(
    async () => (await engine.call('/downloads')).body.downloads.find((d) => d.url === 'http://files.flux.test/a.bin'),
    (d) => d?.status === 'completed',
    'The named item did not arrive through Tor',
    25000,
  );
  assert.equal(job.useTor, true);
  assert.ok(tor.requests.length >= 2);
  assert.ok(tor.requests.every((r) => r.type === 3 && ['feed.flux.test', 'files.flux.test'].includes(r.host)), 'only names went to Tor: ' + JSON.stringify(tor.requests));
  assert.deepEqual(internal.requests, []);
});

test('a feed item keeps its limits across a restart, and a download the person added still follows its redirects', async (t) => {
  const { home, downloads, tmp } = await scratch('saved');
  const internal = await web(t, { '/secret-auto.bin': serveFile, '/secret-person.bin': serveFile });
  const source = await web(t, {
    '/auto.bin': (req, res) => res.writeHead(302, { Location: internal.base + '/secret-auto.bin' }).end(),
    '/person.bin': (req, res) => res.writeHead(302, { Location: internal.base + '/secret-person.bin' }).end(),
  });
  const record = (id, path, extra = {}) => ({
    id, url: source.base + path, filename: id + '.bin', type: 'http', status: 'queued', progress: 0, size: 0, downloaded: 0, speed: 0,
    speedHistory: [], connections: 0, eta: 'Queued', createdAt: '2026-12-01T10:00:00.000Z', priority: 'normal', category: 'General', ...extra,
  });
  const state = join(downloads, '.flux');
  await mkdir(state, { recursive: true, mode: 0o700 });
  await writeFile(
    join(state, 'state.json'),
    JSON.stringify({
      version: 6,
      downloads: [record('job-auto', '/auto.bin', { automated: { private: true, origin: source.base } }), record('job-person', '/person.bin')],
      queue: ['job-auto', 'job-person'],
      settings: { maxConcurrent: 2, maxRetries: 0, networkWait: 0 },
    }),
    { mode: 0o600 },
  );
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp });
  const auto = await until(async () => (await engine.call('/downloads/job-auto')).body, (d) => d.status === 'error', 'The saved feed item did not stop', 20000);
  assert.match(auto.error, /FLUX did not connect to 127\.0\.0\.1/);
  assert.deepEqual(auto.automated, { private: true, origin: source.base });
  const person = await until(async () => (await engine.call('/downloads/job-person')).body, (d) => d.status === 'completed', 'The person\'s download did not follow its redirect', 20000);
  assert.equal(person.size, file.length);
  assert.ok(internal.requests.every((r) => r.path === '/secret-person.bin'), JSON.stringify(internal.requests));
  assert.ok(internal.requests.length > 0);
});

test('a feed\'s video item goes through the gate and takes only streams a proxy carries', async (t) => {
  const { dir, home, downloads, tmp } = await scratch('media');
  // A stand-in yt-dlp (found first through FLUX_TOOL_DIR) that keeps its options and connects nowhere.
  const bin = join(dir, 'bin');
  const seen = join(dir, 'yt-dlp.txt');
  await mkdir(bin);
  await writeFile(
    join(bin, 'yt-dlp'),
    '#!' + process.execPath + '\n' +
      "const fs = require('fs');\n" +
      "let input = ''; try { input = fs.readFileSync(0, 'utf8'); } catch {}\n" +
      "if (process.argv.includes('--version')) { console.log('2026.12.01'); process.exit(0); }\n" +
      'fs.appendFileSync(' + JSON.stringify(seen) + ", process.argv.slice(2).join('\\n') + '\\n' + input + '\\n');\n" +
      "process.stderr.write('ERROR: [generic] fixture: no stream here\\n'); process.exit(1);\n",
  );
  await chmod(join(bin, 'yt-dlp'), 0o755);
  let source;
  source = await web(t, { '/rss.xml': (req, res) => res.writeHead(200).end(rss([['Fixture video', source.base + '/live.m3u8']])) });
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp, FLUX_TOOL_DIR: bin, FLUX_MAX_RETRIES: '0', FLUX_NETWORK_WAIT: '0' });
  assert.equal((await engine.call('/rss/rules', 'POST', { pattern: 'Fixture' })).status, 201);
  const feed = await engine.call('/rss/feeds', 'POST', { name: 'Videos', url: source.base + '/rss.xml' });
  const check = await engine.call('/rss/feeds/' + feed.body.id + '/check', 'POST');
  assert.equal(check.status, 200, check.raw);
  const job = await until(async () => (await engine.call('/downloads')).body.downloads.find((d) => d.url === source.base + '/live.m3u8'), (d) => d?.status === 'error', 'The feed\'s video did not run', 20000);
  assert.equal(job.type, 'youtube');
  const options = await readFile(seen, 'utf8');
  // Through the engine's loopback gate, with a login for this one transfer.
  assert.match(options, /^--proxy '?http:\/\/[^:@\s]+:[^@\s']+@127\.0\.0\.1:\d+'?$/m);
  // Every choice in the format selector is limited to protocols a proxy can carry.
  const selector = options.match(/^(?:-f|--format)\s*\n?\s*"?([^\n"]+)/m)?.[1];
  assert.ok(selector, options);
  for (const choice of selector.split('/')) for (const part of choice.split('+')) assert.match(part, /\[protocol~=/, 'unlimited choice: ' + part);
});

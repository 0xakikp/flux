// Run after npm run build. The total download limit (services/bandwidth.ts): one budget shared by
// every web transfer through a loopback gate, live changes, fair shares that pass unused bandwidth
// on, chaining through a transfer's own proxy, and the version 4 state that stores the choice.
// Loopback fixtures only; every engine gets a temporary HOME and download folder.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { scratchDir } from './scratch.mjs';
import { authEnv } from './auth-env.mjs';
import { BandwidthGate, parseUpstream } from '../dist/services/bandwidth.js';

const MiB = 1048576;
const block = Buffer.alloc(64 * 1024);
for (let i = 0; i < block.length; i++) block[i] = i % 251;

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

/** Serves /big/<MiB>.bin as a repeating pattern, with Range; ?rate= caps each connection (a slow source). */
async function source(t) {
  const requests = [];
  const sent = { bytes: 0 };
  const server = http.createServer((req, res) => {
    requests.push({ method: req.method, url: req.url, headers: req.headers });
    const url = new URL(req.url, 'http://x');
    const m = /^\/big\/(\d+)\.bin$/.exec(url.pathname);
    if (url.pathname === '/named' && req.method === 'HEAD') return res.writeHead(405).end();
    if (!m && url.pathname !== '/named') return res.writeHead(404).end();
    const size = (m ? Number(m[1]) : Number(url.searchParams.get('mb')) || 8) * MiB;
    const rate = Number(url.searchParams.get('rate')) || 0;
    let start = 0, end = size - 1, status = 200;
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (range) [start, end, status] = [Number(range[1]), range[2] ? Number(range[2]) : size - 1, 206];
    const headers = { 'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 };
    if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    if (url.pathname === '/named') headers['Content-Disposition'] = 'attachment; filename="named.bin"';
    res.writeHead(status, headers);
    if (req.method === 'HEAD') return res.end();
    let pos = start, given = 0;
    const began = Date.now();
    const pump = () => {
      while (pos <= end) {
        if (rate && given > (rate * (Date.now() - began)) / 1000) return void setTimeout(pump, 5);
        // Bytes follow the file offset, so a file put together from ranges can be checked.
        const offset = pos % 251;
        const n = Math.min(block.length - 251, end - pos + 1);
        const chunk = block.subarray(offset, offset + n);
        pos += n;
        given += n;
        sent.bytes += n;
        if (!res.write(chunk)) return void res.once('drain', pump);
      }
      res.end();
    };
    res.on('close', () => (pos = end + 1));
    pump();
  });
  const port = await listen(server);
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return { port, requests, sent };
}

const basic = (lease) => 'Basic ' + Buffer.from(lease.user + ':' + lease.pass).toString('base64');

/** Downloads through the gate with a raw socket and counts what arrives. */
function stream(gatePort, { auth, target, path, absolute = false }) {
  const socket = net.connect(gatePort, '127.0.0.1');
  const state = { received: 0, status: '', head: '', done: false, socket };
  let head = Buffer.alloc(0);
  let tunnelled = absolute;
  const request = () =>
    socket.write(`GET ${absolute ? 'http://' + target : ''}${path} HTTP/1.1\r\nHost: ${target}\r\n` +
      (absolute && auth ? `Proxy-Authorization: ${auth}\r\n` : '') + 'Connection: close\r\n\r\n');
  socket.on('connect', () => {
    if (absolute) return request();
    socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n` + (auth ? `Proxy-Authorization: ${auth}\r\n` : '') + '\r\n');
  });
  socket.on('data', (chunk) => {
    if (!tunnelled) {
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf('\r\n\r\n');
      if (end < 0) return;
      state.status = head.subarray(0, end).toString().split('\r\n')[0];
      if (!/ 200 /.test(state.status)) return socket.destroy();
      tunnelled = true;
      const rest = head.subarray(end + 4);
      if (rest.length) state.received += rest.length;
      return request();
    }
    if (!state.head) {
      state.head = chunk.toString('latin1', 0, Math.min(chunk.length, 200));
      if (absolute) state.status = state.head.split('\r\n')[0];
    }
    state.received += chunk.length;
  });
  state.closed = new Promise((resolve) => socket.on('close', () => ((state.done = true), resolve())));
  socket.on('error', () => {});
  return state;
}

/** Bytes per second each stream received over `ms`, after `warm` ms. */
async function measure(streams, warm, ms) {
  await delay(warm);
  const before = streams.map((s) => s.received);
  const start = Date.now();
  await delay(ms);
  const seconds = (Date.now() - start) / 1000;
  return streams.map((s, i) => (s.received - before[i]) / seconds);
}

async function gate(t) {
  const g = new BandwidthGate();
  const port = await g.start();
  t.after(() => g.stop());
  return { g, port };
}

test('the gate admits only its own transfers and relays both request forms', async (t) => {
  const { port: origin, requests } = await source(t);
  const { g, port } = await gate(t);
  const lease = await g.open('job-1');
  const target = '127.0.0.1:' + origin;

  for (const auth of [undefined, 'Basic ' + Buffer.from(lease.user + ':wrong').toString('base64'), 'Basic ' + Buffer.from('nobody:' + lease.pass).toString('base64')]) {
    const refused = stream(port, { auth, target, path: '/big/1.bin' });
    await refused.closed;
    assert.match(refused.status, /^HTTP\/1\.1 407 /);
  }
  assert.equal(requests.length, 0, 'nothing reached the source without the login');

  const tunnel = stream(port, { auth: basic(lease), target, path: '/big/1.bin' });
  await tunnel.closed;
  assert.match(tunnel.head, /^HTTP\/1\.1 200 /);
  assert.ok(tunnel.received > MiB, 'the whole file came through the tunnel');

  const plain = stream(port, { auth: basic(lease), target, path: '/big/1.bin', absolute: true });
  await plain.closed;
  assert.match(plain.status, /^HTTP\/1\.1 200 /);
  const forwarded = requests.at(-1);
  assert.equal(forwarded.url, '/big/1.bin', 'the source saw an ordinary request');
  assert.equal(forwarded.headers['proxy-authorization'], undefined, 'the login stays with the gate');
  assert.equal(forwarded.headers.connection, 'close', 'one request per connection');

  lease.close();
  const closed = stream(port, { auth: basic(lease), target, path: '/big/1.bin' });
  await closed.closed;
  assert.match(closed.status, / 407 /, 'a finished transfer\'s login stops working');
  assert.equal(parseUpstream('https://proxy.example:8443'), undefined, 'unsupported proxies are not chained');
  assert.equal(parseUpstream('socks4://127.0.0.1:1080'), undefined);
});

test('transfers share the total fairly, and an unused share goes to the others', async (t) => {
  const { port: origin } = await source(t);
  const { g, port } = await gate(t);
  const target = '127.0.0.1:' + origin;
  const open = async (n) => Promise.all(Array.from({ length: n }, (_, i) => g.open('flow-' + i)));

  // Three transfers, one connection each, 4 MiB/s in total.
  g.setLimit(4 * MiB);
  let leases = await open(3);
  let streams = leases.map((l) => stream(port, { auth: basic(l), target, path: '/big/512.bin' }));
  let rates = await measure(streams, 1200, 3000);
  let total = rates.reduce((a, b) => a + b, 0);
  t.diagnostic('3 flows at 4 MiB/s: ' + rates.map((r) => (r / MiB).toFixed(2)).join(' + ') + ' = ' + (total / MiB).toFixed(2));
  assert.ok(total > 3.2 * MiB && total < 4.8 * MiB, 'total ' + total / MiB);
  for (const r of rates) assert.ok(r > 0.6 * (total / 3) && r < 1.4 * (total / 3), 'fair share ' + r / MiB);
  for (const s of streams) s.socket.destroy();
  for (const l of leases) l.close();

  // One source is slow (0.5 MiB/s): the other two use what it leaves, more than a third each.
  g.setLimit(6 * MiB);
  leases = await open(3);
  streams = [
    stream(port, { auth: basic(leases[0]), target, path: '/big/512.bin?rate=' + 0.5 * MiB }),
    stream(port, { auth: basic(leases[1]), target, path: '/big/512.bin' }),
    stream(port, { auth: basic(leases[2]), target, path: '/big/512.bin' }),
  ];
  rates = await measure(streams, 1500, 3000);
  total = rates.reduce((a, b) => a + b, 0);
  t.diagnostic('slow + 2 fast at 6 MiB/s: ' + rates.map((r) => (r / MiB).toFixed(2)).join(' + '));
  assert.ok(rates[0] < 0.75 * MiB, 'the slow source stays slow');
  for (const r of rates.slice(1)) assert.ok(r > 2.25 * MiB, 'a fast transfer gets more than an equal third: ' + r / MiB);
  assert.ok(total < 6.9 * MiB, 'total ' + total / MiB);

  // The limit changes while they run.
  g.setLimit(1.5 * MiB);
  rates = await measure(streams, 800, 2500);
  total = rates.reduce((a, b) => a + b, 0);
  t.diagnostic('after a change to 1.5 MiB/s: ' + (total / MiB).toFixed(2));
  assert.ok(total > 1.1 * MiB && total < 1.95 * MiB, 'lowered total ' + total / MiB);
  g.setLimit(0);
  rates = await measure(streams, 500, 1000);
  assert.ok(rates[1] + rates[2] > 12 * MiB, 'no limit once it is off: ' + (rates[1] + rates[2]) / MiB);
  for (const s of streams) s.socket.destroy();
});

test('what torrents receive is taken from the total', async (t) => {
  const { port: origin } = await source(t);
  const { g, port } = await gate(t);
  g.setLimit(4 * MiB);
  g.setReserved(3 * MiB);
  const leases = await Promise.all([g.open('web-1'), g.open('web-2')]);
  const streams = leases.map((l) => stream(port, { auth: basic(l), target: '127.0.0.1:' + origin, path: '/big/512.bin' }));
  let total = (await measure(streams, 1200, 3000)).reduce((a, b) => a + b, 0);
  t.diagnostic('web total with 3 of 4 MiB/s taken by torrents: ' + (total / MiB).toFixed(2));
  assert.ok(total > 0.75 * MiB && total < 1.3 * MiB, 'web total ' + total / MiB);
  g.setReserved(0);
  total = (await measure(streams, 800, 2000)).reduce((a, b) => a + b, 0);
  assert.ok(total > 3.2 * MiB && total < 4.8 * MiB, 'the whole total once torrents stop: ' + total / MiB);
  for (const s of streams) s.socket.destroy();
});

test('a transfer that uses its own proxy is chained through it', async (t) => {
  const { port: origin, requests } = await source(t);
  const { g, port } = await gate(t);

  // A minimal SOCKS5 proxy that records the address it was asked for.
  const asked = [];
  const socks = net.createServer((client) => {
    client.once('data', () => {
      client.write(Buffer.from([5, 0]));
      client.once('data', (req) => {
        const type = req[3];
        const host = type === 3 ? req.subarray(5, 5 + req[4]).toString() : [...req.subarray(4, 8)].join('.');
        const portAt = type === 3 ? 5 + req[4] : 8;
        const targetPort = req.readUInt16BE(portAt);
        asked.push({ type, host });
        const upstream = net.connect(targetPort, '127.0.0.1', () => {
          client.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0]));
          client.pipe(upstream).pipe(client);
        });
        upstream.on('error', () => client.destroy());
      });
    });
    client.on('error', () => {});
  });
  const socksPort = await listen(socks);
  t.after(() => new Promise((resolve) => socks.close(resolve)));

  // socks5h: the name goes to the proxy unresolved (how Tor keeps lookups inside it).
  const viaSocks = await g.open('tor-job', { upstream: 'socks5h://127.0.0.1:' + socksPort });
  const a = stream(port, { auth: basic(viaSocks), target: 'localhost:' + origin, path: '/big/1.bin' });
  await a.closed;
  assert.ok(a.received > MiB);
  assert.deepEqual(asked.at(-1), { type: 3, host: 'localhost' });

  // An HTTP proxy is reached with CONNECT.
  const connects = [];
  const httpProxy = http.createServer();
  httpProxy.on('connect', (req, client) => {
    connects.push({ url: req.url, auth: req.headers['proxy-authorization'] });
    const [host, p] = req.url.split(':');
    const upstream = net.connect(Number(p), host === 'localhost' ? '127.0.0.1' : host, () => {
      client.write('HTTP/1.1 200 OK\r\n\r\n');
      client.pipe(upstream).pipe(client);
    });
    upstream.on('error', () => client.destroy());
  });
  const httpPort = await listen(httpProxy);
  t.after(() => {
    httpProxy.closeAllConnections();
    return new Promise((resolve) => httpProxy.close(resolve));
  });
  const viaHttp = await g.open('proxy-job', { upstream: 'http://me:secret@127.0.0.1:' + httpPort });
  const before = requests.length;
  const b = stream(port, { auth: basic(viaHttp), target: '127.0.0.1:' + origin, path: '/big/1.bin', absolute: true });
  await b.closed;
  assert.match(b.status, / 200 /);
  assert.equal(connects.at(-1).url, '127.0.0.1:' + origin);
  assert.equal(connects.at(-1).auth, 'Basic ' + Buffer.from('me:secret').toString('base64'), 'the proxy\'s own login is used');
  assert.equal(requests.length, before + 1);
});

// --- Engine -------------------------------------------------------------------------------------

async function freePort() {
  const probe = http.createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

async function until(read, accept, message, ms = 20000) {
  const start = Date.now();
  let value;
  while (Date.now() - start < ms) {
    value = await read();
    if (accept(value)) return value;
    await delay(150);
  }
  throw new Error(message + ': ' + JSON.stringify(value));
}

async function startEngine(t, vars) {
  const port = await freePort();
  const engine = spawn(process.execPath, [new URL('../dist/index.js', import.meta.url).pathname], {
    env: { PATH: process.env.PATH, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production', ...authEnv, ...vars },
    stdio: 'ignore',
  });
  const stop = async () => {
    if (engine.exitCode === null && engine.signalCode === null) {
      const exited = once(engine, 'exit');
      engine.kill();
      await exited;
    }
  };
  t.after(stop);
  const root = 'http://127.0.0.1:' + port + '/api/v1';
  await until(() => fetch(root + '/health').then((r) => r.ok, () => false), Boolean, 'Engine did not start', 10000);
  const call = async (path, method = 'GET', body) => {
    const res = await fetch(root + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  return { call, stop };
}

async function scratch(t) {
  const dir = await scratchDir('flux-bandwidth-');
  const home = join(dir, 'home');
  const downloads = join(dir, 'downloads');
  await mkdir(join(downloads, '.flux'), { recursive: true });
  await mkdir(home);
  return { home, downloads, state: join(downloads, '.flux', 'state.json') };
}

const expected = (bytes) => {
  const hash = createHash('sha256');
  for (let pos = 0; pos < bytes; ) {
    const offset = pos % 251;
    const n = Math.min(block.length - 251, bytes - pos);
    hash.update(block.subarray(offset, offset + n));
    pos += n;
  }
  return hash.digest('hex');
};

test('aria2 and curl transfers keep to one total, which changes while they run', async (t) => {
  const { port: origin } = await source(t);
  const { home, downloads } = await scratch(t);
  const { call } = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, FLUX_MAX_CONCURRENT: '5' });
  const set = await call('/system/settings', 'POST', { totalLimit: true, limit: '3M' });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.totalLimit, true);
  assert.equal(set.body.limitBps, 3 * MiB);

  const base = 'http://127.0.0.1:' + origin;
  const urls = [base + '/big/40.bin', base + '/big/41.bin', base + '/named?mb=42'];
  const jobs = [];
  for (const url of urls) {
    const { status, body } = await call('/downloads', 'POST', { url });
    assert.equal(status, 201, JSON.stringify(body));
    jobs.push(body.id);
  }
  const progress = async () => (await call('/downloads')).body.downloads.filter((d) => jobs.includes(d.id));
  await until(progress, (list) => list.every((d) => d.status === 'downloading' && d.downloaded > 0), 'Transfers did not start');
  await delay(2500);
  const sum = (list) => list.reduce((a, d) => a + (d.downloaded || 0), 0);
  const first = sum(await progress());
  const startedAt = Date.now();
  await delay(5000);
  const list = await progress();
  const rate = (sum(list) - first) / ((Date.now() - startedAt) / 1000);
  t.diagnostic('engine total at 3 MiB/s: ' + (rate / MiB).toFixed(2) + ' MiB/s');
  assert.ok(rate > 2.2 * MiB && rate < 3.9 * MiB, 'total ' + rate / MiB);
  assert.ok(list.every((d) => d.downloaded < 40 * MiB), 'no transfer ran free');

  // Off: the same running transfers speed up without a restart, and the files are intact.
  const off = await call('/system/speed-limit', 'POST', { limit: 'off' });
  assert.match(off.body.message, /no longer limited/);
  const done = await until(progress, (l) => l.every((d) => d.status === 'completed'), 'Transfers did not finish', 30000);
  const sizes = { [jobs[0]]: 40, [jobs[1]]: 41, [jobs[2]]: 42 };
  for (const d of done) {
    assert.equal(d.size, sizes[d.id] * MiB);
    assert.equal(createHash('sha256').update(await readFile(d.outputPath)).digest('hex'), expected(sizes[d.id] * MiB), d.filename);
  }
  assert.ok(done.some((d) => d.filename === 'named.bin'), 'the curl transfer (no HEAD) went through the gate too');
});

test('transfers through the gate still refuse an untrusted certificate', async (t) => {
  const dir = await scratchDir('flux-bandwidth-tls-');
  const key = join(dir, 'key.pem'), cert = join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  let connections = 0;
  const server = https.createServer({ key: await readFile(key), cert: await readFile(cert) }, (_, res) => res.end('unexpected'));
  server.on('connection', () => connections++);
  const tlsPort = await listen(server);
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  const { home, downloads } = await scratch(t);
  const { call } = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, FLUX_MAX_RETRIES: '0', FLUX_TOTAL_LIMIT: '1' });
  await call('/system/speed-limit', 'POST', { limit: '20M' });
  // A given filename skips the name probe, so aria2 tries first and then curl, both through the gate.
  const { body: job } = await call('/downloads', 'POST', { url: 'https://localhost:' + tlsPort + '/untrusted.pdf', filename: 'untrusted.pdf' });
  const failed = await until(async () => (await call('/downloads/' + job.id)).body, (j) => j.status === 'error', 'Expected a certificate failure');
  assert.match(failed.error, /certificate|ssl/i);
  const logs = (await call('/downloads/' + job.id + '/logs')).body.logs.join('\n');
  assert.match(logs, /SSL\/TLS handshake failure: self-signed certificate/, 'aria2 refused it');
  assert.match(logs, /curl: \(60\)/, 'then curl refused it');
  assert.ok(connections >= 2, 'both tools reached the source: ' + connections);
});

test('version 3 state loads with the total off; the choice is saved as version 4 and can be fixed', async (t) => {
  const { home, downloads, state } = await scratch(t);
  await writeFile(state, JSON.stringify({
    version: 3,
    downloads: [],
    queue: [],
    speedLimitBps: 2 * MiB,
    settings: { maxConcurrent: 2, maxRetries: 1, torDefault: false },
  }));
  const first = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads });
  const before = (await first.call('/system/config')).body;
  assert.equal(before.totalLimit, false, 'older queues keep a limit per transfer');
  assert.equal(before.limitBps, 2 * MiB);
  assert.equal(before.maxConcurrent, 2);
  assert.equal((await first.call('/system/settings', 'POST', { totalLimit: 'yes' })).status, 400);
  const limited = await first.call('/system/speed-limit', 'POST', { limit: '2M' });
  assert.match(limited.body.message, /per transfer/);
  assert.equal((await first.call('/system/settings', 'POST', { totalLimit: true })).status, 200);
  const total = await first.call('/system/speed-limit', 'POST', { limit: '2M' });
  assert.match(total.body.message, /Total download limit set to 2\.00 MB\/s, shared by all web downloads/);
  const written = await until(async () => JSON.parse(await readFile(state, 'utf8')), (s) => s.version === 4, 'Not saved as version 4');
  assert.deepEqual(written.settings, { maxConcurrent: 2, maxRetries: 1, torDefault: false, totalLimit: true });
  assert.equal(written.speedLimitBps, 2 * MiB);
  await first.stop();

  const second = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads });
  assert.equal((await second.call('/system/config')).body.totalLimit, true);
  await second.stop();

  const fixed = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, FLUX_TOTAL_LIMIT: '0' });
  const config = (await fixed.call('/system/config')).body;
  assert.equal(config.totalLimit, false, 'the variable wins');
  assert.equal(config.fixed.totalLimit, 'FLUX_TOTAL_LIMIT');
  assert.equal((await fixed.call('/system/settings', 'POST', { totalLimit: true })).status, 409);
});

// Run after npm run build. Network outage recovery (docs/design/NETWORK_RECOVERY.md): which tool
// messages count as a lost network, the waiting state that follows the automatic retries, its
// backoff and bound, that a waiting transfer frees its slot and keeps its place, that its checks
// use the transfer's own route, and that pause and remove act at once. Loopback fixtures only:
// sources and proxies that are stopped and started again on the same port. Every engine gets a
// temporary HOME and download folder.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { scratchDir } from './scratch.mjs';
import { authEnv } from './auth-env.mjs';
import { networkFailure } from '../dist/utils/network-failure.js';

const KiB = 1024;
const pattern = (size) => {
  const data = Buffer.alloc(size);
  for (let i = 0; i < size; i++) data[i] = (i * 7) % 251;
  return data;
};
const sha = (data) => createHash('sha256').update(data).digest('hex');

async function until(read, accept, message, ms = 20000) {
  const start = Date.now();
  let value;
  while (Date.now() - start < ms) {
    value = await read();
    if (accept(value)) return value;
    await delay(100);
  }
  throw new Error(message + ': ' + JSON.stringify(value));
}

async function freePort() {
  const probe = http.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/**
 * A loopback HTTP server that can be stopped (every connection cut) and started again on the
 * same port, as a source or proxy does when the network goes away and comes back.
 */
async function restartable(t, handler) {
  let server;
  let port = 0;
  const sockets = new Set();
  const requests = [];
  const start = async () => {
    server = http.createServer((req, res) => {
      requests.push({ method: req.method, url: req.url, range: req.headers.range, via: req.headers.via });
      handler(req, res);
    });
    server.on('connect', (req, socket) => {
      requests.push({ method: 'CONNECT', url: req.url });
      socket.on('error', () => {});
      const [host, p] = req.url.split(':');
      const upstream = net.connect(Number(p), host, () => {
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        socket.pipe(upstream).pipe(socket);
      });
      upstream.on('error', () => socket.destroy());
    });
    server.on('connection', (socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
    port = server.address().port;
  };
  const stop = async () => {
    if (!server?.listening) return;
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections();
    for (const socket of sockets) socket.destroy();
    await closed;
  };
  await start();
  t.after(stop);
  return { get port() { return port; }, start, stop, requests };
}

/** Serves `files` (path → Buffer) with Range support; `rate` caps bytes per second per response. */
function files(map, rate = 0) {
  return (req, res) => {
    const data = map[new URL(req.url, 'http://x').pathname];
    if (!data) return res.writeHead(404).end();
    let start = 0;
    const range = /bytes=(\d+)-/.exec(req.headers.range || '');
    if (range) start = Number(range[1]);
    const headers = { 'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': data.length - start };
    if (range) headers['Content-Range'] = `bytes ${start}-${data.length - 1}/${data.length}`;
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD') return res.end();
    if (!rate) return res.end(data.subarray(start));
    let at = start;
    const step = Math.max(1024, Math.round(rate / 10));
    const timer = setInterval(() => {
      res.write(data.subarray(at, (at += step)));
      if (at >= data.length) {
        clearInterval(timer);
        res.end();
      }
    }, 100);
    res.on('close', () => clearInterval(timer));
  };
}

/** A forward proxy for plain HTTP that marks what it forwards, so a source can tell it from a direct request. */
const VIA = '1.1 flux-test-proxy';
function forward(req, res) {
  let target;
  try {
    target = new URL(req.url);
  } catch {
    return res.writeHead(400).end();
  }
  const headers = { ...req.headers, via: VIA };
  delete headers['proxy-connection'];
  delete headers['proxy-authorization'];
  const out = http.request(target, { method: req.method, headers }, (up) => {
    res.writeHead(up.statusCode, up.headers);
    up.pipe(res);
  });
  out.on('error', () => res.destroy());
  req.pipe(out);
}

async function startEngine(t, vars) {
  const port = await freePort();
  const engine = spawn(process.execPath, [new URL('../dist/index.js', import.meta.url).pathname], {
    env: { PATH: process.env.PATH, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production', FLUX_ISOLATED: '1', ...authEnv, ...vars },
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
  const job = async (id) => (await call('/downloads/' + id)).body;
  const add = async (input) => {
    const { status, body } = await call('/downloads', 'POST', input);
    assert.equal(status, 201, JSON.stringify(body));
    return body;
  };
  const logs = async (id) => (await call('/downloads/' + id + '/logs')).body.logs.join('\n');
  return { call, job, add, logs, stop };
}

async function scratch() {
  const dir = await scratchDir('flux-network-');
  const home = join(dir, 'home');
  const downloads = join(dir, 'downloads');
  await mkdir(home);
  await mkdir(join(downloads, '.flux'), { recursive: true });
  return { home, downloads, state: join(downloads, '.flux', 'state.json') };
}

const waitingFor = (engine, id, message) =>
  until(() => engine.job(id), (j) => j.waiting === 'network' && j.status === 'queued', message);

test('curl, aria2, yt-dlp and gate messages for a lost network are told apart from other failures', () => {
  const network = {
    refused: [
      "curl: (7) Failed to connect to 127.0.0.1 port 3790 after 0 ms: Couldn't connect to server",
      'Exception: [AbstractCommand.cc:856] errorCode=1 Failed to establish connection, cause: Connection refused',
      "ERROR: [generic] x: Unable to download webpage: HTTPConnection(host='127.0.0.1', port=3790): Failed to establish a new connection: [Errno 61] Connection refused",
      'connect ECONNREFUSED 127.0.0.1:3790',
      // Through the shared limit: the tool sees the gate's 502, the gate says what happened.
      'curl: (22) The requested URL returned error: 502 (connect ECONNREFUSED 127.0.0.1:3791)',
    ],
    reset: [
      'curl: (56) Recv failure: Connection reset by peer',
      'curl: (18) transfer closed with 734003 bytes remaining to read',
      'curl: (52) Empty reply from server',
      "ERROR: unable to download video data: ('Connection aborted.', RemoteDisconnected('Remote end closed connection without response'))",
    ],
    timeout: [
      'curl: (28) Operation timed out after 30001 milliseconds with 0 bytes received',
      'curl: (28) Operation too slow. Less than 1 bytes/sec transferred the last 30 seconds',
      '  -> [AbstractCommand.cc:340] errorCode=2 Timeout.',
      "ERROR: Unable to download webpage: HTTPSConnectionPool(host='example.com', port=443): Read timed out. (read timeout=15.0)",
      'Timed out reaching the source',
    ],
    dns: [
      'curl: (6) Could not resolve host: nonexistent.invalid',
      '  -> [AbstractCommand.cc:792] errorCode=19 CUID#7 - Name resolution for nonexistent.invalid failed:Domain name not found',
      "ERROR: [generic] x: Unable to download webpage: HTTPConnection(host='nonexistent.invalid', port=80): Failed to resolve 'nonexistent.invalid' ([Errno 8] nodename nor servname provided, or not known)",
      'getaddrinfo ENOTFOUND nonexistent.invalid',
    ],
    unreachable: [
      'curl: (7) Failed to connect to 10.255.255.1 port 80 after 3 ms: Network is unreachable',
      "ERROR: Unable to download webpage: <urlopen error [Errno 65] No route to host>",
      'connect EHOSTUNREACH 10.0.0.9:80',
    ],
    proxy: [
      'curl: (5) Could not resolve proxy: proxy.invalid',
      "curl: (97) Can't complete SOCKS5 connection to example.invalid. (4)",
      "ERROR: [generic] x: Unable to download webpage: ('Unable to connect to proxy', NewConnectionError(\"HTTPConnection(host='127.0.0.1', port=3791): Failed to establish a new connection: [Errno 61] Connection refused\"))",
      "ERROR: [generic] x: Unable to download webpage: ('[Errno 1] general SOCKS server failure', Socks5Error(1, 'general SOCKS server failure'))",
      'curl: (56) CONNECT tunnel failed, response 502 (The SOCKS proxy could not connect (code 4))',
    ],
  };
  for (const [kind, messages] of Object.entries(network))
    for (const message of messages) assert.equal(networkFailure(message), kind, message);

  const other = [
    // HTTP answers in the 400s, from the source or a proxy.
    'curl: (22) The requested URL returned error: 404',
    'curl: (22) The requested URL returned error: 403',
    'curl: (22) The requested URL returned error: 407',
    'curl: (56) CONNECT tunnel failed, response 407',
    'ERROR: [generic] x: Unable to download webpage: HTTP Error 403: Forbidden',
    "ERROR: [generic] x: Unable to download webpage: ('Unable to connect to proxy', OSError('Tunnel connection failed: 407 Proxy Authentication Required'))",
    'curl: (22) The requested URL returned error: 502 (The proxy refused the connection (HTTP/1.1 407 Proxy Authentication Required))',
    '  -> [HttpSkipResponseCommand.cc:219] errorCode=3 Resource not found',
    // Logins.
    'errorCode=24 Authorization failed.',
    "curl: (97) Can't complete SOCKS5 connection to example.invalid. (2)",
    'curl: (56) CONNECT tunnel failed, response 502 (The SOCKS proxy refused the login)',
    // Disk.
    'curl: (23) Failure writing output to destination, passed 16384 returned 4294967295',
    'Exception: [DefaultBtProgressInfoFile.cc:213] errorCode=1 Failed to write into the segment',
    'ERROR: unable to write data: [Errno 28] No space left on device',
    'errorCode=9 Not enough disk space',
    'EACCES: permission denied, open',
    // Certificates, and everything else.
    'curl: (60) SSL certificate problem: self signed certificate',
    'No peers sent data for 3 seconds. Retry when the torrent has peers.',
    'curl: (22) The requested URL returned error: 503',
    'The video extractor did not report a saved file.',
    '',
  ];
  for (const message of other) assert.equal(networkFailure(message), undefined, message);
});

test('a transfer that loses its network waits without its slot, keeps its place, and resumes from its partial file', async (t) => {
  const big = pattern(1024 * KiB);
  const small = pattern(16 * KiB);
  const lost = await restartable(t, files({ '/a.bin': big }, 128 * KiB));
  // A transfer on another source that ends only when released, so it holds its slot meanwhile.
  let release;
  const released = new Promise((resolve) => (release = resolve));
  const hold = pattern(64 * KiB);
  const other = await restartable(t, (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/e.bin') return files({ '/e.bin': small })(req, res);
    res.writeHead(200, { 'Content-Length': hold.length, 'Content-Type': 'application/octet-stream' });
    if (req.method === 'HEAD') return res.end();
    // A trickle keeps the tools from timing out, and never reaches the end on its own.
    let at = 0;
    const timer = setInterval(() => at < hold.length - 8192 && res.write(hold.subarray(at, (at += 256))), 500);
    res.on('close', () => clearInterval(timer));
    void released.then(() => {
      clearInterval(timer);
      res.end(hold.subarray(at));
    });
  });
  const { home, downloads, state } = await scratch();
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, FLUX_MAX_RETRIES: '0' });
  assert.equal((await engine.call('/system/settings', 'POST', { maxConcurrent: 2 })).status, 200);
  const config = (await engine.call('/system/config')).body;
  assert.equal(config.networkWait, 30, 'waits 30 minutes by default');

  const a = await engine.add({ url: `http://127.0.0.1:${lost.port}/a.bin` });
  await until(() => engine.job(a.id), (j) => j.status === 'downloading' && j.downloaded >= 200 * KiB, 'A did not start');
  const g = await engine.add({ url: `http://127.0.0.1:${other.port}/hold.bin` });
  await until(() => engine.job(g.id), (j) => j.status === 'downloading', 'G did not start');
  const e = await engine.add({ url: `http://127.0.0.1:${other.port}/e.bin` });
  assert.equal((await engine.call('/system/settings', 'POST', { maxConcurrent: 1 })).status, 200);

  // The network goes: the source stops answering.
  await lost.stop();
  const lostAt = Date.now();
  const waiting = await waitingFor(engine, a.id, 'A did not wait for the network');
  assert.ok(waiting.downloaded > 0 && waiting.downloaded < big.length);
  assert.ok(Date.parse(waiting.nextAttemptAt) > Date.now(), 'the next check is in the future');
  assert.ok(Date.parse(waiting.waitingSince) >= lostAt - 1000);
  assert.equal(Date.parse(waiting.waitingUntil) - Date.parse(waiting.waitingSince), 30 * 60000);
  assert.equal(waiting.eta, 'Retrying', 'clients that do not know the field show a retry');
  assert.match(waiting.error, /Failed to connect|refused|reset|closed/i);
  // G holds the only slot; E waits behind A, which kept the place of a transfer that was running.
  assert.equal((await engine.job(e.id)).status, 'queued');
  const saved = await until(
    async () => JSON.parse(await readFile(state, 'utf8')),
    (s) => s.downloads.find((d) => d.id === a.id)?.waiting === 'network',
    'The wait was not saved',
  );
  assert.equal(saved.version, 5);
  assert.deepEqual(saved.queue, [a.id, e.id], 'the waiting transfer stays ahead of one that never started');
  assert.deepEqual(saved.active, [g.id, a.id]);

  // The network comes back, but the only slot is still taken: the check waits for it.
  const before = lost.requests.length;
  await lost.start();
  await until(async () => Date.now(), (now) => now > Date.parse(waiting.nextAttemptAt) + 1500, 'clock', 10000);
  assert.equal(lost.requests.length, before, 'no check ran without a free slot');
  assert.equal((await engine.job(a.id)).waiting, 'network');

  release();
  const done = await until(() => engine.job(a.id), (j) => j.status === 'completed', 'A did not resume', 30000);
  assert.equal(done.waiting, undefined);
  assert.equal(done.nextAttemptAt, undefined);
  assert.equal(done.error, undefined);
  assert.equal(sha(await readFile(done.outputPath)), sha(big), 'the file is whole');
  const resumed = lost.requests.slice(before).filter((r) => r.method === 'GET');
  assert.ok(resumed.some((r) => Number(/bytes=(\d+)-/.exec(r.range || '')?.[1]) > 0), 'resumed from the partial file: ' + JSON.stringify(resumed));
  const last = await until(() => engine.job(e.id), (j) => j.status === 'completed', 'E did not run');
  assert.ok(Date.parse(done.completedAt) <= Date.parse(last.completedAt), 'A went before E');
  const log = await engine.logs(a.id);
  assert.match(log, /Waiting for the network/);
  assert.match(log, /The network is back/);
});

test('a waiting transfer frees its slot, pauses and is removed at once, and gives up after the wait with a clear message', async (t) => {
  const dead = await freePort(); // nothing listens: every connection is refused
  const up = await restartable(t, files({ '/b.bin': pattern(32 * KiB) }));
  const { home, downloads } = await scratch();
  const engine = await startEngine(t, {
    HOME: home,
    DOWNLOAD_DIR: downloads,
    FLUX_MAX_RETRIES: '0',
    FLUX_MAX_CONCURRENT: '1',
    FLUX_NETWORK_WAIT: '0.15', // 9 seconds
  });
  const config = (await engine.call('/system/config')).body;
  assert.equal(config.networkWait, 0.15);
  assert.equal(config.fixed.networkWait, 'FLUX_NETWORK_WAIT');
  assert.equal((await engine.call('/system/settings', 'POST', { networkWait: 5 })).status, 409);

  const w = await engine.add({ url: `http://127.0.0.1:${dead}/w.bin` });
  const waiting = await waitingFor(engine, w.id, 'W did not wait');
  assert.equal(Date.parse(waiting.waitingUntil) - Date.parse(waiting.waitingSince), 9000);

  // The only slot is free while W waits.
  const b = await engine.add({ url: `http://127.0.0.1:${up.port}/b.bin` });
  await until(() => engine.job(b.id), (j) => j.status === 'completed', 'B did not run while W waited', 8000);

  const p = await engine.add({ url: `http://127.0.0.1:${dead}/p.bin` });
  await waitingFor(engine, p.id, 'P did not wait');
  const paused = Date.now();
  assert.equal((await engine.call('/downloads/' + p.id + '/pause', 'POST')).status, 200);
  const pausedJob = await engine.job(p.id);
  assert.ok(Date.now() - paused < 1000);
  assert.equal(pausedJob.status, 'paused');
  assert.equal(pausedJob.waiting, undefined);
  assert.equal(pausedJob.nextAttemptAt, undefined);

  const r = await engine.add({ url: `http://127.0.0.1:${dead}/r.bin` });
  await waitingFor(engine, r.id, 'R did not wait');
  assert.equal((await engine.call('/downloads/' + r.id, 'DELETE')).status, 200);
  assert.equal((await engine.call('/downloads/' + r.id)).status, 404);

  const failed = await until(() => engine.job(w.id), (j) => j.status === 'error', 'W kept waiting past its limit', 20000);
  const waited = Date.now() - Date.parse(waiting.waitingSince);
  assert.ok(waited >= 8500, 'waited about 9 seconds: ' + waited);
  assert.match(failed.error, /^Gave up after waiting \d+ seconds for the network\. Last error: curl: \(7\)/);
  assert.equal(failed.waiting, undefined);
  const log = await engine.logs(w.id);
  assert.match(log, /Next check in 5s\./);
  assert.match(log, /Next check in [34]s\./, 'the last check comes when the wait ends');
  assert.ok((log.match(/Checking whether the network is back/g) || []).length >= 2, log);
  assert.equal((await engine.job(p.id)).status, 'paused', 'a paused transfer is not checked');
});

test('while waiting, checks go through the transfer\'s proxy or Tor, never straight to the source', async (t) => {
  const data = pattern(48 * KiB);
  const source = await restartable(t, files({ '/c.bin': data, '/t.bin': data }));
  const proxy = await restartable(t, forward);
  await proxy.stop(); // the proxy (or Tor) is down: the route is unreachable
  const { home, downloads } = await scratch();
  const route = 'http://127.0.0.1:' + proxy.port;
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, FLUX_MAX_RETRIES: '0', FLUX_TOR_PROXY: route });
  const viaProxy = await engine.add({ url: `http://127.0.0.1:${source.port}/c.bin`, proxy: route });
  const viaTor = await engine.add({ url: `http://127.0.0.1:${source.port}/t.bin`, useTor: true });
  assert.equal(viaTor.proxy, route);
  for (const job of [viaProxy, viaTor]) await waitingFor(engine, job.id, 'The transfer did not wait for its route');
  await delay(6000); // a check has run while the route was down
  assert.match(await engine.logs(viaProxy.id), /Checking whether the network is back/);
  assert.deepEqual(source.requests, [], 'nothing reached the source around the route');

  await proxy.start();
  for (const job of [viaProxy, viaTor]) {
    const done = await until(() => engine.job(job.id), (j) => j.status === 'completed', 'The transfer did not resume', 30000);
    assert.equal(sha(await readFile(done.outputPath)), sha(data));
  }
  assert.ok(source.requests.length > 0);
  assert.deepEqual(source.requests.filter((r) => r.via !== VIA), [], 'every request came through the proxy');
  assert.match(await engine.logs(viaTor.id), /through Tor/);
});

test('with the total limit on, a proxy that the gate cannot reach is read as a lost network', async (t) => {
  // The gate answers the tool with 502; the engine reads the gate's own reason.
  const data = pattern(48 * KiB);
  const source = await restartable(t, files({ '/g.bin': data }));
  const proxy = await restartable(t, forward);
  await proxy.stop();
  const { home, downloads } = await scratch();
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, FLUX_MAX_RETRIES: '0', FLUX_TOTAL_LIMIT: '1' });
  await engine.call('/system/speed-limit', 'POST', { limit: '20M' });
  const job = await engine.add({ url: `http://127.0.0.1:${source.port}/g.bin`, filename: 'g.bin', proxy: 'http://127.0.0.1:' + proxy.port });
  const waiting = await waitingFor(engine, job.id, 'The gated transfer did not wait');
  assert.match(waiting.error, /502.*ECONNREFUSED/);
  await proxy.start();
  const done = await until(() => engine.job(job.id), (j) => j.status === 'completed', 'The gated transfer did not resume', 30000);
  assert.equal(sha(await readFile(done.outputPath)), sha(data));
  assert.deepEqual(source.requests.filter((r) => r.via !== VIA), [], 'through the proxy only');
});

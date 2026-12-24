// Run after npm run build. Recovery after the network comes back, checked on the bytes: a segmented
// transfer that loses its source twice continues its segments and the file matches; a transfer
// over a SOCKS route (how Tor is reached) that loses the route waits, never goes around it, and
// continues its partial file through it. Random data, so a segment written at the wrong place
// cannot match by chance. Loopback fixtures only; every engine gets a temporary HOME. Files stay
// small: high-throughput mode lets aria2 split an 8 MiB file into 1 MiB segments.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { scratchDir } from './scratch.mjs';
import { authEnv } from './auth-env.mjs';

const KiB = 1024;
const MiB = 1024 * KiB;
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

/** A loopback server that can be stopped (every connection cut) and started again on its port. */
async function restartable(t, create) {
  let server;
  let port = 0;
  const sockets = new Set();
  const start = async () => {
    server = create();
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
    for (const socket of sockets) socket.destroy();
    await closed;
  };
  await start();
  t.after(stop);
  return { get port() { return port; }, start, stop };
}

/** Serves one file with Range support at `rate` bytes per second per response; counts what it sends. */
function source(data, rate) {
  const seen = { requests: [], sent: 0 };
  const create = () =>
    http.createServer((req, res) => {
      const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
      const start = range ? Number(range[1]) : 0;
      const end = range && range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
      seen.requests.push({ method: req.method, start, port: req.socket.remotePort });
      const headers = { 'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 };
      if (range) headers['Content-Range'] = `bytes ${start}-${end}/${data.length}`;
      res.writeHead(range ? 206 : 200, headers);
      if (req.method === 'HEAD') return res.end();
      let at = start;
      const step = Math.max(KiB, Math.round(rate / 20));
      const timer = setInterval(() => {
        const chunk = data.subarray(at, Math.min(end + 1, at + step));
        at += chunk.length;
        seen.sent += chunk.length;
        res.write(chunk);
        if (at > end) {
          clearInterval(timer);
          res.end();
        }
      }, 50);
      res.on('close', () => clearInterval(timer));
    });
  return { create, seen };
}

/** A SOCKS5 proxy (no login, CONNECT only) that records the local port of each connection it opens. */
function socks5() {
  const outbound = new Set();
  const create = () =>
    net.createServer((client) => {
      client.on('error', () => {});
      let buffer = Buffer.alloc(0);
      let greeted = false;
      const onData = (chunk) => {
        buffer = Buffer.concat([buffer, chunk]);
        if (!greeted) {
          if (buffer.length < 2 || buffer.length < 2 + buffer[1]) return;
          buffer = buffer.subarray(2 + buffer[1]);
          client.write(Buffer.from([5, 0]));
          greeted = true;
        }
        if (buffer.length < 5) return;
        const type = buffer[3];
        const length = type === 1 ? 4 : type === 4 ? 16 : 1 + buffer[4];
        if (buffer.length < 4 + length + 2) return;
        const host = type === 1 ? [...buffer.subarray(4, 8)].join('.') : type === 3 ? buffer.toString('latin1', 5, 5 + buffer[4]) : '::1';
        const port = buffer.readUInt16BE(4 + length);
        const rest = buffer.subarray(4 + length + 2);
        client.off('data', onData);
        const upstream = net.connect(port, host, () => {
          outbound.add(upstream.localPort);
          client.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
          if (rest.length) upstream.write(rest);
          client.pipe(upstream).pipe(client);
        });
        upstream.on('error', () => client.destroy());
        client.on('close', () => upstream.destroy());
      };
      client.on('data', onData);
    });
  return { create, outbound };
}

async function startEngine(t, vars) {
  const probe = http.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  const engine = spawn(process.execPath, [new URL('../dist/index.js', import.meta.url).pathname], {
    env: { PATH: process.env.PATH, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production', FLUX_ISOLATED: '1', ...authEnv, ...vars },
    stdio: 'ignore',
  });
  t.after(async () => {
    if (engine.exitCode === null && engine.signalCode === null) {
      const exited = once(engine, 'exit');
      engine.kill();
      await exited;
    }
  });
  const root = 'http://127.0.0.1:' + port + '/api/v1';
  await until(() => fetch(root + '/health').then((r) => r.ok, () => false), Boolean, 'Engine did not start', 10000);
  const call = async (path, method = 'GET', body) => {
    const res = await fetch(root + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  return {
    call,
    job: async (id) => (await call('/downloads/' + id)).body,
    logs: async (id) => (await call('/downloads/' + id + '/logs')).body.logs.join('\n'),
    add: async (input) => {
      const { status, body } = await call('/downloads', 'POST', input);
      assert.equal(status, 201, JSON.stringify(body));
      return body;
    },
  };
}

async function scratch() {
  const dir = await scratchDir('flux-resume-');
  const home = join(dir, 'home');
  const downloads = join(dir, 'downloads');
  await mkdir(home);
  await mkdir(downloads);
  return { home, downloads };
}

const waiting = (engine, id, message) =>
  until(() => engine.job(id), (j) => j.waiting === 'network' && j.status === 'queued', message, 30000);

test('a segmented transfer that loses its source twice continues its segments and the file is whole', async (t) => {
  const data = randomBytes(8 * MiB);
  const file = source(data, 160 * KiB);
  const server = await restartable(t, file.create);
  const { home, downloads } = await scratch();
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, FLUX_MAX_RETRIES: '0' });
  assert.equal((await engine.call('/system/settings', 'POST', { highThroughput: true })).status, 200);
  const job = await engine.add({ url: `http://127.0.0.1:${server.port}/dataset.bin` });

  for (const share of [0.3, 0.65]) {
    await until(() => engine.job(job.id), (j) => j.status === 'downloading' && j.downloaded >= share * data.length, 'The transfer did not get far enough', 40000);
    await server.stop();
    const held = await waiting(engine, job.id, 'The transfer did not wait for the network');
    assert.ok(held.downloaded > 0 && held.downloaded < data.length, 'kept what it had: ' + held.downloaded);
    await delay(1500);
    await server.start();
  }
  const done = await until(() => engine.job(job.id), (j) => j.status === 'completed', 'The transfer did not finish', 60000);
  const saved = await readFile(done.outputPath);
  assert.equal(saved.length, data.length);
  assert.equal(sha(saved), sha(data), 'the file matches the source byte for byte');
  const gets = file.seen.requests.filter((r) => r.method === 'GET');
  const starts = new Set(gets.map((r) => r.start));
  assert.ok(gets.filter((r) => r.start > 0).length >= 3, 'continued from where the segments were: ' + JSON.stringify(gets));
  assert.ok(starts.size >= 3, 'more than one segment: ' + [...starts]);
  // Continuing, not starting over: what was sent again is the little that was in flight at each cut.
  assert.ok(file.seen.sent < data.length * 1.25, 'sent ' + file.seen.sent + ' bytes for a ' + data.length + '-byte file');
});

test('over a SOCKS route, a transfer that loses the route waits, never goes around it, and continues through it', async (t) => {
  const data = randomBytes(3 * MiB);
  const file = source(data, 256 * KiB);
  const origin = await restartable(t, file.create);
  const tor = socks5();
  const route = await restartable(t, tor.create);
  const { home, downloads } = await scratch();
  const engine = await startEngine(t, {
    HOME: home,
    DOWNLOAD_DIR: downloads,
    FLUX_MAX_RETRIES: '0',
    FLUX_TOR_PROXY: 'socks5h://127.0.0.1:' + route.port,
  });
  const job = await engine.add({ url: `http://127.0.0.1:${origin.port}/report.bin`, useTor: true });
  await until(() => engine.job(job.id), (j) => j.status === 'downloading' && j.downloaded >= 512 * KiB, 'The transfer did not start', 30000);

  await route.stop(); // Tor goes away; the source is still there
  const held = await waiting(engine, job.id, 'The transfer did not wait for its route');
  assert.ok(held.downloaded > 0 && held.downloaded < data.length);
  const before = file.seen.requests.length;
  await delay(7000); // at least one check runs while the route is down
  assert.match(await engine.logs(job.id), /Checking whether the network is back/);
  assert.equal(file.seen.requests.length, before, 'no request reached the source while the route was down');

  await route.start();
  const done = await until(() => engine.job(job.id), (j) => j.status === 'completed', 'The transfer did not continue', 60000);
  assert.equal(sha(await readFile(done.outputPath)), sha(data), 'the file matches the source byte for byte');
  const direct = file.seen.requests.filter((r) => !tor.outbound.has(r.port));
  assert.deepEqual(direct, [], 'every request came through the route');
  assert.ok(file.seen.requests.slice(before).some((r) => r.method === 'GET' && r.start > 0), 'continued from the partial file');
  assert.ok(file.seen.sent < data.length * 1.25, 'sent ' + file.seen.sent + ' bytes for a ' + data.length + '-byte file');
});

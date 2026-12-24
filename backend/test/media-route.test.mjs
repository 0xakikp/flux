// Run after npm run build. A media transfer with a route (Tor, or a SOCKS proxy) keeps every
// connection on that route, including the ones yt-dlp hands to FFmpeg: FFmpeg takes only http://
// proxies, so without the engine's gate a live stream would be fetched straight from the source.
// A proxy the engine cannot carry stops the transfer instead. Loopback fixtures only: a source, a
// SOCKS5 proxy that records the connections it makes, and engines with a temporary HOME.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { scratchDir } from './scratch.mjs';
import { authEnv } from './auth-env.mjs';
import { routedSelector } from '../dist/services/transfer.js';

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

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

/** A SOCKS5 proxy (no login, CONNECT only). Records the local port of every connection it opens. */
async function socks5(t) {
  const outbound = new Set();
  const sockets = new Set();
  const server = net.createServer((client) => {
    sockets.add(client);
    client.on('close', () => sockets.delete(client));
    client.on('error', () => {});
    let stage = 'greeting';
    let buffer = Buffer.alloc(0);
    const onData = (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (stage === 'greeting') {
        if (buffer.length < 2 || buffer.length < 2 + buffer[1]) return;
        buffer = buffer.subarray(2 + buffer[1]);
        client.write(Buffer.from([5, 0]));
        stage = 'request';
      }
      if (stage !== 'request' || buffer.length < 5) return;
      const type = buffer[3];
      const length = type === 1 ? 4 : type === 4 ? 16 : 1 + buffer[4];
      if (buffer.length < 4 + length + 2) return;
      const host =
        type === 1 ? [...buffer.subarray(4, 8)].join('.') : type === 3 ? buffer.toString('latin1', 5, 5 + buffer[4]) : '::1';
      const port = buffer.readUInt16BE(4 + length);
      const rest = buffer.subarray(4 + length + 2);
      stage = 'open';
      client.off('data', onData);
      const upstream = net.connect(port, host, () => {
        outbound.add(upstream.localPort);
        client.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
        if (rest.length) upstream.write(rest);
        client.pipe(upstream).pipe(client);
      });
      sockets.add(upstream);
      upstream.on('close', () => sockets.delete(upstream));
      upstream.on('error', () => client.destroy());
    };
    client.on('data', onData);
  });
  const port = await listen(server);
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    return new Promise((resolve) => server.close(resolve));
  });
  return { port, outbound };
}

/** A live HLS stream (no end tag), which yt-dlp hands to FFmpeg. Records each request's client port. */
async function liveSource(t, dir) {
  execFileSync('ffmpeg', [
    '-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'testsrc=size=96x54:rate=5', '-t', '2',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-f', 'mpegts', join(dir, 'segment.ts'),
  ]);
  const segment = await readFile(join(dir, 'segment.ts'));
  const requests = [];
  let sequence = 0;
  const server = http.createServer((req, res) => {
    requests.push({ url: req.url, port: req.socket.remotePort, ffmpeg: 'icy-metadata' in req.headers });
    if (req.url.startsWith('/live.m3u8')) {
      sequence += 1;
      const lines = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:2', '#EXT-X-MEDIA-SEQUENCE:' + sequence];
      for (let i = 0; i < 3; i++) lines.push('#EXTINF:2.0,', 'segment.ts?n=' + (sequence + i));
      return res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' }).end(lines.join('\n') + '\n');
    }
    if (req.url.startsWith('/segment.ts')) return res.writeHead(200, { 'Content-Type': 'video/mp2t' }).end(segment);
    res.writeHead(404).end();
  });
  const port = await listen(server);
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return { port, requests };
}

async function startEngine(t, vars) {
  const probe = http.createServer();
  const port = await listen(probe);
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
  const dir = await scratchDir('flux-media-route-');
  const home = join(dir, 'home');
  const downloads = join(dir, 'downloads');
  await mkdir(home);
  await mkdir(downloads);
  return { dir, home, downloads };
}

test('with a route, only streams a proxy can carry are picked, in every part of the selector', () => {
  const only = "[protocol~='^(https?|m3u8(_native)?|http_dash_segments(_generator)?|f4m|ism|mhtml)$']";
  assert.equal(routedSelector('bv*+ba/b'), `bv*${only}+ba${only}/b${only}`);
  assert.equal(routedSelector('bv*[height<=720]+ba/b[height<=720]'), `bv*[height<=720]${only}+ba${only}/b[height<=720]${only}`);
  assert.equal(routedSelector('137+140'), `137${only}+140${only}`);
});

test('a live stream over Tor reaches the source only through Tor, FFmpeg\'s requests included', async (t) => {
  const { dir, home, downloads } = await scratch();
  const tor = await socks5(t);
  const source = await liveSource(t, dir);
  const engine = await startEngine(t, {
    HOME: home,
    DOWNLOAD_DIR: downloads,
    FLUX_MAX_RETRIES: '0',
    FLUX_TOR_PROXY: 'socks5h://127.0.0.1:' + tor.port,
  });
  const job = await engine.add({ url: `http://127.0.0.1:${source.port}/live.m3u8`, type: 'youtube', useTor: true });
  // FFmpeg asks for ICY metadata on every HTTP request; yt-dlp does not.
  const fetched = () => source.requests.filter((r) => r.ffmpeg && r.url.startsWith('/segment.ts')).length >= 2;
  await until(() => fetched(), Boolean, 'FFmpeg did not fetch the stream', 45000).catch(async (err) => {
    throw new Error(err.message + '\n' + (await engine.logs(job.id)));
  });
  const direct = source.requests.filter((r) => !tor.outbound.has(r.port));
  assert.deepEqual(direct, [], 'every request came through Tor');
  assert.equal((await engine.call('/downloads/' + job.id + '?files=all', 'DELETE')).status, 200, 'the live transfer is removed');
});

test('a proxy the engine cannot pass to every media tool stops the transfer before anything reaches the source', async (t) => {
  const { dir, home, downloads } = await scratch();
  const source = await liveSource(t, dir);
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, FLUX_MAX_RETRIES: '2' });
  const job = await engine.add({ url: `http://127.0.0.1:${source.port}/live.m3u8`, type: 'youtube', proxy: 'socks4://127.0.0.1:9' });
  const failed = await until(() => engine.job(job.id), (j) => j.status === 'error', 'The transfer did not stop');
  assert.match(failed.error, /not supported for media downloads/);
  assert.equal(failed.retries ?? 0, 0, 'not retried: the same proxy would fail the same way');
  assert.deepEqual(source.requests, [], 'nothing reached the source');
});

// Run after npm run build. A web download that goes through a proxy or Tor is never turned into
// BitTorrent behind the person's back: when its link serves a torrent file, aria2 saves the file
// instead of following it (BitTorrent peers would not use the route), and the job says why and what
// to do. Without a route there is nothing to bypass, and aria2 still follows it. Loopback fixtures
// only: a source that serves a torrent naming its own loopback tracker, and a forward proxy.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { scratchDir } from './scratch.mjs';
import { authEnv } from './auth-env.mjs';

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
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
  return call;
}

test('a web download through a proxy or Tor saves a torrent file instead of starting BitTorrent; without a route it still follows', async (t) => {
  // The source: every link under /files/ answers with a torrent (no .torrent suffix), whose tracker
  // is this same server. An announce means aria2 turned the web download into BitTorrent.
  const announces = [];
  const torrentFor = (port) => {
    const announce = `http://127.0.0.1:${port}/announce`;
    const info = 'd6:lengthi16384e4:name5:x.bin12:piece lengthi16384e6:pieces20:' + 'a'.repeat(20) + 'e';
    return Buffer.from('d8:announce' + announce.length + ':' + announce + '4:info' + info + 'e');
  };
  const source = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/announce') {
      announces.push(url.searchParams.get('peer_id') || '?');
      return res.writeHead(200).end('d8:intervali60e5:peers0:e');
    }
    const body = torrentFor(source.address().port);
    res.writeHead(200, { 'Content-Type': 'application/x-bittorrent', 'Content-Length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  const sourcePort = await listen(source);
  t.after(() => {
    source.closeAllConnections();
    return new Promise((resolve) => source.close(resolve));
  });
  // A forward proxy for plain HTTP, standing in for the person's proxy and for Tor.
  const proxied = [];
  const proxy = http.createServer((req, res) => {
    proxied.push(req.method + ' ' + req.url);
    const out = http.request(new URL(req.url), { method: req.method, headers: req.headers }, (up) => {
      res.writeHead(up.statusCode, up.headers);
      up.pipe(res);
    });
    out.on('error', () => res.destroy());
    req.pipe(out);
  });
  const proxyPort = await listen(proxy);
  t.after(() => {
    proxy.closeAllConnections();
    return new Promise((resolve) => proxy.close(resolve));
  });
  const route = 'http://127.0.0.1:' + proxyPort;

  const dir = await scratchDir('flux-torrent-route-');
  const home = join(dir, 'home');
  const downloads = join(dir, 'downloads');
  await mkdir(home);
  await mkdir(join(downloads, '.flux'), { recursive: true });
  // The Tor default is on, so a download that does not say goes through "Tor" (here the proxy).
  const call = await startEngine(t, {
    HOME: home,
    DOWNLOAD_DIR: downloads,
    FLUX_MAX_RETRIES: '0',
    FLUX_TOR_DEFAULT: '1',
    FLUX_TOR_PROXY: route,
  });
  const base = `http://127.0.0.1:${sourcePort}/files/`;
  const add = async (input) => {
    const { status, body } = await call('/downloads', 'POST', input);
    assert.equal(status, 201, JSON.stringify(body));
    return body;
  };
  const viaProxy = await add({ url: base + 'listing.bin', useTor: false, proxy: route });
  const viaTor = await add({ url: base + 'mirror.bin' });
  assert.equal(viaTor.useTor, true, 'the Tor default applies');

  for (const [job, name] of [
    [viaProxy, /your proxy.*without the proxy\./],
    [viaTor, /through Tor.*without Tor\./],
  ]) {
    const done = await until(
      async () => (await call('/downloads/' + job.id)).body,
      (d) => d.status === 'completed' || d.status === 'error',
      'The routed download did not finish',
    );
    assert.equal(done.status, 'completed', done.error);
    assert.deepEqual(await readFile(done.outputPath), torrentFor(sourcePort), 'the torrent file itself was saved');
    assert.match(done.note, /^This link gave a torrent file, not the file itself\. FLUX saved it and did not start it/);
    assert.match(done.note, /"Torrent file from device"/);
    assert.match(done.note, name);
    const logs = (await call('/downloads/' + job.id + '/logs')).body.logs.join('\n');
    assert.match(logs, /did not start it/);
  }
  assert.deepEqual(announces, [], 'no BitTorrent traffic left outside the route');
  assert.ok(proxied.some((r) => r.startsWith('GET ' + base)), 'the files came through the route');

  // No route: nothing to bypass, so aria2 follows the torrent as before (it announces to the tracker).
  const direct = await add({ url: base + 'direct.bin', useTor: false });
  assert.equal(direct.proxy, undefined);
  await until(async () => announces.length, (n) => n > 0, 'Without a route the torrent was not followed');
  const followed = (await call('/downloads/' + direct.id)).body;
  assert.equal(followed.note, undefined);
  assert.equal((await call('/downloads/' + direct.id, 'DELETE')).status, 200);
});

// Run after npm run build. Queue slots and order: the saved order survives a restart (older state
// files resume oldest first), a seeding torrent does not hold a slot, and a torrent that receives
// nothing stops with a clear message instead of waiting forever. Local fixtures only: a loopback
// server that sends data slowly, a torrent without trackers, a magnet without trackers.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { scratchDir } from './scratch.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { authEnv } from './auth-env.mjs';

async function until(read, accept, message, ms = 15000) {
  const start = Date.now();
  let value;
  while (Date.now() - start < ms) {
    value = await read();
    if (accept(value)) return value;
    await delay(100);
  }
  throw new Error(message + ': ' + JSON.stringify(value));
}

/** A loopback source that never finishes: 4 KB every 100 ms. */
async function slowSource(t) {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(64 * 1024 * 1024) });
    if (req.method === 'HEAD') return res.end();
    const timer = setInterval(() => res.write(Buffer.alloc(4096)), 100);
    res.on('close', () => clearInterval(timer));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return 'http://127.0.0.1:' + server.address().port;
}

async function scratch(t) {
  const dir = await scratchDir('flux-queue-');
  await mkdir(join(dir, 'home'));
  await mkdir(join(dir, 'downloads', '.flux'), { recursive: true });
  return { dir, state: join(dir, 'downloads', '.flux', 'state.json') };
}

async function startEngine(t, dir, vars = {}) {
  const probe = http.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const engine = spawn(process.execPath, [new URL('../dist/index.js', import.meta.url).pathname], {
    env: {
      PATH: process.env.PATH,
      PORT: String(port),
      HOST: '127.0.0.1',
      NODE_ENV: 'production',
      HOME: join(dir, 'home'),
      DOWNLOAD_DIR: join(dir, 'downloads'),
      ...authEnv,
      ...vars,
    },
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
  await until(() => fetch(root + '/health').then((r) => r.ok, () => false), Boolean, 'Engine did not start', 8000);
  const api = async (path, method = 'GET', body, type = 'application/json') => {
    const res = await fetch(root + path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': type },
      body: body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : body,
    });
    const value = await res.json();
    assert.ok(res.ok, path + ': ' + JSON.stringify(value));
    return value;
  };
  return { api, stop };
}

const queued = (id, url, minute) => ({
  id,
  url,
  filename: id + '.bin',
  type: 'http',
  status: 'queued',
  progress: 0,
  size: 0,
  downloaded: 0,
  speed: 0,
  speedHistory: [],
  connections: 0,
  eta: 'Queued',
  createdAt: new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString(),
  priority: 'normal',
  category: 'General',
});

test('the queue keeps its order across restarts; older state files resume oldest first', async (t) => {
  const source = await slowSource(t);
  const ids = ['first', 'second', 'third'].map((name) => name + '-' + randomUUID());
  // Saved newest first, as every engine writes its list.
  const records = ids.map((id, i) => queued(id, source + '/' + i + '.bin', i)).reverse();
  const running = async (api) => (await api('/downloads')).downloads.filter((d) => d.status === 'downloading').map((d) => d.id);

  const old = await scratch(t);
  await writeFile(old.state, JSON.stringify({ version: 2, downloads: records }));
  const before = await startEngine(t, old.dir, { FLUX_MAX_CONCURRENT: '1' });
  assert.deepEqual(await until(() => running(before.api), (r) => r.length === 1, 'Nothing started'), [ids[0]], 'oldest first');
  await before.stop();

  const saved = await scratch(t);
  await writeFile(saved.state, JSON.stringify({ version: 3, downloads: records, queue: [ids[2], ids[0], ids[1]] }));
  let engine = await startEngine(t, saved.dir, { FLUX_MAX_CONCURRENT: '1' });
  assert.deepEqual(await until(() => running(engine.api), (r) => r.length === 1, 'Nothing started'), [ids[2]], 'saved order');

  // "Download next" survives a restart.
  await engine.api('/downloads/' + ids[1] + '/prioritize', 'POST');
  await until(async () => JSON.parse(await readFile(saved.state, 'utf8')), (s) => s.queue?.[0] === ids[1], 'The new order was not saved', 4000);
  await engine.stop();
  const state = JSON.parse(await readFile(saved.state, 'utf8'));
  // Saved in the current format (4 added settings.totalLimit, 5 the network wait, resume at launch
  // and the active list, 6 proxy logins in the credential store; the order is kept as in 3).
  assert.equal(state.version, 6);
  engine = await startEngine(t, saved.dir, { FLUX_MAX_CONCURRENT: '1' });
  // The transfer that was running comes back paused; the front of the queue starts.
  assert.deepEqual(await until(() => running(engine.api), (r) => r.length === 1, 'Nothing started'), [ids[1]]);
});

test('a seeding torrent does not hold a queue slot', async (t) => {
  const source = await slowSource(t);
  const { dir } = await scratch(t);
  // A torrent without trackers whose file FLUX already has: verifying it leads straight to seeding.
  const data = randomBytes(40000);
  const piece = 16384;
  const pieces = [];
  for (let i = 0; i < data.length; i += piece) pieces.push(createHash('sha1').update(data.subarray(i, i + piece)).digest());
  const encode = (v) =>
    typeof v === 'number'
      ? Buffer.from('i' + v + 'e')
      : Buffer.isBuffer(v)
        ? Buffer.concat([Buffer.from(v.length + ':'), v])
        : typeof v === 'string'
          ? encode(Buffer.from(v))
          : Buffer.concat([Buffer.from('d'), ...Object.keys(v).sort().flatMap((k) => [encode(k), encode(v[k])]), Buffer.from('e')]);
  const torrent = encode({ info: { length: data.length, name: 'sample.bin', 'piece length': piece, pieces: Buffer.concat(pieces) } });

  const { api } = await startEngine(t, dir, { FLUX_MAX_CONCURRENT: '1', FLUX_SEED_TIME: '5', FLUX_TORRENT_TIMEOUT: '0' });
  const { download } = await api('/torrents/import?filename=sample.torrent', 'POST', torrent, 'application/x-bittorrent');
  const started = await until(() => api('/downloads/' + download.id), (d) => d.status === 'downloading' && d.outputPath, 'The torrent did not start');
  await api('/downloads/' + download.id + '/pause', 'POST');
  await until(() => api('/downloads/' + download.id), (d) => d.status === 'paused', 'The torrent did not pause');
  const file = join(dirname(started.outputPath), 'sample.bin');
  await unlink(file + '.aria2').catch(() => {});
  await writeFile(file, data);
  await api('/downloads/' + download.id + '/resume', 'POST');
  await until(() => api('/downloads/' + download.id), (d) => d.status === 'seeding', 'The torrent did not start seeding');

  const next = await api('/downloads', 'POST', { url: source + '/next.bin' });
  await until(() => api('/downloads/' + next.id), (d) => d.status === 'downloading', 'A seeding torrent kept the only slot', 6000);
  assert.equal((await api('/downloads/' + download.id)).status, 'seeding');
});

test('a torrent that receives nothing stops with a clear message and is not retried', async (t) => {
  const { dir } = await scratch(t);
  // No trackers and no saved DHT nodes: aria2 finds no peers and contacts nobody.
  const { api } = await startEngine(t, dir, { FLUX_TORRENT_TIMEOUT: '0.05', FLUX_MAX_RETRIES: '3' });
  const magnet = 'magnet:?xt=urn:btih:' + randomBytes(20).toString('hex');
  const job = await api('/torrents/add', 'POST', { magnet });
  const failed = await until(() => api('/downloads/' + job.id), (d) => d.status === 'error', 'The magnet kept waiting', 20000);
  assert.equal(failed.error, 'No peers sent data for 3 seconds. Retry when the torrent has peers.');
  assert.ok(!failed.retries, 'not retried automatically');
});

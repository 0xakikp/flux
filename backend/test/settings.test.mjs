// Run after npm run build. Engine settings: saved with the queue, upgraded from version 1 state
// files, fixed by environment variables, and applied while the engine runs. Synthetic fixtures
// only: every engine gets a temporary HOME and download folder and talks to loopback servers.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { scratchDir } from './scratch.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { authEnv } from './auth-env.mjs';
import { effectiveSettings, fixedSettings, settingDefaults, storedSettings } from '../dist/utils/settings.js';

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

async function freePort() {
  const probe = http.createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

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

// Only the given variables plus PATH, so the developer's own settings cannot leak in.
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
  await until(() => fetch(root + '/health').then((r) => r.ok, () => false), Boolean, 'Engine did not start', 8000);
  const call = async (path, method = 'GET', body) => {
    const res = await fetch(root + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  return { call, stop };
}

async function scratch(t) {
  const dir = await scratchDir('flux-settings-');
  const home = join(dir, 'home');
  const downloads = join(dir, 'downloads');
  await mkdir(home);
  await mkdir(join(downloads, '.flux'), { recursive: true });
  return { home, downloads, state: join(downloads, '.flux', 'state.json') };
}

test('variables fix settings and win over stored values; empty or invalid ones do not', () => {
  const fixed = fixedSettings({ FLUX_MAX_RETRIES: '7', KELEX_MAX_RETRIES: '1', MAX_CONCURRENT: '50', FLUX_TOR_DEFAULT: '' });
  assert.deepEqual(fixed, {
    maxRetries: { value: 7, variable: 'FLUX_MAX_RETRIES' },
    maxConcurrent: { value: 50, variable: 'MAX_CONCURRENT' },
  });
  assert.deepEqual(
    effectiveSettings({ maxConcurrent: 2, maxRetries: 1, torDefault: true, totalLimit: false, networkWait: 30, resumeOnLaunch: false }, fixed),
    { maxConcurrent: 50, maxRetries: 7, torDefault: true, totalLimit: false, networkWait: 30, resumeOnLaunch: false },
  );
  assert.deepEqual(fixedSettings({ FLUX_MAX_CONCURRENT: 'many', KELEX_TOR_DEFAULT: 'false' }), {
    torDefault: { value: false, variable: 'KELEX_TOR_DEFAULT' },
  });
  // Stored values outside what the app offers are not trusted.
  assert.deepEqual(storedSettings({ maxConcurrent: 0, maxRetries: 11, torDefault: 'yes' }), settingDefaults);
  assert.deepEqual(storedSettings(undefined), settingDefaults);
});

test('a version 1 state file keeps its queue and limits and gains default settings', async (t) => {
  const { home, downloads, state } = await scratch(t);
  const paused = {
    id: 'fixture-paused-1',
    filename: 'dataset.bin',
    url: 'http://127.0.0.1:9/dataset.bin',
    type: 'http',
    status: 'paused',
    progress: 41,
    size: 1000,
    downloaded: 410,
    speed: 0,
    speedHistory: [],
    connections: 0,
    eta: 'Paused',
    createdAt: '2026-01-02T03:04:05.000Z',
    priority: 'normal',
    category: 'Files',
    outputPath: join(downloads, 'Files', 'dataset.bin'),
  };
  await writeFile(
    state,
    JSON.stringify({ downloads: [paused], speedLimitBps: 524288, uploadLimit: '2K', highThroughput: false }),
  );
  const first = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads });
  const before = (await first.call('/system/config')).body;
  assert.equal(before.limitBps, 524288);
  assert.equal(before.uploadLimit, '2K');
  assert.equal(before.highThroughput, false);
  assert.equal(before.maxConcurrent, 5);
  assert.equal(before.maxRetries, 3);
  assert.equal(before.torDefault, false);
  assert.deepEqual(before.fixed, {});

  // Everything is checked before anything changes.
  for (const body of [{ maxConcurrent: 0 }, { maxConcurrent: 21 }, { maxRetries: 1.5 }, { torDefault: 'yes' }, { colour: 'red' }]) {
    assert.equal((await first.call('/system/settings', 'POST', body)).status, 400, JSON.stringify(body));
  }
  const refused = await first.call('/system/settings', 'POST', { maxRetries: 2, limit: 'fast' });
  assert.equal(refused.status, 400);
  assert.equal((await first.call('/system/config')).body.maxRetries, 3);

  const saved = await first.call('/system/settings', 'POST', { maxConcurrent: 2, maxRetries: 0, torDefault: true, limit: '1.5M' });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.maxConcurrent, 2);
  assert.equal(saved.body.limitBps, 1572864);
  const written = await until(
    async () => JSON.parse(await readFile(state, 'utf8')),
    (s) => s.version === 6,
    'State was not saved as version 6',
  );
  assert.deepEqual(written.settings, { maxConcurrent: 2, maxRetries: 0, torDefault: true, totalLimit: false, networkWait: 30, resumeOnLaunch: false });
  assert.equal(written.downloads[0].id, paused.id);
  assert.equal(written.uploadLimit, '2K');

  await first.stop();
  const second = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads });
  const after = (await second.call('/system/config')).body;
  assert.equal(after.maxConcurrent, 2);
  assert.equal(after.maxRetries, 0);
  assert.equal(after.torDefault, true);
  assert.equal(after.limitBps, 1572864);
  assert.equal((await second.call('/downloads/' + paused.id)).body.downloaded, 410);
});

test('a variable fixes its setting; the stored choice survives for when it is removed', async (t) => {
  const { home, downloads, state } = await scratch(t);
  await writeFile(state, JSON.stringify({ version: 2, downloads: [], settings: { maxConcurrent: 4, maxRetries: 1, torDefault: false } }));
  const { call } = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, FLUX_MAX_RETRIES: '7', KELEX_MAX_CONCURRENT: '2' });
  const config = (await call('/system/config')).body;
  assert.deepEqual(config.fixed, { maxConcurrent: 'KELEX_MAX_CONCURRENT', maxRetries: 'FLUX_MAX_RETRIES' });
  assert.equal(config.maxConcurrent, 2);
  assert.equal(config.maxRetries, 7);
  const refused = await call('/system/settings', 'POST', { maxRetries: 2 });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /FLUX_MAX_RETRIES/);
  assert.equal((await call('/system/settings', 'POST', { torDefault: true })).status, 200);
  const written = await until(
    async () => JSON.parse(await readFile(state, 'utf8')),
    (s) => s.settings?.torDefault === true,
    'State was not saved',
  );
  assert.deepEqual(written.settings, { maxConcurrent: 4, maxRetries: 1, torDefault: true, totalLimit: false, networkWait: 30, resumeOnLaunch: false });
});

test('concurrency and the Tor default apply while the engine runs', async (t) => {
  const { home, downloads } = await scratch(t);
  // Streams 4 MB slowly, so transfers stay active long enough to count.
  const body = Buffer.alloc(4 * 1024 * 1024, 7);
  const source = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Length': body.length, 'Content-Type': 'application/octet-stream' });
    if (req.method === 'HEAD') return res.end();
    let at = 0;
    const timer = setInterval(() => {
      res.write(body.subarray(at, (at += 16384)));
      if (at >= body.length) res.end();
    }, 50);
    res.on('close', () => clearInterval(timer));
  });
  const sourcePort = await listen(source);
  t.after(() => {
    source.closeAllConnections();
    source.close();
  });
  const { call } = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, FLUX_MAX_RETRIES: '0' });
  assert.equal((await call('/system/settings', 'POST', { maxConcurrent: 1, highThroughput: false })).status, 200);
  const add = async (path, extra = {}) => {
    const res = await call('/downloads', 'POST', { url: 'http://127.0.0.1:' + sourcePort + path, ...extra });
    assert.equal(res.status < 300, true, JSON.stringify(res.body));
    return res.body.download ?? res.body;
  };
  const a = await add('/a.bin');
  const b = await add('/b.bin');
  const list = async () => (await call('/downloads')).body.downloads;
  const active = (jobs) => jobs.filter((j) => j.status === 'downloading').map((j) => j.id);
  await until(list, (jobs) => active(jobs).length === 1, 'One transfer should run');
  await delay(1500);
  assert.equal(active(await list()).length, 1, 'still only one at a time');
  assert.equal((await call('/system/settings', 'POST', { maxConcurrent: 2 })).status, 200);
  await until(list, (jobs) => active(jobs).length === 2, 'Raising the limit starts the next transfer');

  // With both slots taken, new downloads wait in the queue, so nothing below starts a transfer.
  assert.equal((await call('/system/settings', 'POST', { torDefault: true })).status, 200);
  const unsaid = await add('/c.bin');
  assert.equal(unsaid.useTor, true, 'a download that does not say takes the default');
  const declined = await add('/d.bin', { useTor: false });
  assert.notEqual(declined.useTor, true, 'an explicit choice wins over the default');
  assert.equal(declined.proxy, undefined);
  // Torrents cannot go through Tor, and under the Tor default they are not added directly either
  // unless the person chose direct for that torrent: never a silent direct connection.
  const magnet = 'magnet:?xt=urn:btih:' + 'c'.repeat(40) + '&dn=fixture';
  const unsaidTorrent = await call('/downloads', 'POST', { url: magnet });
  assert.equal(unsaidTorrent.status, 400, JSON.stringify(unsaidTorrent.body));
  assert.match(unsaidTorrent.body.error, /Use Tor for new downloads/);
  assert.match(unsaidTorrent.body.error, /direct connection/);
  const viaTor = await call('/downloads', 'POST', { url: magnet.replace('c'.repeat(40), 'd'.repeat(40)), useTor: true });
  assert.equal(viaTor.status, 400);
  assert.match(viaTor.body.error, /cannot go through Tor/);
  const viaProxy = await call('/downloads', 'POST', { url: magnet.replace('c'.repeat(40), 'e'.repeat(40)), useTor: false, proxy: 'http://127.0.0.1:9' });
  assert.equal(viaProxy.status, 400);
  assert.match(viaProxy.body.error, /cannot use a proxy/);
  const torrentAdd = await call('/torrents/add', 'POST', { magnet: magnet.replace('c'.repeat(40), 'f'.repeat(40)) });
  assert.equal(torrentAdd.status, 400, 'the torrent route applies the same rule');
  assert.equal((await call('/downloads')).body.downloads.filter((j) => j.type === 'magnet').length, 0, 'nothing refused was added');
  // An explicit direct choice is the one way to add a torrent while Tor is the default.
  const direct = await call('/downloads', 'POST', { url: magnet, useTor: false });
  assert.equal(direct.status < 300, true, JSON.stringify(direct.body));
  const directJob = direct.body.download ?? direct.body;
  assert.equal(directJob.useTor, false, 'the direct choice is stored with the torrent');
  assert.equal(directJob.proxy, undefined);
  const directAdd = await call('/torrents/add', 'POST', { magnet: magnet.replace('c'.repeat(40), 'f'.repeat(40)), useTor: false });
  assert.equal(directAdd.status, 201, JSON.stringify(directAdd.body));
  // The queued magnets go first, so they can never take a freed slot and reach out to peers.
  for (const job of [directJob, directAdd.body, unsaid, declined, a, b])
    assert.equal((await call('/downloads/' + job.id, 'DELETE')).status, 200);
});

// Run after npm run build. Upgrades from Kelex to FLUX, using synthetic fixtures only: every
// engine gets a temporary HOME and download folder, so no real user data is read or written.
import { test } from 'node:test';
import { authEnv } from './auth-env.mjs';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

async function freePort() {
  const probe = http.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

// Starts an engine with only the given variables plus PATH, so the developer's own
// DOWNLOAD_DIR, FLUX_* or KELEX_* settings cannot leak into the test.
async function startEngine(t, vars) {
  const port = await freePort();
  const engine = spawn(process.execPath, [new URL('../dist/index.js', import.meta.url).pathname], {
    env: { PATH: process.env.PATH, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production', ...authEnv, ...vars },
    stdio: 'ignore',
  });
  t.after(async () => {
    if (engine.exitCode === null && engine.signalCode === null) {
      const exited = once(engine, 'exit');
      engine.kill();
      await exited;
    }
  });
  const root = 'http://127.0.0.1:' + port;
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (await fetch(root + '/health').then((r) => r.ok, () => false)) break;
    await delay(100);
  }
  const get = async (path) => {
    const res = await fetch(root + path);
    assert.ok(res.ok, path + ' answered ' + res.status);
    return res.json();
  };
  return { root, get };
}

async function scratch(t, prefix) {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const home = join(dir, 'home');
  await mkdir(home);
  return { dir, home };
}

test('a Kelex download folder keeps its queue, credentials and RSS rules in place', async (t) => {
  const { dir, home } = await scratch(t, 'flux-upgrade-');
  const root = join(dir, 'downloads');
  const legacy = join(root, '.kelex');
  await mkdir(legacy, { recursive: true });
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
    outputPath: join(root, 'Files', 'dataset.bin'),
  };
  await writeFile(
    join(legacy, 'state.json'),
    JSON.stringify({ downloads: [paused], speedLimitBps: 524288, uploadLimit: '1K', highThroughput: false }),
  );
  await writeFile(
    join(legacy, 'credentials.json'),
    JSON.stringify({ 'fixture.example': { username: 'fixture-user', password: 'fixture-secret' } }),
  );
  await writeFile(
    join(legacy, 'rss.json'),
    JSON.stringify({
      feeds: [
        {
          id: 'feed-1',
          name: 'Fixture feed',
          url: 'http://127.0.0.1:9/feed.xml',
          checkIntervalMins: 60,
          enabled: false,
          createdAt: '2026-01-02T03:04:05.000Z',
        },
      ],
      rules: [{ id: 'rule-1', pattern: 'fixture', enabled: true, createdAt: '2026-01-02T03:04:05.000Z' }],
      seen: {},
    }),
  );

  const { get } = await startEngine(t, { HOME: home, DOWNLOAD_DIR: root });
  const { downloads } = await get('/api/v1/downloads');
  const job = downloads.find((d) => d.id === paused.id);
  assert.ok(job, 'the paused transfer is listed');
  assert.equal(job.status, 'paused');
  assert.equal(job.downloaded, 410);
  const config = await get('/api/v1/system/config');
  assert.equal(config.downloadDir, root);
  assert.equal(config.limitBps, 524288);
  assert.equal(config.highThroughput, false);
  const { credentials } = await get('/api/v1/settings/credentials');
  assert.deepEqual(credentials, [{ domain: 'fixture.example', username: 'fixture-user' }]);
  assert.deepEqual((await get('/api/v1/rss/feeds')).feeds.map((f) => f.id), ['feed-1']);
  assert.deepEqual((await get('/api/v1/rss/rules')).rules.map((r) => r.id), ['rule-1']);

  // The state stays where it was: nothing is copied into a new .flux folder.
  assert.equal(existsSync(join(root, '.flux')), false);
  assert.equal(JSON.parse(await readFile(join(legacy, 'state.json'), 'utf8')).downloads[0].id, paused.id);
});

test('a new download folder stores its state in .flux', async (t) => {
  const { dir, home } = await scratch(t, 'flux-fresh-');
  const root = join(dir, 'downloads');
  const { root: api } = await startEngine(t, { HOME: home, FLUX_DOWNLOAD_DIR: root });
  const res = await fetch(api + '/api/v1/system/speed-limit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ limit: '2M' }),
  });
  assert.ok(res.ok);
  const state = join(root, '.flux', 'state.json');
  const deadline = Date.now() + 5000;
  while (!existsSync(state) && Date.now() < deadline) await delay(100);
  assert.ok(existsSync(state), 'state.json is written under .flux');
  assert.equal(existsSync(join(root, '.kelex')), false);
  assert.equal(JSON.parse(await readFile(state, 'utf8')).speedLimitBps, 2 * 1024 * 1024);
});

test('the default download folder follows an existing ~/kelex-downloads, else ~/flux-downloads', async (t) => {
  const { home: upgraded } = await scratch(t, 'flux-home-legacy-');
  await mkdir(join(upgraded, 'kelex-downloads'));
  const legacy = await startEngine(t, { HOME: upgraded });
  assert.equal((await legacy.get('/api/v1/system/config')).downloadDir, join(upgraded, 'kelex-downloads'));

  const { home: fresh } = await scratch(t, 'flux-home-new-');
  const current = await startEngine(t, { HOME: fresh });
  assert.equal((await current.get('/api/v1/system/config')).downloadDir, join(fresh, 'flux-downloads'));

  const { dir, home: both } = await scratch(t, 'flux-home-env-');
  const chosen = join(dir, 'chosen');
  const configured = await startEngine(t, {
    HOME: both,
    FLUX_DOWNLOAD_DIR: chosen,
    DOWNLOAD_DIR: join(dir, 'ignored'),
  });
  assert.equal((await configured.get('/api/v1/system/config')).downloadDir, chosen);
});

test('FLUX_ variables win and KELEX_ variables still work', async (t) => {
  const { dir, home } = await scratch(t, 'flux-env-');
  const legacyOnly = await startEngine(t, {
    HOME: home,
    DOWNLOAD_DIR: join(dir, 'a'),
    KELEX_DEFAULT_BROWSER: 'firefox',
  });
  assert.equal((await legacyOnly.get('/api/v1/system/config')).defaultBrowser, 'firefox');
  const both = await startEngine(t, {
    HOME: home,
    DOWNLOAD_DIR: join(dir, 'b'),
    KELEX_DEFAULT_BROWSER: 'firefox',
    FLUX_DEFAULT_BROWSER: 'brave',
  });
  assert.equal((await both.get('/api/v1/system/config')).defaultBrowser, 'brave');

  const { env } = await import('../dist/utils/brand.js');
  const saved = { ...process.env };
  t.after(() => {
    for (const key of ['FLUX_PORT', 'KELEX_PORT']) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });
  delete process.env.FLUX_PORT;
  process.env.KELEX_PORT = '4100';
  assert.equal(env('PORT'), '4100');
  process.env.FLUX_PORT = '4200';
  assert.equal(env('PORT'), '4200');
});

test('health keeps the kelex service name for installed extensions and names the product', async (t) => {
  const { dir, home } = await scratch(t, 'flux-health-');
  const { get } = await startEngine(t, { HOME: home, DOWNLOAD_DIR: join(dir, 'downloads') });
  for (const path of ['/health', '/api/v1/health']) {
    const health = await get(path);
    assert.equal(health.service, 'kelex');
    assert.equal(health.product, 'flux');
    assert.equal(health.browserHandoff, true);
  }
});

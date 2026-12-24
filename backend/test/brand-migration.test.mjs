// Run after npm run build. Upgrades from Kelex to FLUX, using synthetic fixtures only: every
// engine gets a temporary HOME and download folder, so no real user data is read or written.
import './isolation-guard.mjs';
import { test } from 'node:test';
import { authEnv } from './auth-env.mjs';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, readFile, stat, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { scratchDir } from './scratch.mjs';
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
  const dir = await scratchDir(prefix);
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

// A whole Kelex 2.3 home as it is on disk: tools in ~/.kelex, the queue in ~/kelex-downloads/.kelex,
// no FLUX folder anywhere, and the engine started the way 2.x started it (plain PORT, no token
// variable). Nothing may move, the token goes into ~/.kelex, the old command name and KELEX_
// variables reach the engine, and settings saved by FLUX stay in .kelex across a restart.
test('a Kelex 2.3 home keeps working in place, through the kelex command and KELEX_ variables', async (t) => {
  const { dir, home } = await scratch(t, 'flux-kelex-home-');
  const root = join(home, 'kelex-downloads');
  const legacy = join(root, '.kelex');
  await mkdir(join(home, '.kelex', 'bin'), { recursive: true });
  await mkdir(legacy, { recursive: true });
  await mkdir(join(root, 'Files'));
  await mkdir(join(root, 'Videos'));
  await writeFile(join(root, 'Files', 'report.pdf'), 'fixture');
  // A paused 2.x video transfer resumes from its hidden partial file, which keeps the old prefix.
  const partial = join(root, 'Videos', '.kelex-fixture-media-1.mp4.part');
  await writeFile(partial, Buffer.alloc(2048, 1));
  const common = { speed: 0, speedHistory: [], connections: 0, createdAt: '2026-01-02T03:04:05.000Z', priority: 'normal' };
  const done = {
    ...common,
    id: 'fixture-done-1',
    filename: 'report.pdf',
    url: 'http://127.0.0.1:9/report.pdf',
    type: 'http',
    status: 'completed',
    progress: 100,
    size: 7,
    downloaded: 7,
    eta: 'Done',
    category: 'Documents',
    outputPath: join(root, 'Files', 'report.pdf'),
  };
  const media = {
    ...common,
    id: 'fixture-media-1',
    filename: 'lecture.mp4',
    url: 'http://127.0.0.1:9/watch?v=fixture',
    type: 'youtube',
    status: 'paused',
    progress: 12,
    size: 16384,
    downloaded: 2048,
    eta: 'Paused',
    category: 'Videos',
    mediaTemplate: 3,
    outputPath: join(root, 'Videos', '.kelex-fixture-media-1'),
  };
  // The shape Kelex 2.3.5 saved: no version, no settings entry.
  await writeFile(
    join(legacy, 'state.json'),
    JSON.stringify({ downloads: [done, media], speedLimitBps: 524288, uploadLimit: '1K', highThroughput: false, updatedAt: common.createdAt }),
  );
  await writeFile(join(legacy, 'credentials.json'), JSON.stringify({ 'fixture.example': { username: 'fixture-user', password: 'fixture-secret' } }));

  const until = async (check, message) => {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const value = await check().catch(() => undefined);
      if (value) return value;
      await delay(100);
    }
    throw new Error(message);
  };
  // PATH and HOME only, plus what a 2.x user would set: no DOWNLOAD_DIR and no token variable.
  const start = async () => {
    const port = await freePort();
    const engine = spawn(process.execPath, [new URL('../dist/index.js', import.meta.url).pathname], {
      env: { PATH: process.env.PATH, HOME: home, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production', KELEX_MAX_RETRIES: '1' },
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
    await until(() => fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok), 'The engine did not start');
    return { port, stop };
  };
  const tokenFile = join(home, '.kelex', 'engine-token');
  const call = async (port, path, method = 'GET', body) => {
    const token = (await readFile(tokenFile, 'utf8')).trim();
    const res = await fetch(`http://127.0.0.1:${port}/api/v1${path}`, {
      method,
      headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
    });
    assert.ok(res.ok, `${method} ${path} answered ${res.status}`);
    return res.json();
  };
  const nothingNew = () => {
    for (const path of [join(home, '.flux'), join(home, 'flux-downloads'), join(root, '.flux')])
      assert.equal(existsSync(path), false, path + ' was created');
  };

  const first = await start();
  await until(() => stat(tokenFile), 'No engine token in ~/.kelex');
  assert.equal((await stat(tokenFile)).mode & 0o777, 0o600);
  const config = await call(first.port, '/system/config');
  assert.equal(config.downloadDir, root);
  assert.equal(config.limitBps, 524288);
  assert.equal(config.maxRetries, 1);
  assert.equal(config.fixed.maxRetries, 'KELEX_MAX_RETRIES');
  const listed = new Map((await call(first.port, '/downloads')).downloads.map((d) => [d.id, d]));
  assert.equal(listed.get(done.id)?.status, 'completed');
  assert.equal(listed.get(media.id)?.status, 'paused');
  assert.equal(listed.get(media.id)?.downloaded, 2048);
  assert.deepEqual((await call(first.port, '/settings/credentials')).credentials, [{ domain: 'fixture.example', username: 'fixture-user' }]);

  // The 2.x command name, with only the 2.x port variable and the token from ~/.kelex.
  const bin = join(dir, 'bin');
  await mkdir(bin);
  await symlink(new URL('../dist/cli/index.js', import.meta.url).pathname, join(bin, 'kelex'));
  const kelex = (...args) =>
    promisify(execFile)(process.execPath, [join(bin, 'kelex'), ...args], {
      env: { PATH: process.env.PATH, HOME: home, KELEX_PORT: String(first.port), FORCE_COLOR: '0' },
    });
  const { stdout: list } = await kelex('list');
  for (const expected of [root, 'report.pdf', 'lecture.mp4', 'COMPLETED', 'PAUSED']) assert.ok(list.includes(expected), expected + ' is not in:\n' + list);
  const { stdout: shown } = await kelex('config');
  assert.ok(shown.includes(`http://127.0.0.1:${first.port}`), shown);
  const { stdout: help } = await kelex('--help');
  assert.match(help, /^Usage: flx /);

  // A setting chosen in FLUX is saved beside the 2.x fields, in .kelex, and survives a restart.
  await call(first.port, '/system/settings', 'POST', { maxConcurrent: 2 });
  const saved = await until(async () => {
    const state = JSON.parse(await readFile(join(legacy, 'state.json'), 'utf8'));
    return state.settings?.maxConcurrent === 2 && state;
  }, 'The setting was not saved in .kelex/state.json');
  assert.equal(saved.speedLimitBps, 524288);
  assert.deepEqual(saved.downloads.map((d) => d.id).sort(), [done.id, media.id]);
  await first.stop();

  const second = await start();
  const after = await call(second.port, '/system/config');
  assert.equal(after.maxConcurrent, 2);
  assert.equal(after.limitBps, 524288);
  assert.equal((await call(second.port, '/downloads')).downloads.length, 2);
  assert.equal((await stat(partial)).size, 2048);
  nothingNew();
});

// docs/CLI_NAMING.md: the command is `flx`. A bare `flux` belongs to Flux CD, InfluxData and Fantom,
// so no manifest, lockfile or installer default may claim it.
test('the CLI is flx in every manifest, lockfile and installer, and never a bare flux', async () => {
  const json = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
  const names = (bin) => Object.keys(bin ?? {}).sort();
  const engine = await json('../package.json');
  const root = await json('../../package.json');
  const expected = ['fluxctrl', 'flx', 'kelex', 'kelex-cli', 'kelexd-cli'];
  assert.deepEqual(names(engine.bin), expected);
  for (const name of names(root.bin)) assert.ok(expected.includes(name), 'root package.json bin ' + name);
  assert.ok(names(root.bin).includes('flx'));
  for (const [manifest, lock] of [
    [engine, await json('../package-lock.json')],
    [root, await json('../../package-lock.json')],
  ])
    assert.deepEqual(names(lock.packages[''].bin), names(manifest.bin), lock.name + ' lockfile bin');

  const script = async (name) => readFile(new URL('../../' + name, import.meta.url), 'utf8');
  const linked = (await script('install.sh')).match(/^for name in ([\w -]+); do link "\$name"; done$/m);
  assert.ok(linked, 'install.sh links a fixed list of names');
  assert.deepEqual(linked[1].split(' ').sort(), expected);
  assert.match(await script('install.sh'), /^if \[\[ "\$\{FLUX_LINK_FLUX:-0\}" == "1" \]\]; then link flux; fi$/m);
  const removed = (await script('uninstall.sh')).match(/^for name in ([\w -]+); do$/m);
  assert.deepEqual(removed[1].split(' ').sort(), [...expected, 'flux'].sort());
});

// When no engine answers, the CLI starts one and waits for it on its own port. The engine reads
// FLUX_PORT before PORT, so the CLI must hand it that port under both names: Kelex 2.x engines read
// only PORT, and `KELEX_PORT=… kelex` used to start the FLUX engine on 3001 and then time out.
test('the engine the CLI starts listens where the CLI waits: FLUX_PORT, KELEX_PORT or --port', async (t) => {
  const { dir, home } = await scratch(t, 'flux-cli-port-');
  // Records the engine the CLI would start and exits, so none starts. PATH holds no `node` either,
  // so a start the probe missed could not run an engine.
  const probe = join(dir, 'probe.cjs');
  await writeFile(
    probe,
    `const cp = require('node:child_process');
cp.spawn = (cmd, args, opts) => {
  require('node:fs').writeFileSync(process.env.PROBE_OUT, JSON.stringify({ FLUX_PORT: opts.env.FLUX_PORT, PORT: opts.env.PORT }));
  process.exit(0);
};
require('node:module').syncBuiltinESMExports();
`,
  );
  const empty = join(dir, 'empty');
  const bin = join(dir, 'bin');
  await mkdir(empty);
  await mkdir(bin);
  for (const name of ['flx', 'kelex']) await symlink(new URL('../dist/cli/index.js', import.meta.url).pathname, join(bin, name));
  const port = String(await freePort());
  const other = String(await freePort());
  let run = 0;
  const started = async (name, args, vars) => {
    const out = join(dir, `started-${++run}.json`);
    const result = await promisify(execFile)(process.execPath, ['--require', probe, join(bin, name), ...args, 'list'], {
      env: { PATH: empty, HOME: home, DOWNLOAD_DIR: join(dir, 'downloads'), FLUX_ISOLATED: '1', PROBE_OUT: out, ...vars },
    }).catch((err) => err);
    assert.ok(existsSync(out), `${name} ${args.join(' ')} started no engine: ${result.stderr}`);
    return JSON.parse(await readFile(out, 'utf8'));
  };
  assert.deepEqual(await started('flx', [], { FLUX_PORT: port }), { FLUX_PORT: port, PORT: port });
  assert.deepEqual(await started('kelex', [], { KELEX_PORT: port }), { FLUX_PORT: port, PORT: port });
  assert.deepEqual(await started('flx', ['--port', port], { FLUX_PORT: other }), { FLUX_PORT: port, PORT: port });
});

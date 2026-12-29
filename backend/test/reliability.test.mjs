// Run after npm run build. Engine faults found in the 3.0 release review, each with the state that
// showed it: a refused transfer that kept its slot, state files that could not be read and were
// replaced, logins saved at the same time, two engines over one folder, a finished transfer that
// Cancel marked as failed, and retries that Resume did not give back. Scratch homes and loopback
// sources only.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { scratchDir } from './scratch.mjs';
import { authEnv } from './auth-env.mjs';
import { closedPort, listen, startEngine, until } from './net-fixtures.mjs';
import { FileCredentialBackend } from '../dist/services/credential-backends.js';
import { readJsonState } from '../dist/utils/durable.js';

const record = (id, url, status, extra = {}) => ({
  id, url, filename: id + '.bin', type: 'http', status, progress: 0, size: 0, downloaded: 0, speed: 0, speedHistory: [],
  connections: 0, eta: 'Paused', createdAt: '2026-12-01T10:00:00.000Z', priority: 'normal', category: 'General', ...extra,
});

async function folders(prefix) {
  const dir = await scratchDir(prefix);
  const downloads = join(dir, 'downloads');
  const state = join(downloads, '.flux');
  await mkdir(state, { recursive: true, mode: 0o700 });
  return { dir, home: join(dir, 'home'), downloads, state };
}

/** A source that sends a large file slowly and counts the requests it gets. */
async function slowSource(t) {
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests++;
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(64 * 1024 * 1024) });
    if (req.method === 'HEAD') return res.end();
    const timer = setInterval(() => res.write(Buffer.alloc(4096)), 100);
    res.on('close', () => clearInterval(timer));
  });
  const port = await listen(server);
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return { port, requests: () => requests };
}

test('a transfer refused before it starts gives its slot back to the next one', async (t) => {
  const f = await folders('flux-slot-');
  const source = await slowSource(t);
  // Saved by an older FLUX: a magnet with the Tor route, queued ahead of an ordinary download.
  const magnet = record('old-tor-magnet', 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=old', 'queued', { type: 'magnet', filename: 'old', useTor: true, proxy: 'socks5h://127.0.0.1:9050', eta: 'Queued' });
  const web = record('web-1', 'http://127.0.0.1:' + source.port + '/web.bin', 'queued', { filename: 'web.bin', eta: 'Queued', createdAt: '2026-12-01T10:01:00.000Z' });
  await writeFile(join(f.state, 'state.json'), JSON.stringify({
    version: 5, settings: { maxConcurrent: 1, maxRetries: 3, torDefault: false, totalLimit: false, networkWait: 30, resumeOnLaunch: false },
    downloads: [magnet, web], queue: [magnet.id, web.id], active: [],
  }), { mode: 0o600 });
  const engine = await startEngine(t, { HOME: f.home, DOWNLOAD_DIR: f.downloads });
  const refused = await until(async () => (await engine.call('/downloads/' + magnet.id)).body, (d) => d.status === 'error', 'The old torrent was not refused', 10000);
  assert.match(refused.error, /torrents cannot keep one/);
  await until(async () => (await engine.call('/downloads/' + web.id)).body.status, (s) => s === 'downloading', 'The next transfer did not get the slot', 10000);
  await until(source.requests, (count) => count > 0, 'The next transfer did not reach its source', 10000);
  // With the slot free again, a retry of the refused one is refused again, and the slot is still
  // free for a new transfer.
  await engine.call('/downloads/' + web.id + '/pause', 'POST');
  await engine.call('/downloads/' + magnet.id + '/retry', 'POST');
  await until(async () => (await engine.call('/downloads/' + magnet.id)).body.status, (s) => s === 'error', 'The retry was not refused', 10000);
  const extra = await engine.call('/downloads', 'POST', { url: 'http://127.0.0.1:' + source.port + '/extra.bin', filename: 'extra.bin' });
  await until(async () => (await engine.call('/downloads/' + extra.body.id)).body.status, (s) => s === 'downloading', 'A new transfer did not start', 10000);
});

test('state files that cannot be read are kept as they are, and the engine says so', async (t) => {
  const f = await folders('flux-unreadable-');
  const files = {
    'state.json': JSON.stringify({ version: 6, downloads: [record('job-one', 'http://127.0.0.1:9/one.bin', 'paused'), record('job-two', 'http://127.0.0.1:9/two.bin', 'completed')], queue: [], settings: { maxConcurrent: 3 } }),
    'credentials.json': JSON.stringify({ 'site-a.test': { username: 'standin-a', password: 'standin-pass-a' } }),
    'rss.json': JSON.stringify({ version: 2, feeds: [], rules: [{ id: 'rule-1', pattern: 'x', enabled: true, createdAt: '2026-12-01T10:00:00.000Z' }], seen: {} }),
  };
  for (const [name, text] of Object.entries(files)) {
    await writeFile(join(f.state, name), text, { mode: 0o600 });
    await chmod(join(f.state, name), 0o000);
  }
  t.after(() => Promise.all(Object.keys(files).map((name) => chmod(join(f.state, name), 0o600).catch(() => {}))));
  const engine = await startEngine(t, { HOME: f.home, DOWNLOAD_DIR: f.downloads });
  // Ordinary changes, each of which would save its file.
  await engine.call('/system/settings', 'POST', { maxConcurrent: 4 });
  await engine.call('/settings/credentials', 'POST', { domain: 'site-c.test', username: 'standin-c', password: 'standin-pass-c' });
  await engine.call('/rss/rules', 'POST', { pattern: 'y' });
  await new Promise((resolve) => setTimeout(resolve, 2500));
  const health = (await engine.call('/system/health')).body;
  assert.equal(health.status, 'degraded');
  assert.deepEqual(health.unreadable.map((u) => u.file).sort(), ['credentials.json', 'rss.json', 'state.json']);
  await engine.stop();
  for (const [name, text] of Object.entries(files)) {
    await chmod(join(f.state, name), 0o600);
    assert.equal(await readFile(join(f.state, name), 'utf8'), text, name + ' was not overwritten');
  }
  assert.match(engine.output(), /does not overwrite it/);
});

test('logins saved at the same time are all kept', async () => {
  const dir = await scratchDir('flux-cred-race-');
  const file = join(dir, 'credentials.json');
  const backend = new FileCredentialBackend(file, () => readJsonState(file, () => {}));
  await backend.list();
  const keys = Array.from({ length: 6 }, (_, i) => 'flux-proxy:00000000-0000-4000-8000-00000000000' + i);
  const results = await Promise.allSettled(keys.map((key, i) => backend.set(key, { username: 'standin' + i, password: 'pw' + i })));
  assert.deepEqual(results.map((r) => r.status), keys.map(() => 'fulfilled'));
  assert.deepEqual((await backend.list()).sort(), keys);
  assert.deepEqual(Object.keys(JSON.parse(await readFile(file, 'utf8'))).sort(), keys);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  // Removing two at once keeps the rest.
  await Promise.all([backend.delete(keys[0]), backend.delete(keys[1])]);
  assert.deepEqual(Object.keys(JSON.parse(await readFile(file, 'utf8'))).sort(), keys.slice(2));
});

test('a second engine on the same data folder refuses to start', async (t) => {
  const f = await folders('flux-two-engines-');
  const first = await startEngine(t, { HOME: f.home, DOWNLOAD_DIR: f.downloads });
  const locks = join(f.state, 'engine-locks');
  assert.match((await readdir(locks)).join('\n'), new RegExp('^' + first.pid + '-'));
  const port = await closedPort();
  const second = spawn(process.execPath, [new URL('../dist/index.js', import.meta.url).pathname], {
    env: { PATH: process.env.PATH, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production', FLUX_ISOLATED: '1', HOME: f.home, DOWNLOAD_DIR: f.downloads, ...authEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  second.stderr.on('data', (chunk) => (output += chunk));
  t.after(() => second.exitCode === null && second.kill('SIGKILL'));
  const [code] = await once(second, 'exit');
  assert.equal(code, 75);
  assert.match(output, new RegExp('Another FLUX Engine \\(process ' + first.pid + '\\) is already using'));
  assert.equal((await first.call('/downloads')).status, 200, 'the first engine runs on');
  // Once the first has stopped, its lock goes, and a new engine starts on the folder.
  await first.stop('SIGKILL');
  const third = await startEngine(t, { HOME: f.home, DOWNLOAD_DIR: f.downloads });
  const markers = await readdir(locks);
  assert.equal(markers.length, 1);
  assert.match(markers[0], new RegExp('^' + third.pid + '-'));
});

test('simultaneous engine starters elect one holder for the same state folder', { timeout: 15000 }, async (t) => {
  const f = await folders('flux-lock-race-');
  const module = new URL('../dist/utils/engine-lock.js', import.meta.url).href;
  // Keep a successful holder alive until the other contenders have all been refused.
  const script = `
    const { lockDataFolder } = await import(process.argv[1]);
    const lock = await lockDataFolder(process.argv[2]);
    if (lock.held) process.stdin.resume();
    console.log(lock.held ? 'held' : 'refused');
  `;
  const starters = Array.from({ length: 4 }, () => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script, module, f.state], {
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    const closed = once(child, 'close');
    const verdict = Promise.race([
      once(child.stdout, 'data').then(([chunk]) => chunk.toString().trim()),
      closed.then(([code]) => `exited without a verdict (${code})`),
    ]);
    t.after(() => {
      child.stdin.end();
      return closed;
    });
    return verdict;
  });
  assert.deepEqual((await Promise.all(starters)).sort(), ['held', 'refused', 'refused', 'refused']);
});

test('cancel leaves a finished transfer complete, and resume gives a transfer its retries back', async (t) => {
  const f = await folders('flux-cancel-');
  await mkdir(join(f.downloads, 'General'), { recursive: true });
  await writeFile(join(f.downloads, 'General', 'done.bin'), 'x');
  const done = record('done-1', 'http://127.0.0.1:9/done.bin', 'completed', { filename: 'done.bin', outputPath: join(f.downloads, 'General', 'done.bin'), progress: 100, size: 1, downloaded: 1, eta: 'Done', completedAt: '2026-12-01T10:05:00.000Z' });
  const paused = record('paused-1', 'http://127.0.0.1:' + (await closedPort()) + '/p.bin', 'paused', { retries: 2 });
  await writeFile(join(f.state, 'state.json'), JSON.stringify({ version: 6, downloads: [done, paused], queue: [], settings: { maxRetries: 3 } }), { mode: 0o600 });
  const engine = await startEngine(t, { HOME: f.home, DOWNLOAD_DIR: f.downloads });
  const cancel = await engine.call('/downloads/done-1/cancel', 'POST');
  assert.equal(cancel.status, 409);
  const after = (await engine.call('/downloads/done-1')).body;
  assert.equal(after.status, 'completed');
  assert.equal(after.error, undefined);
  assert.equal((await engine.call('/downloads/stats')).body.failed ?? 0, 0);
  assert.equal((await engine.call('/downloads/paused-1/resume', 'POST')).status, 200);
  assert.equal((await engine.call('/downloads/paused-1')).body.retries, 0);
});

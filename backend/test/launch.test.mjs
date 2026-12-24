// Run after npm run build. Resume at launch (settings.resumeOnLaunch, state version 5): off by
// default, so transfers that were running when FLUX quit come back paused, as they always did; on,
// they resume in the order they started, within "transfers at once". A version 4 state file keeps
// every stored preference. Synthetic state files and a loopback source that never finishes; every
// engine gets a temporary HOME and download folder.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { scratchDir } from './scratch.mjs';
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

async function scratch() {
  const dir = await scratchDir('flux-launch-');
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
      FLUX_ISOLATED: '1',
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
  const call = async (path, method = 'GET', body) => {
    const res = await fetch(root + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const statuses = async () =>
    Object.fromEntries((await call('/downloads')).body.downloads.map((d) => [d.id, d.status]));
  return { call, statuses, stop };
}

const record = (name, url, status, minute, extra = {}) => ({
  id: name + '-' + randomUUID(),
  url: url + '/' + name + '.bin',
  filename: name + '.bin',
  type: 'http',
  status,
  progress: 0,
  size: 0,
  downloaded: 0,
  speed: 0,
  speedHistory: [],
  connections: 0,
  eta: status === 'paused' ? 'Paused' : status === 'queued' ? 'Queued' : '1m',
  createdAt: new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString(),
  priority: 'normal',
  category: 'General',
  ...extra,
});

const running = (statuses) => Object.keys(statuses).filter((id) => statuses[id] === 'downloading').sort();

test('a version 4 state file keeps its preferences; by default transfers that were running come back paused', async (t) => {
  const source = await slowSource(t);
  const { dir, state } = await scratch();
  const r1 = record('r1', source, 'downloading', 1);
  const r2 = record('r2', source, 'downloading', 2);
  const q = record('q', source, 'queued', 3);
  const p = record('p', source, 'paused', 0);
  // Saved by an engine that was waiting for the network (a newer engine's file, read as is).
  const w = record('w', source, 'queued', 4, {
    waiting: 'network',
    waitingSince: '2026-12-01T10:00:00.000Z',
    waitingUntil: '2026-12-01T10:30:00.000Z',
    nextAttemptAt: '2026-12-01T10:00:20.000Z',
    eta: 'Retrying',
  });
  await writeFile(
    state,
    JSON.stringify({
      version: 4,
      settings: { maxConcurrent: 2, maxRetries: 1, torDefault: false, totalLimit: false },
      downloads: [w, q, r2, r1, p],
      queue: [q.id, w.id],
      speedLimitBps: 2 * 1048576,
      uploadLimit: '2K',
      highThroughput: false,
    }),
  );
  let engine = await startEngine(t, dir);
  const config = (await engine.call('/system/config')).body;
  assert.equal(config.maxConcurrent, 2);
  assert.equal(config.maxRetries, 1);
  assert.equal(config.torDefault, false);
  assert.equal(config.totalLimit, false);
  assert.equal(config.limitBps, 2 * 1048576);
  assert.equal(config.uploadLimit, '2K');
  assert.equal(config.highThroughput, false);
  assert.equal(config.resumeOnLaunch, false, 'off unless the person turns it on');
  assert.equal(config.networkWait, 30);
  assert.deepEqual(config.ranges.networkWait, [0, 1440]);

  const first = await until(engine.statuses, (s) => s[q.id] === 'downloading', 'The queued transfer did not start');
  for (const id of [r1.id, r2.id, w.id, p.id]) assert.equal(first[id], 'paused', id);
  const waited = (await engine.call('/downloads/' + w.id)).body;
  assert.equal(waited.waiting, undefined, 'a wait starts over at launch');
  assert.equal(waited.nextAttemptAt, undefined);

  const written = await until(async () => JSON.parse(await readFile(state, 'utf8')), (s) => s.version === 5, 'Not saved as version 5');
  assert.deepEqual(written.settings, {
    maxConcurrent: 2,
    maxRetries: 1,
    torDefault: false,
    totalLimit: false,
    networkWait: 30,
    resumeOnLaunch: false,
  });
  assert.equal(written.speedLimitBps, 2 * 1048576);
  assert.equal(written.uploadLimit, '2K');
  assert.equal(written.highThroughput, false);
  assert.deepEqual(written.active, [q.id]);

  // The setting is checked, saved, and applies at the next launch.
  for (const value of ['yes', 1, null]) assert.equal((await engine.call('/system/settings', 'POST', { resumeOnLaunch: value })).status, 400);
  assert.equal((await engine.call('/system/settings', 'POST', { networkWait: 1441 })).status, 400);
  assert.equal((await engine.call('/system/settings', 'POST', { networkWait: 2.5 })).status, 400);
  const saved = await engine.call('/system/settings', 'POST', { resumeOnLaunch: true, networkWait: 0 });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.resumeOnLaunch, true);
  assert.equal(saved.body.networkWait, 0);
  await engine.stop();
  const quit = JSON.parse(await readFile(state, 'utf8'));
  assert.equal(quit.settings.resumeOnLaunch, true);
  assert.equal(quit.downloads.find((d) => d.id === q.id).status, 'paused', 'quitting pauses what runs');
  assert.deepEqual(quit.active, [q.id], 'and notes it');

  engine = await startEngine(t, dir);
  const relaunched = await until(engine.statuses, (s) => s[q.id] === 'downloading', 'The running transfer did not resume');
  for (const id of [r1.id, r2.id, w.id, p.id]) assert.equal(relaunched[id], 'paused', 'paused before the quit: ' + id);
  assert.match((await engine.call('/downloads/' + q.id + '/logs')).body.logs.join('\n'), /Resumed at launch/);
});

test('with resume at launch on, the transfers that were active resume in their saved order, within transfers at once', async (t) => {
  const source = await slowSource(t);
  const { dir, state } = await scratch();
  // Paused by a normal quit and listed in `active` in the order they started; one was waiting.
  const a1 = record('a1', source, 'paused', 1);
  const a2 = record('a2', source, 'paused', 2);
  const a3 = record('a3', source, 'paused', 3);
  const w = record('w', source, 'queued', 4, { waiting: 'network', waitingSince: '2026-12-01T10:00:00.000Z', nextAttemptAt: '2026-12-01T10:00:20.000Z' });
  const q = record('q', source, 'queued', 0);
  const p = record('p', source, 'paused', 5);
  await writeFile(
    state,
    JSON.stringify({
      version: 5,
      settings: { maxConcurrent: 2, maxRetries: 3, torDefault: false, totalLimit: false, networkWait: 30, resumeOnLaunch: true },
      downloads: [p, w, a3, a2, a1, q],
      queue: [w.id, q.id],
      active: [a3, a1, a2, w].map((d) => d.id),
    }),
  );
  const engine = await startEngine(t, dir);
  let now = await until(engine.statuses, (s) => running(s).length === 2, 'Nothing resumed');
  assert.deepEqual(running(now), [a3.id, a1.id].sort(), 'the first two in the order they started');
  assert.equal(now[a2.id], 'queued');
  assert.equal(now[w.id], 'queued');
  assert.equal(now[q.id], 'queued');
  assert.equal(now[p.id], 'paused', 'a transfer paused by the person stays paused');
  await delay(1500);
  assert.equal(running(await engine.statuses()).length, 2, 'never more than transfers at once');

  // Each freed slot goes to the next one that was active, then to the queue.
  for (const [pause, next] of [
    [a3, a2],
    [a1, w],
    [a2, q],
  ]) {
    assert.equal((await engine.call('/downloads/' + pause.id + '/pause', 'POST')).status, 200);
    now = await until(engine.statuses, (s) => s[next.id] === 'downloading', 'The next transfer did not start');
    assert.equal(running(now).length, 2);
  }
});

test('a variable turns resume at launch on; a version 4 file left by a crash resumes oldest first', async (t) => {
  const source = await slowSource(t);
  const { dir, state } = await scratch();
  const older = record('older', source, 'downloading', 1);
  const newer = record('newer', source, 'downloading', 2);
  const q = record('q', source, 'queued', 0);
  await writeFile(
    state,
    JSON.stringify({ version: 4, settings: { maxConcurrent: 1 }, downloads: [newer, older, q], queue: [q.id] }),
  );
  const engine = await startEngine(t, dir, { FLUX_RESUME_ON_LAUNCH: '1' });
  const config = (await engine.call('/system/config')).body;
  assert.equal(config.resumeOnLaunch, true);
  assert.equal(config.fixed.resumeOnLaunch, 'FLUX_RESUME_ON_LAUNCH');
  assert.equal((await engine.call('/system/settings', 'POST', { resumeOnLaunch: false })).status, 409);
  const now = await until(engine.statuses, (s) => running(s).length === 1, 'Nothing resumed');
  assert.deepEqual(running(now), [older.id]);
  assert.equal(now[newer.id], 'queued');
  assert.equal(now[q.id], 'queued');
  const saved = await until(async () => JSON.parse(await readFile(state, 'utf8')), (s) => s.version === 5, 'Not saved');
  assert.equal(saved.settings.resumeOnLaunch, false, 'the variable does not change the stored choice');
  assert.deepEqual(saved.queue, [newer.id, q.id]);
});

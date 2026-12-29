// Run after npm run build. Fixes from the 3.0 release review, checked on a running engine:
// - a short tool the engine runs (here the version check behind About) dies with a killed engine (S-4);
// - removing a transfer with its files deletes nothing outside the download folders, nor in the
//   engine's own folder, links included;
// - a finished download carries macOS's quarantine attribute;
// - job logs keep a failed link's host and path but not its query string;
// - aria2's progress arrives once a second, each speed reading is kept once, and progress lines
//   do not push the rest out of the job log;
// - a transfer waiting for the network survives the Mac's sleep (the wall clock jumping ahead) and
//   still gives up after its wait in time awake.
// Scratch homes and loopback sources only.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { chmod, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { scratchDir } from './scratch.mjs';
import { closedPort, listen, startEngine, until } from './net-fixtures.mjs';

const run = promisify(execFile);
const posix = process.platform !== 'win32';

async function scratch(prefix) {
  const dir = await scratchDir('flux-review-' + prefix + '-');
  const tmp = join(dir, 'tmp');
  await mkdir(tmp);
  return { dir, home: join(dir, 'home'), downloads: join(dir, 'downloads'), tmp };
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** A source that sends `size` bytes, `chunk` bytes every `every` ms (never finishing in a test). */
async function source(t, { size = 1 << 20, chunk = size, every = 0, routes = {} } = {}) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ method: req.method, path: req.url });
    const route = routes[req.url.split('?')[0]];
    if (route) return route(req, res);
    if (!req.url.startsWith('/file')) return res.writeHead(404).end();
    // Ranges as a real server answers them, so aria2 can split the file.
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    const from = range ? Number(range[1]) : 0;
    const to = range && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    const length = to - from + 1;
    res.writeHead(range ? 206 : 200, {
      'Content-Type': 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Content-Length': String(length),
      ...(range ? { 'Content-Range': 'bytes ' + from + '-' + to + '/' + size } : {}),
    });
    if (req.method === 'HEAD') return res.end();
    if (!every) return res.end(Buffer.alloc(length, 5));
    let sent = 0;
    const timer = setInterval(() => {
      const n = Math.min(chunk, length - sent);
      sent += n;
      res.write(Buffer.alloc(n, 5));
      if (sent >= length) {
        clearInterval(timer);
        res.end();
      }
    }, every);
    res.on('close', () => clearInterval(timer));
  });
  const port = await listen(server);
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return { port, requests, base: 'http://127.0.0.1:' + port };
}

test('a version check the engine runs is stopped with the engine when it is killed', { skip: !posix, timeout: 60000 }, async (t) => {
  const { dir, home, downloads, tmp } = await scratch('orphan');
  const bin = join(dir, 'bin');
  await mkdir(bin);
  const pidFile = join(dir, 'aria2c.pid');
  // A stand-in aria2c whose version check never answers in time.
  await writeFile(join(bin, 'aria2c'), '#!/bin/sh\necho $$ > ' + JSON.stringify(pidFile) + '\nexec sleep 45\n');
  await chmod(join(bin, 'aria2c'), 0o755);
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp, FLUX_TOOL_DIR: bin });
  let pid;
  t.after(() => pid && alive(pid) && process.kill(pid, 'SIGKILL'));
  const about = engine.call('/system/about').catch(() => undefined);
  pid = await until(async () => Number((await readFile(pidFile, 'utf8').catch(() => '')).trim()), Boolean, 'The version check did not start');
  assert.ok(alive(pid));
  await engine.stop('SIGKILL');
  await about;
  // The watchdog stops the tool's process group when the engine's pipe closes: politely, then for good.
  await until(async () => alive(pid), (running) => !running, 'The version check outlived the killed engine', 6000);
});

test('removing a transfer with its files never deletes outside the download folders or in the engine folder, through links either', async (t) => {
  const { dir, home, downloads, tmp } = await scratch('remove');
  const state = join(downloads, '.flux');
  const general = join(downloads, 'General');
  const outside = join(dir, 'outside');
  await mkdir(state, { recursive: true, mode: 0o700 });
  await mkdir(general, { recursive: true });
  await mkdir(outside);
  await writeFile(join(outside, 'decoy.bin'), 'keep me');
  await writeFile(join(outside, 'linked.bin'), 'keep me too');
  await writeFile(join(state, 'decoy.bin'), 'engine folder');
  await writeFile(join(general, 'mine.bin'), 'mine');
  await symlink(outside, join(general, 'link'));
  const done = (id, outputPath) => ({
    id, url: 'http://127.0.0.1:9/' + id, filename: id + '.bin', type: 'http', status: 'completed', progress: 100, size: 4, downloaded: 4,
    speed: 0, speedHistory: [], connections: 0, eta: 'Done', createdAt: '2026-12-01T10:00:00.000Z', completedAt: '2026-12-01T10:01:00.000Z',
    priority: 'normal', category: 'General', outputPath,
  });
  const jobs = [
    done('outside', join(outside, 'decoy.bin')),
    done('relative', join(general, '..', '..', 'outside', 'decoy.bin')),
    done('state', join(state, 'decoy.bin')),
    done('state-file', join(state, 'state.json')),
    done('linked', join(general, 'link', 'linked.bin')),
    done('mine', join(general, 'mine.bin')),
  ];
  await writeFile(join(state, 'state.json'), JSON.stringify({ version: 6, downloads: jobs, queue: [], settings: {} }), { mode: 0o600 });
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp });
  for (const job of jobs) {
    const removed = await engine.call('/downloads/' + job.id + '?files=all', 'DELETE');
    assert.equal(removed.status, 200, job.id + ': ' + removed.raw);
  }
  assert.equal((await engine.call('/downloads')).body.downloads.length, 0, 'the entries are gone');
  assert.equal(await readFile(join(outside, 'decoy.bin'), 'utf8'), 'keep me');
  assert.equal(await readFile(join(outside, 'linked.bin'), 'utf8'), 'keep me too');
  assert.equal(await readFile(join(state, 'decoy.bin'), 'utf8'), 'engine folder');
  assert.ok(existsSync(join(state, 'state.json')));
  assert.equal(existsSync(join(general, 'mine.bin')), false, 'a file in the download folder is removed');
});

test('a finished download carries the quarantine attribute', { skip: process.platform !== 'darwin' }, async (t) => {
  const { home, downloads, tmp } = await scratch('quarantine');
  const files = await source(t, { size: 64 * 1024 });
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp });
  const added = await engine.call('/downloads', 'POST', { url: files.base + '/file/tool.bin', filename: 'tool.bin' });
  assert.equal(added.status, 201, added.raw);
  const job = await until(async () => (await engine.call('/downloads/' + added.body.id)).body, (d) => d.status === 'completed', 'The download did not finish');
  const value = await until(
    async () => (await run('xattr', ['-p', 'com.apple.quarantine', job.outputPath]).catch(() => ({ stdout: '' }))).stdout.trim(),
    Boolean,
    'No quarantine attribute',
    10000,
  );
  // Flags 0081 (downloaded, not yet approved), a hexadecimal time, and the agent Gatekeeper names.
  assert.match(value, /^0081;[0-9a-f]+;FLUX Desktop;$/);
  const stamp = parseInt(value.split(';')[1], 16);
  assert.ok(Math.abs(stamp - Date.now() / 1000) < 300, 'stamped now');
});

test('the job log keeps a failed link host and path, not its query string', async (t) => {
  const { home, downloads, tmp } = await scratch('log');
  const files = await source(t);
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp, FLUX_MAX_RETRIES: '0', FLUX_NETWORK_WAIT: '0' });
  const url = files.base + '/missing.bin?token=SECRETQ123&sig=c2lnbmVk';
  const added = await engine.call('/downloads', 'POST', { url, filename: 'missing.bin' });
  await until(async () => (await engine.call('/downloads/' + added.body.id)).body, (d) => d.status === 'error', 'The download did not fail');
  const log = (await engine.call('/downloads/' + added.body.id + '/logs')).body.logs.join('\n');
  assert.match(log, new RegExp('127\\.0\\.0\\.1:' + files.port + '/missing\\.bin\\?\\*\\*\\*'), 'aria2 named the link: ' + log);
  assert.doesNotMatch(log, /SECRETQ123|c2lnbmVk/);
});

test('aria2 progress comes once a second, each speed is kept once, and the job log keeps its other lines', async (t) => {
  const { home, downloads, tmp } = await scratch('progress');
  // About 160 KB/s on each connection, so 64 MB over aria2's 16 connections is still running when
  // the test looks.
  const files = await source(t, { size: 64 << 20, chunk: 16 * 1024, every: 100 });
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp });
  const added = await engine.call('/downloads', 'POST', { url: files.base + '/file/slow.bin', filename: 'slow.bin' });
  const id = added.body.id;
  const job = () => engine.call('/downloads/' + id).then((r) => r.body);
  await until(job, (d) => d.status === 'downloading' && d.speedHistory.length >= 2, 'The download did not start', 15000);
  const start = await job();
  const startedAt = Date.now();
  await delay(6000);
  const end = await job();
  const seconds = (Date.now() - startedAt) / 1000;
  const readings = end.speedHistory.length - start.speedHistory.length;
  assert.ok(readings <= seconds + 2, readings + ' speed readings in ' + seconds.toFixed(1) + ' s');
  assert.ok(readings >= seconds - 3, 'progress still arrives: ' + readings);
  assert.ok(end.speed > 0 && end.downloaded > start.downloaded, 'the numbers come from aria2');
  const log = (await engine.call('/downloads/' + id + '/logs')).body.logs.join('\n');
  assert.match(log, /Added to the download queue\./);
  assert.match(log, /Requesting up to \d+ file connections\./);
  assert.doesNotMatch(log, /\[#[0-9a-f]+ |Download Progress Summary|^\[[^\]]+\] (?:FILE: |={10,}$|-{10,}$)/m, 'progress lines are not logged');
  await engine.call('/downloads/' + id + '/cancel', 'POST');
});

test('a transfer waiting for the network survives the Mac sleeping and still gives up after its wait in time awake', { timeout: 60000 }, async (t) => {
  const { dir, home, downloads, tmp } = await scratch('sleep');
  // Loaded into the engine: SIGUSR2 moves the wall clock (Date) 8 hours ahead, as a Mac's sleep
  // does, while performance.now(), which stops while the Mac sleeps, does not move.
  const preload = join(dir, 'sleep.mjs');
  await writeFile(
    preload,
    [
      'const Real = Date;',
      'let offset = 0;',
      "process.on('SIGUSR2', () => { offset += 8 * 3600 * 1000; });",
      'class Shifted extends Real {',
      '  constructor(...args) { if (args.length) super(...args); else super(Real.now() + offset); }',
      '  static now() { return Real.now() + offset; }',
      '}',
      'globalThis.Date = Shifted;',
      '',
    ].join('\n'),
  );
  const dead = await closedPort();
  const engine = await startEngine(t, {
    HOME: home,
    DOWNLOAD_DIR: downloads,
    TMPDIR: tmp,
    NODE_OPTIONS: '--import=' + preload,
    FLUX_MAX_RETRIES: '0',
    FLUX_NETWORK_WAIT: '0.25', // 15 seconds
  });
  const added = await engine.call('/downloads', 'POST', { url: 'http://127.0.0.1:' + dead + '/w.bin', filename: 'w.bin' });
  const job = () => engine.call('/downloads/' + added.body.id).then((r) => r.body);
  // Between two checks (not during one), so the engine has a check to bring forward.
  const waiting = await until(job, (d) => d.waiting === 'network' && d.status === 'queued', 'The transfer did not wait for the network');
  assert.equal(Date.parse(waiting.waitingUntil) - Date.parse(waiting.waitingSince), 15000);
  const beganAt = Date.now();

  // The Mac sleeps for 8 hours. Timed by the wall clock, the 15-second wait was over at once.
  process.kill(engine.pid, 'SIGUSR2');
  const woke = await until(async () => (await engine.call('/downloads/' + added.body.id + '/logs')).body.logs.join('\n'), (log) => /The Mac woke from sleep/.test(log), 'The engine did not notice the sleep', 5000);
  assert.match(woke, /The Mac woke from sleep\. Next check in [1-5]s\./);
  await delay(1500);
  const after = await job();
  assert.equal(after.waiting, 'network', 'still waiting after the sleep: ' + JSON.stringify(after.error));
  assert.notEqual(after.status, 'error');
  assert.equal(Date.parse(after.waitingUntil) - Date.parse(after.waitingSince), 15000);

  // It does not wait for ever: 15 seconds awake after it began, it gives up, and says how long it waited.
  const failed = await until(job, (d) => d.status === 'error', 'The wait did not end', 30000);
  const waited = (Date.now() - beganAt) / 1000;
  assert.ok(waited >= 10 && waited < 25, 'gave up after ' + waited.toFixed(1) + ' s awake');
  assert.match(failed.error, /^Gave up after waiting 1\d seconds for the network\./);
  assert.doesNotMatch(failed.error, /hour/);
});

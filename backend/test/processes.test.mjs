// Run after npm run build. Tool processes (aria2c, curl, yt-dlp and whatever they start) must end
// when their transfer is cancelled and when the engine itself is killed. Local fixtures only:
// a loopback server that sends data slowly, a temporary HOME and download folder per engine.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { authEnv } from './auth-env.mjs';
import { watchdogScript } from '../dist/utils/children.js';

const posix = process.platform !== 'win32';
const run = promisify(execFile);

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

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Process ids whose command line mentions the text (a unique scratch folder name). */
async function processesMentioning(text) {
  const { stdout } = await run('pgrep', ['-f', '--', text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')]).catch((err) =>
    err.code === 1 ? { stdout: '' } : Promise.reject(err),
  );
  return stdout.split('\n').filter(Boolean).map(Number);
}

/** A shell in a process group of its own, with a sleeping child that the test can watch. */
async function group(t) {
  const leader = spawn('/bin/sh', ['-c', 'sleep 60 & echo $!; wait'], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const [line] = await once(leader.stdout, 'data');
  t.after(() => {
    try {
      process.kill(-leader.pid, 'SIGKILL');
    } catch {
      /* already gone */
    }
  });
  return { leader, child: Number(String(line).trim()) };
}

test('the watchdog stops the groups it holds when its input ends, and nothing else', { skip: !posix }, async (t) => {
  const kept = await group(t);
  const dropped = await group(t);
  const watchdog = spawn('/bin/sh', ['-c', watchdogScript], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
  t.after(() => watchdog.kill('SIGKILL'));
  watchdog.stdin.write(['+' + kept.leader.pid, '+' + dropped.leader.pid, 'noise', '+12x', '+', '-' + dropped.leader.pid, ''].join('\n'));
  await delay(300);
  watchdog.kill('SIGTERM');
  await delay(300);
  assert.equal(watchdog.exitCode, null, 'a signal does not stop the watchdog; only the end of its input does');
  assert.ok(alive(kept.child), 'nothing is stopped while the engine is alive');

  const watchdogExit = once(watchdog, 'exit');
  watchdog.stdin.end();
  await until(() => alive(kept.child), (up) => !up, 'the listed group was not stopped', 5000);
  await until(() => kept.leader.exitCode ?? kept.leader.signalCode, Boolean, 'the listed group leader was not stopped', 5000);
  await watchdogExit;
  assert.ok(alive(dropped.child), 'a group that already ended (and so was unlisted) is never signalled');
  assert.equal(dropped.leader.exitCode, null);
});

test('tools stop with a cancelled transfer and with a killed engine', { skip: !posix, timeout: 90000 }, async (t) => {
  // Every response trickles 1 KB every 100 ms, far slower than any of the tools would finish.
  const open = new Set();
  const server = http.createServer((req, res) => {
    const path = new URL(req.url, 'http://fixture').pathname;
    if (path === '/clip.m3u8') {
      res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' });
      res.end(
        '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:10\n#EXT-X-MEDIA-SEQUENCE:0\n' +
          [0, 1, 2].map((n) => '#EXTINF:10.0,\npart' + n + '.ts\n').join('') +
          '#EXT-X-ENDLIST\n',
      );
      return;
    }
    // A link only curl may fetch, so the engine falls back from aria2 to curl.
    if (path.startsWith('/curl-only') && req.method !== 'HEAD' && !String(req.headers['user-agent']).startsWith('curl/')) {
      res.writeHead(403).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(64 * 1024 * 1024) });
    if (req.method === 'HEAD') return res.end();
    open.add(res);
    const timer = setInterval(() => res.write(Buffer.alloc(1024)), 100);
    res.on('close', () => {
      clearInterval(timer);
      open.delete(res);
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const source = 'http://127.0.0.1:' + server.address().port;

  const dir = await mkdtemp(join(tmpdir(), 'flux-processes-'));
  const marker = basename(dir);
  t.after(async () => {
    for (const pid of await processesMentioning(marker)) process.kill(pid, 'SIGKILL');
    await rm(dir, { recursive: true, force: true });
  });
  await mkdir(join(dir, 'home'));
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
    },
    stdio: 'ignore',
  });
  t.after(() => engine.kill('SIGKILL'));
  const root = 'http://127.0.0.1:' + port + '/api/v1';
  await until(() => fetch(root + '/health').then((r) => r.ok, () => false), Boolean, 'Engine did not start', 8000);
  const add = (url) =>
    fetch(root + '/downloads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) }).then(
      async (r) => (r.ok ? r.json() : Promise.reject(new Error(r.status + ' ' + (await r.text())))),
    );
  const tools = () => processesMentioning(marker);

  // Cancelling a video transfer stops yt-dlp and anything it started.
  const video = await add(source + '/clip.m3u8');
  await until(tools, (pids) => pids.length > 0, 'yt-dlp did not start');
  await until(() => open.size, (n) => n > 0, 'yt-dlp did not request a part');
  assert.equal((await fetch(root + '/downloads/' + video.id + '/cancel', { method: 'POST' })).status, 200);
  await until(tools, (pids) => pids.length === 0, 'tools kept running after the transfer was cancelled', 6000);

  // Killing the engine outright stops aria2c, curl and yt-dlp.
  await add(source + '/file.bin');
  await add(source + '/curl-only.bin');
  await add(source + '/clip.m3u8');
  const running = await until(
    async () => {
      const list = await tools();
      const names = await Promise.all(
        list.map((pid) => run('ps', ['-o', 'comm=', '-p', String(pid)]).then(({ stdout }) => basename(stdout.trim()), () => '')),
      );
      return names;
    },
    (names) => ['aria2c', 'curl'].every((name) => names.includes(name)) && names.some((name) => /yt-dlp|python/i.test(name)),
    'aria2c, curl and yt-dlp did not all start',
    20000,
  );
  assert.ok(running.length >= 3);
  engine.kill('SIGKILL');
  await once(engine, 'exit');
  await until(tools, (pids) => pids.length === 0, 'tools outlived the killed engine', 8000);
});

test('the engine exits when the desktop app dies while log lines are waiting', { skip: !posix, timeout: 60000 }, async (t) => {
  // The desktop app holds the engine's input open (FLUX_DESKTOP_PIPE) and reads its output through
  // pipes. Here the reader stops reading, so log lines back up, and then all three pipes break at
  // once, as when the app is killed. pino's default writer used to retry its final flush forever.
  const dir = await mkdtemp(join(tmpdir(), 'flux-pipes-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'home'));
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
      FLUX_DESKTOP_PIPE: '1',
      HOME: join(dir, 'home'),
      DOWNLOAD_DIR: join(dir, 'downloads'),
      ...authEnv,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(() => engine.kill('SIGKILL'));
  engine.stdout.resume();
  engine.stderr.resume();
  const health = 'http://127.0.0.1:' + port + '/api/v1/health';
  await until(() => fetch(health).then((r) => r.ok, () => false), Boolean, 'Engine did not start', 8000);

  engine.stdout.pause();
  // Each request logs two lines. A blocked writer may hold the engine until the pipe breaks.
  for (let i = 0; i < 1500; i++) {
    if (!(await fetch(health, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false))) break;
  }
  const exited = once(engine, 'exit').then(() => 'exited');
  engine.stdin.destroy();
  engine.stdout.destroy();
  engine.stderr.destroy();
  assert.equal(await Promise.race([exited, delay(10000).then(() => 'still running')]), 'exited');
});

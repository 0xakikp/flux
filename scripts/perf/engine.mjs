// Engine timings with synthetic state files: start-up, GET /downloads, and the durable
// state write the engine repeats each second while transfers are active.
//
//   npm --prefix backend run build && node scripts/perf/engine.mjs
//
// Every run gets its own temporary HOME and DOWNLOAD_DIR, a random token and port 3201;
// nothing outside the temporary folder is read or written. Results: JSON lines on stdout.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const here = await mkdtemp(join(tmpdir(), 'flux-engine-perf-'));
const backend = new URL('../../backend', import.meta.url).pathname;
const { writeJsonDurably } = await import(join(backend, 'dist/utils/durable.js'));
const TOKEN = randomBytes(32).toString('hex');
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

function record(i) {
  const size = 50e6 + (i % 97) * 1e6;
  return {
    id: randomUUID(), url: `https://files.example.org/synthetic/${i}.bin`, filename: `synthetic-${String(i).padStart(5, '0')}.bin`,
    type: 'http', status: 'completed', progress: 100, size, downloaded: size, speed: 0, eta: 'Done',
    createdAt: new Date(Date.UTC(2026, 11, 1) + i * 60000).toISOString(), completedAt: new Date(Date.UTC(2026, 11, 1) + i * 60000 + 30000).toISOString(),
    outputPath: '/nonexistent/synthetic-' + i + '.bin',
    speedHistory: Array.from({ length: 120 }, (_, k) => +(((i + k) % 50) / 10).toFixed(3)),
  };
}

const out = [];
for (const n of [0, 100, 1000, 10000]) {
  const root = join(here, 'engine-run', String(n));
  await rm(root, { recursive: true, force: true });
  const home = join(root, 'home'), dl = join(root, 'downloads');
  await mkdir(join(dl, '.flux'), { recursive: true, mode: 0o700 });
  await mkdir(home, { recursive: true });
  const downloads = Array.from({ length: n }, (_, i) => record(i));
  const data = { downloads, speedLimitBps: 0, uploadLimit: '1K', highThroughput: true, updatedAt: new Date().toISOString() };
  await writeFile(join(dl, '.flux', 'state.json'), JSON.stringify(data), { mode: 0o600 });
  const stateBytes = (await stat(join(dl, '.flux', 'state.json'))).size;

  // Durable write of the same state, as the engine does each second while anything is active.
  const writes = [];
  for (let k = 0; k < 7; k++) {
    const t = performance.now();
    await writeJsonDurably(join(root, 'write-test', 'state.json'), data);
    writes.push(performance.now() - t);
  }

  const port = 3201;
  const t0 = performance.now();
  const engine = spawn(process.execPath, ['dist/index.js'], {
    cwd: backend,
    env: { PATH: process.env.PATH, HOME: home, DOWNLOAD_DIR: dl, FLUX_ISOLATED: '1', FLUX_TOKEN: TOKEN, FLUX_PORT: String(port), PORT: String(port), LOG_LEVEL: 'warn' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let err = '';
  engine.stderr.on('data', (d) => (err += d));
  const api = `http://127.0.0.1:${port}/api/v1/downloads`;
  const headers = { Authorization: 'Bearer ' + TOKEN };
  let readyMs = null, count = null;
  for (let i = 0; i < 300 && readyMs === null; i++) {
    try {
      const res = await fetch(api, { headers });
      if (res.ok) { count = (await res.json()).downloads.length; readyMs = performance.now() - t0; }
    } catch {}
    if (readyMs === null) await delay(20);
  }
  const lat = [], bytes = [];
  for (let k = 0; k < 11; k++) {
    const t = performance.now();
    const body = await (await fetch(api, { headers })).arrayBuffer();
    lat.push(performance.now() - t);
    bytes.push(body.byteLength);
  }
  const rssKB = Number(execFileSync('ps', ['-o', 'rss=', '-p', String(engine.pid)]).toString().trim());
  engine.kill('SIGTERM');
  await new Promise((r) => engine.once('exit', r));
  assert.equal(count, n, 'the engine lists the whole synthetic queue');
  const row = {
    records: n, listed: count, stateFileMB: +(stateBytes / 1048576).toFixed(2),
    startToListMs: Math.round(readyMs), listMedianMs: +median(lat).toFixed(1), listPayloadMB: +(bytes[0] / 1048576).toFixed(2),
    durableWriteMedianMs: +median(writes).toFixed(1), rssMB: Math.round(rssKB / 1024),
  };
  if (err.trim()) row.stderr = err.trim().slice(0, 300);
  out.push(row);
  console.log(JSON.stringify(row));
  await rm(root, { recursive: true, force: true });
}

// How often the state file is rewritten while one transfer moves, with 10,000 records. A loopback
// server sends 4 KB every 100 ms, so the transfer stays active for the whole window.
{
  const n = 10000, seconds = 30;
  const root = join(here, 'active-run');
  const home = join(root, 'home'), dl = join(root, 'downloads');
  const stateFile = join(dl, '.flux', 'state.json');
  await mkdir(join(dl, '.flux'), { recursive: true, mode: 0o700 });
  await mkdir(home, { recursive: true });
  const downloads = Array.from({ length: n }, (_, i) => record(i));
  await writeFile(stateFile, JSON.stringify({ downloads, speedLimitBps: 0, uploadLimit: '1K', highThroughput: true }), { mode: 0o600 });
  const http = await import('node:http');
  const source = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(256 * 1024 * 1024) });
    if (req.method === 'HEAD') return res.end();
    const timer = setInterval(() => res.write(Buffer.alloc(4096)), 100);
    res.on('close', () => clearInterval(timer));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => source.once('listening', r));
  const port = 3201;
  const engine = spawn(process.execPath, ['dist/index.js'], {
    cwd: backend,
    env: { PATH: process.env.PATH, HOME: home, DOWNLOAD_DIR: dl, FLUX_ISOLATED: '1', FLUX_TOKEN: TOKEN, FLUX_PORT: String(port), PORT: String(port), LOG_LEVEL: 'warn' },
    stdio: 'ignore',
  });
  const api = `http://127.0.0.1:${port}/api/v1/downloads`;
  const headers = { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' };
  for (let i = 0; i < 300; i++) {
    if (await fetch(api, { headers }).then((r) => r.ok, () => false)) break;
    await delay(20);
  }
  const job = await (await fetch(api, { method: 'POST', headers, body: JSON.stringify({ url: `http://127.0.0.1:${source.address().port}/active.bin` }) })).json();
  for (let i = 0; i < 300; i++) {
    const j = await (await fetch(api + '/' + job.id, { headers })).json();
    if (j.status === 'downloading' && j.downloaded > 0) break;
    await delay(100);
  }
  let last = '', writes = -1;
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    const s = await stat(stateFile).catch(() => null);
    const version = s ? s.ino + ':' + s.mtimeMs : '';
    if (version !== last) { writes++; last = version; }
    await delay(50);
  }
  const final = await (await fetch(api + '/' + job.id, { headers })).json();
  const size = (await stat(stateFile)).size;
  engine.kill('SIGTERM');
  await new Promise((r) => engine.once('exit', r));
  source.closeAllConnections();
  source.close();
  assert.equal(final.status, 'downloading');
  assert.ok(final.downloaded > 0, 'the active measurement moved data');
  const row = { scenario: 'one active transfer', records: n, seconds, status: final.status, stateWrites: writes, stateFileMB: +(size / 1048576).toFixed(2), writtenMB: +((writes * size) / 1048576).toFixed(1) };
  out.push(row);
  console.log(JSON.stringify(row));
}
await rm(here, { recursive: true, force: true });

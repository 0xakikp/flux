// Run after npm run build. How often the engine rewrites its state file: progress alone is saved
// rarely (a resumed transfer measures its partial file again), and any other change within about
// a second. A loopback server that sends data slowly; temporary HOME and download folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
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

test('progress alone does not rewrite the state file; a pause is saved at once with the latest progress', async (t) => {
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

  const dir = await mkdtemp(join(tmpdir(), 'flux-state-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'home'));
  const stateFile = join(dir, 'downloads', '.flux', 'state.json');
  const probe = http.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const engine = spawn(process.execPath, [new URL('../dist/index.js', import.meta.url).pathname], {
    env: { PATH: process.env.PATH, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production', HOME: join(dir, 'home'), DOWNLOAD_DIR: join(dir, 'downloads'), ...authEnv },
    stdio: 'ignore',
  });
  t.after(async () => {
    if (engine.exitCode === null && engine.signalCode === null) {
      const exited = once(engine, 'exit');
      engine.kill();
      await exited;
    }
  });
  const root = 'http://127.0.0.1:' + port + '/api/v1/downloads';
  await until(() => fetch(root).then((r) => r.ok, () => false), Boolean, 'Engine did not start', 8000);
  const api = (path = '', method = 'GET', body) =>
    fetch(root + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) }).then((r) => r.json());
  const saved = async (id) => {
    const file = await stat(stateFile).catch(() => null);
    if (!file) return null;
    const record = JSON.parse(await readFile(stateFile, 'utf8')).downloads.find((d) => d.id === id);
    return { version: file.ino + ':' + file.mtimeMs, record };
  };

  const job = await api('', 'POST', { url: 'http://127.0.0.1:' + server.address().port + '/slow.bin' });
  await until(() => saved(job.id), (s) => s?.record?.status === 'downloading', 'The start was not saved');
  const before = await until(() => api('/' + job.id), (j) => j.downloaded > 0, 'No progress');
  // Let a second's worth of pending saves settle, then watch the file while bytes keep arriving.
  await delay(1500);
  const quiet = await saved(job.id);
  await delay(4000);
  const moving = await api('/' + job.id);
  assert.equal(moving.status, 'downloading');
  assert.ok(moving.downloaded > before.downloaded, 'the transfer kept moving');
  assert.equal((await saved(job.id)).version, quiet.version, 'progress alone rewrote the state file');

  await api('/' + job.id + '/pause', 'POST');
  const paused = await until(() => saved(job.id), (s) => s.record.status === 'paused', 'The pause was not saved', 2500);
  assert.ok(paused.record.downloaded >= moving.downloaded, 'the saved record carries the latest progress');
});

// Run after npm run build. Checks the engine's local-only boundary and file-safety rules, using
// a temporary HOME and download folder per engine, so no real user data is read or written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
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

async function scratch(t, label) {
  const dir = await mkdtemp(join(tmpdir(), 'flux-security-' + label + '-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const home = join(dir, 'home');
  const downloads = join(dir, 'downloads');
  await mkdir(home, { recursive: true });
  await mkdir(downloads, { recursive: true });
  return { dir, home, downloads };
}

// Only PATH plus the given variables, so a developer's own FLUX_* or KELEX_* settings cannot leak in.
async function startEngine(t, vars) {
  const port = await freePort();
  const engine = spawn(process.execPath, [new URL('../dist/index.js', import.meta.url).pathname], {
    env: { PATH: process.env.PATH, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production', ...vars },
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
    if (await fetch(root + '/health').then((r) => r.ok, () => false)) return { root, port, engine };
    await delay(100);
  }
  throw new Error('engine did not start');
}

// fetch() will not let a caller set Host, so raw requests are used for the boundary checks.
function raw(port, path, headers, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function until(read, accept, message, ms = 10000) {
  const start = Date.now();
  let value;
  while (Date.now() - start < ms) {
    value = await read();
    if (accept(value)) return value;
    await delay(100);
  }
  throw new Error(message + ': ' + JSON.stringify(value));
}

function job(id, downloads, filename, extra = {}) {
  return {
    id, filename, url: 'https://fixture.example/' + filename, type: 'http', status: 'completed',
    progress: 100, size: 5, downloaded: 5, speed: 0, speedHistory: [], connections: 0, eta: 'Done',
    createdAt: '2026-01-01T00:00:00.000Z', completedAt: '2026-01-01T00:00:01.000Z', priority: 'normal',
    category: '', outputPath: join(downloads, filename), ...extra,
  };
}

test('answers only requests addressed to this machine, from trusted origins', async (t) => {
  const { home, downloads } = await scratch(t, 'boundary');
  const { port } = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads });

  // DNS rebinding: a page on evil.example resolves its own name to 127.0.0.1.
  const rebound = await raw(port, '/api/v1/downloads', { Host: 'evil.example:' + port });
  assert.equal(rebound.status, 403);
  assert.equal((await raw(port, '/health', { Host: 'evil.example' })).status, 403);
  for (const host of ['127.0.0.1:' + port, 'localhost:' + port, '[::1]:' + port, 'localhost'])
    assert.equal((await raw(port, '/api/v1/downloads', { Host: host })).status, 200, host);

  const local = { Host: '127.0.0.1:' + port };
  const hostile = await raw(port, '/api/v1/downloads', { ...local, Origin: 'https://evil.example' });
  assert.equal(hostile.status, 403);
  assert.equal(hostile.headers['access-control-allow-origin'], undefined);
  assert.equal((await raw(port, '/api/v1/downloads', { ...local, Origin: 'null' })).status, 403);
  assert.equal((await raw(port, '/api/v1/downloads', { ...local, Origin: 'http://localhost:9999' })).status, 403);

  for (const origin of ['tauri://localhost', 'chrome-extension://abcdefghijklmnopabcdefghijklmnop']) {
    const allowed = await raw(port, '/api/v1/downloads', { ...local, Origin: origin });
    assert.equal(allowed.status, 200, origin);
    assert.equal(allowed.headers['access-control-allow-origin'], origin);
    assert.equal(allowed.headers['access-control-allow-credentials'], undefined);
  }
  // Tools such as curl and the CLI send no Origin at all.
  assert.equal((await raw(port, '/api/v1/downloads', local)).status, 200);
  // The removed whole-file download route must stay gone.
  assert.equal((await raw(port, '/api/v1/files/download/anything', local)).status, 404);
});

test('an extra origin can be allowed explicitly', async (t) => {
  const { home, downloads } = await scratch(t, 'origins');
  const { port } = await startEngine(t, {
    HOME: home, DOWNLOAD_DIR: downloads, FLUX_ALLOWED_ORIGINS: 'http://localhost:5199',
  });
  const local = { Host: '127.0.0.1:' + port };
  assert.equal((await raw(port, '/api/v1/downloads', { ...local, Origin: 'http://localhost:5199' })).status, 200);
  assert.equal((await raw(port, '/api/v1/downloads', { ...local, Origin: 'http://localhost:5198' })).status, 403);
});

test('refuses to listen beyond loopback unless asked to', async (t) => {
  const { home, downloads } = await scratch(t, 'remote');
  const engine = spawn(process.execPath, [new URL('../dist/index.js', import.meta.url).pathname], {
    env: { PATH: process.env.PATH, PORT: String(await freePort()), HOST: '0.0.0.0', HOME: home, DOWNLOAD_DIR: downloads, NODE_ENV: 'production' },
    stdio: 'ignore',
  });
  t.after(() => engine.exitCode === null && engine.kill());
  const [code] = await Promise.race([once(engine, 'exit'), delay(8000).then(() => ['still running'])]);
  assert.notEqual(code, 0);
  assert.notEqual(code, 'still running');
});

test('file routes never follow links out of the download folder', async (t) => {
  const { dir, home, downloads } = await scratch(t, 'links');
  const outside = join(dir, 'outside');
  await mkdir(outside);
  await writeFile(join(outside, 'secret.txt'), 'private');
  await writeFile(join(downloads, 'inside.txt'), 'hello');
  await symlink(join(outside, 'secret.txt'), join(downloads, 'link.txt'));
  await symlink(outside, join(downloads, 'Elsewhere'));
  const { root } = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads });

  const inside = await fetch(root + '/api/v1/files/stream/inside.txt');
  assert.equal(inside.status, 200);
  assert.equal(await inside.text(), 'hello');
  assert.equal((await fetch(root + '/api/v1/files/stream/link.txt')).status, 403);
  assert.equal((await fetch(root + '/api/v1/files/stream/Elsewhere/secret.txt')).status, 403);
  assert.equal((await fetch(root + '/api/v1/files/stream/..%2Foutside%2Fsecret.txt')).status, 403);

  const listed = (await (await fetch(root + '/api/v1/files')).json()).files.map((f) => f.name);
  assert.deepEqual(listed, ['inside.txt']);

  // Deleting through a linked folder must not touch the folder's real contents.
  assert.equal((await fetch(root + '/api/v1/files/Elsewhere/secret.txt', { method: 'DELETE' })).status, 403);
  assert.equal(await readFile(join(outside, 'secret.txt'), 'utf8'), 'private');
  // Deleting a link removes only the link.
  assert.equal((await fetch(root + '/api/v1/files/link.txt', { method: 'DELETE' })).status, 200);
  assert.equal(existsSync(join(downloads, 'link.txt')), false);
  assert.equal(await readFile(join(outside, 'secret.txt'), 'utf8'), 'private');
});

test('Media Studio exports accept only known sources, never a raw path', async (t) => {
  const { home, downloads } = await scratch(t, 'convert');
  const { root } = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads });
  const res = await fetch(root + '/api/v1/convert/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ inputPath: '/etc/hosts', format: 'mp4' }),
  });
  assert.equal(res.status, 400);
});

test('a damaged state file is kept aside and the last good copy is used', async (t) => {
  const { home, downloads } = await scratch(t, 'state');
  const state = join(downloads, '.flux');
  await mkdir(state, { recursive: true });
  await writeFile(join(downloads, 'kept.pdf'), 'saved');
  await writeFile(join(state, 'state.json'), '{"downloads":[{"id":"cut-off-mid-wri');
  await writeFile(
    join(state, 'state.json.bak'),
    JSON.stringify({ downloads: [job('good-copy', downloads, 'kept.pdf')] }),
  );
  const { root } = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads });

  const { downloads: list } = await (await fetch(root + '/api/v1/downloads')).json();
  assert.deepEqual(list.map((d) => d.id), ['good-copy']);
  const names = await readdir(state);
  const corrupt = names.find((n) => n.startsWith('state.json.corrupt-'));
  assert.ok(corrupt, 'damaged file kept: ' + names.join(', '));
  assert.equal(await readFile(join(state, corrupt), 'utf8'), '{"downloads":[{"id":"cut-off-mid-wri');
});

test('removing a transfer keeps its files unless asked, and state is private', async (t) => {
  const { home, downloads } = await scratch(t, 'remove');
  const state = join(downloads, '.flux');
  await mkdir(state, { recursive: true });
  for (const name of ['one.pdf', 'two.pdf', 'three.pdf']) await writeFile(join(downloads, name), 'saved');
  await writeFile(
    join(state, 'state.json'),
    JSON.stringify({
      downloads: [
        job('one', downloads, 'one.pdf'),
        job('two', downloads, 'two.pdf'),
        job('three', downloads, 'three.pdf'),
      ],
    }),
  );
  const { root } = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads });

  assert.equal((await fetch(root + '/api/v1/downloads/one', { method: 'DELETE' })).status, 200);
  assert.equal(await readFile(join(downloads, 'one.pdf'), 'utf8'), 'saved');
  assert.equal((await fetch(root + '/api/v1/downloads/two?files=sometimes', { method: 'DELETE' })).status, 400);
  assert.equal((await fetch(root + '/api/v1/downloads/two?files=all', { method: 'DELETE' })).status, 200);
  assert.equal(existsSync(join(downloads, 'two.pdf')), false);

  const cleared = await fetch(root + '/api/v1/downloads/clear', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'completed' }),
  });
  assert.equal((await cleared.json()).cleared, 1);
  assert.equal(await readFile(join(downloads, 'three.pdf'), 'utf8'), 'saved');

  const saved = await until(
    () => readFile(join(state, 'state.json'), 'utf8').then(JSON.parse, () => null),
    (s) => s && s.downloads.length === 0,
    'state saved after removals',
  );
  assert.deepEqual(saved.downloads, []);
  if (process.platform !== 'win32') {
    assert.equal((await stat(join(state, 'state.json'))).mode & 0o777, 0o600);
    assert.equal((await stat(state)).mode & 0o077, 0);
  }
});

test('torrents refuse Tor rather than leak peer traffic outside it', async (t) => {
  const { home, downloads } = await scratch(t, 'tor');
  const { root } = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads });
  const magnet = 'magnet:?xt=urn:btih:' + 'a'.repeat(40) + '&dn=fixture';
  const viaTor = await fetch(root + '/api/v1/downloads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: magnet, useTor: true }),
  });
  assert.equal(viaTor.status, 400);
  assert.match((await viaTor.json()).error, /Tor/);
  const { downloads: list } = await (await fetch(root + '/api/v1/downloads')).json();
  assert.equal(list.length, 0);
});

test('a downloaded archive is not unpacked unless extraction is turned on', async (t) => {
  try {
    execFileSync('zip', ['-v'], { stdio: 'ignore' });
  } catch {
    t.skip('zip is not installed');
    return;
  }
  const { dir, home, downloads } = await scratch(t, 'extract');
  const work = join(dir, 'archive');
  await mkdir(work);
  await writeFile(join(work, 'note.txt'), 'inside the archive');
  execFileSync('zip', ['-q', join(dir, 'bundle.zip'), 'note.txt'], { cwd: work });
  const archive = await readFile(join(dir, 'bundle.zip'));
  const source = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': archive.length }).end(archive);
  });
  source.listen(0, '127.0.0.1');
  await once(source, 'listening');
  t.after(() => new Promise((resolve) => source.close(resolve)));
  const { root } = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads });

  const created = await fetch(root + '/api/v1/downloads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'http://127.0.0.1:' + source.address().port + '/bundle.zip', type: 'http' }),
  });
  assert.equal(created.status, 201);
  const { id } = await created.json();
  const done = await until(
    async () => (await (await fetch(root + '/api/v1/downloads')).json()).downloads.find((d) => d.id === id),
    (d) => d && (d.status === 'completed' || d.status === 'error'),
    'archive downloaded',
    30000,
  );
  assert.equal(done.status, 'completed', done.error);
  await delay(1500);
  const everything = execFileSync('find', [downloads, '-not', '-path', '*/.flux*'], { encoding: 'utf8' });
  assert.doesNotMatch(everything, /_extracted|note\.txt/);
});

// Run after npm run build. Regression tests for the 2026-12-24 data-isolation incident
// (docs/INCIDENT_2026-12-24.md): a script that imported engine modules with the real HOME read and
// rewrote the owner's state, and development runs could reach real data without noticing. Every
// case uses decoy homes made here; the account's real home is only ever compared, never opened.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, readdir, stat, writeFile, chmod } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { scratchDir } from './scratch.mjs';

const dist = new URL('../dist/', import.meta.url).pathname;
const guard = new URL('./isolation-guard.mjs', import.meta.url).pathname;

function run(args, env, timeout = 15000) {
  const child = spawn(process.execPath, args, { env: { PATH: process.env.PATH, NODE_ENV: 'production', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
  return once(child, 'exit').then(([code, signal]) => {
    clearTimeout(timer);
    return { code, signal, out };
  });
}

/** Every file under `dir` with its mode, size, modification time and contents. */
async function snapshot(dir) {
  const found = {};
  async function walk(path) {
    const info = await stat(path);
    found[path.slice(dir.length) || '/'] = { mode: info.mode, mtime: info.mtimeMs, size: info.size };
    if (info.isDirectory()) for (const name of await readdir(path)) await walk(join(path, name));
    else found[path.slice(dir.length)].text = await readFile(path, 'utf8');
  }
  await walk(dir);
  return found;
}

test('the isolation rules accept scratch folders and refuse real FLUX data', async () => {
  const { isolationProblem } = await import(dist + 'utils/isolation.js');
  const account = '/nonexistent-account/home';
  const scratch = '/nonexistent-scratch';
  const check = (s) => isolationProblem({ isolated: '1', accountHome: account, ...s });
  assert.equal(isolationProblem({ home: account, accountHome: account }), undefined, 'only isolated runs are checked');
  assert.equal(check({ home: scratch + '/home', downloadDir: scratch + '/downloads' }), undefined);
  assert.match(check({ home: account, downloadDir: scratch }), /HOME is your real home/);
  assert.match(check({ home: scratch + '/home' }), /Set DOWNLOAD_DIR/);
  for (const real of ['kelex-downloads', 'flux-downloads', 'kelex-downloads/sub', '.flux'])
    assert.match(check({ home: scratch + '/home', downloadDir: join(account, real) }), /DOWNLOAD_DIR is inside your real FLUX data/, real);
  assert.match(check({ home: join(account, '.kelex/h'), downloadDir: scratch }), /HOME is inside your real FLUX data/);
  // A dev profile elsewhere under the account home is fine: it is not FLUX's real data.
  assert.equal(check({ home: join(account, 'Library/FLUX Dev/home'), downloadDir: join(account, 'Library/FLUX Dev/downloads') }), undefined);
});

test('the isolation rules see through links and letter case, and refuse a download folder around real data', async () => {
  const { isolationProblem } = await import(dist + 'utils/isolation.js');
  // A decoy account made here: the real home is never used.
  const root = await scratchDir('flux-isolation-case-');
  const account = join(root, 'owner');
  await mkdir(join(account, 'kelex-downloads'), { recursive: true });
  const scratch = join(root, 'scratch');
  const check = (s) => isolationProblem({ isolated: '1', accountHome: account, home: join(scratch, 'home'), downloadDir: join(scratch, 'downloads'), ...s });
  assert.equal(check({}), undefined);
  assert.match(check({ downloadDir: account }), /DOWNLOAD_DIR is your real home/);
  assert.match(check({ downloadDir: root }), /contains your real FLUX data/);
  const { symlink } = await import('node:fs/promises');
  await symlink(account, join(root, 'link-to-owner'));
  assert.match(check({ home: join(root, 'link-to-owner') }), /HOME is your real home/);
  assert.match(check({ downloadDir: join(root, 'link-to-owner', 'kelex-downloads') }), /inside your real FLUX data/);
  if (process.platform === 'darwin' || process.platform === 'win32') {
    // These volumes ignore case: another spelling is the same folder.
    assert.match(check({ home: account.toUpperCase() }), /HOME is your real home/);
    assert.match(check({ downloadDir: join(account, 'Kelex-Downloads') }), /inside your real FLUX data/);
  }
});

test('an isolated engine without a scratch download folder stops before touching its home', async () => {
  const home = join(await scratchDir('flux-isolated-'), 'home');
  await mkdir(home);
  const { code, out } = await run([dist + 'index.js'], { HOME: home, FLUX_ISOLATED: '1', PORT: '0' });
  assert.equal(code, 1, out);
  assert.match(out, /Refusing to start with FLUX_ISOLATED=1: Set DOWNLOAD_DIR/);
  assert.deepEqual(await readdir(home), [], 'nothing was created in the home folder');
});

test('an isolated engine logs the folders it uses', async () => {
  const dir = await scratchDir('flux-isolated-');
  const home = join(dir, 'home');
  await mkdir(home);
  const child = spawn(process.execPath, [dist + 'index.js'], {
    env: { PATH: process.env.PATH, NODE_ENV: 'production', HOME: home, DOWNLOAD_DIR: join(dir, 'downloads'), FLUX_ISOLATED: '1', FLUX_TOKEN: 'a'.repeat(64), PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  try {
    const deadline = Date.now() + 15000;
    while (!/"msg":"Data folders"/.test(out) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
    const line = out.split('\n').find((l) => l.includes('"msg":"Data folders"'));
    assert.ok(line, out);
    const logged = JSON.parse(line);
    assert.equal(logged.downloads, join(dir, 'downloads'));
    assert.equal(logged.state, join(dir, 'downloads', '.flux'));
    assert.equal(logged.tools, join(home, '.flux'));
    assert.equal(logged.isolated, true);
  } finally {
    child.kill();
    await once(child, 'exit');
  }
});

test('importing engine services reads and writes nothing, even with a real-looking home', async () => {
  // The decoy is laid out like a Kelex install from before 3.0: a 0755 state folder, 0644 files.
  const home = join(await scratchDir('flux-decoy-'), 'home');
  const state = join(home, 'kelex-downloads', '.kelex');
  await mkdir(state, { recursive: true });
  await mkdir(join(home, '.kelex'));
  for (const [name, text] of [
    ['state.json', '{"downloads":[{"id":"decoy","url":"http://127.0.0.1:9/never","status":"queued"}]}'],
    ['rss.json', '{"feeds":[{"id":"f","url":"http://127.0.0.1:9/feed","enabled":true}]}'],
    ['credentials.json', '{"example.org":{"username":"decoy","password":"decoy"}}'],
  ]) {
    await writeFile(join(state, name), text);
    await chmod(join(state, name), 0o644);
  }
  await chmod(state, 0o755);
  const before = await snapshot(home);

  // What the incident did: load engine modules from a script, with no isolation set. The process
  // must also exit on its own, which means no queue processor, feed checker or timer was started.
  const modules = ['services/download-manager.js', 'services/rss.js', 'services/credentials.js', 'services/source-info.js', 'utils/auth.js', 'routes/system.js', 'routes/files.js'];
  const script = modules.map((m) => `await import(${JSON.stringify(dist + m)});`).join('\n');
  const { code, signal, out } = await run(['--input-type=module', '-e', script], { HOME: home }, 20000);
  assert.equal(signal, null, 'the importing script exited by itself:\n' + out);
  assert.equal(code, 0, out);
  assert.doesNotMatch(out, /Loaded stored site credentials/);
  assert.deepEqual(await snapshot(home), before, 'the decoy home is unchanged');
});

test('every engine and desktop test loads the isolation guard first', async () => {
  for (const dir of ['backend/test', 'desktop/test']) {
    const folder = new URL('../../' + dir + '/', import.meta.url).pathname;
    for (const name of (await readdir(folder)).filter((n) => n.endsWith('.test.mjs'))) {
      const firstImport = (await readFile(join(folder, name), 'utf8')).split('\n').find((l) => l.startsWith('import'));
      assert.match(firstImport, /isolation-guard\.mjs/, `${dir}/${name} must import the isolation guard before anything else`);
    }
  }
});

test('the test guard refuses the real home', async () => {
  // Runs only the guard, with HOME set to the account's real home: nothing else is loaded.
  const { code, out } = await run(['--import', guard, '-e', 'console.log("ran")'], { HOME: os.userInfo().homedir });
  assert.equal(code, 1);
  assert.match(out, /Refusing to run FLUX tests with your real HOME/);
  assert.doesNotMatch(out, /ran/);
});

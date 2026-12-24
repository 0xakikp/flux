import './isolation-guard.mjs';
// Run after npm run build. Site logins moving from the plaintext file into a secure store and back
// (docs/design/CREDENTIAL_STORE.md). The secure store is never the real Keychain: the first tests
// use the in-memory store, the engine tests a stand-in for the desktop app's vault on a Unix
// socket in a temporary folder. Every engine gets a temporary HOME and download folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { scratchDir } from './scratch.mjs';
import { authEnv } from './auth-env.mjs';

const { MemoryCredentialBackend } = await import('../dist/services/credential-backends.js');
const { migrateToSecureStore, rollbackToFile, readJournal } = await import('../dist/services/credential-migration.js');

const logins = {
  'example.com': { username: 'ana@example.com', password: 'p"a ss#\\$(x)' },
  'video.example.org': { username: 'ben', password: 'sw0rdfish' },
  'third.example.net': { username: 'cy', password: 'correct horse' },
};
const silent = () => {};

async function fixture(prefix, contents = JSON.stringify(logins)) {
  const dir = await scratchDir(prefix);
  const paths = { file: join(dir, 'credentials.json'), journal: join(dir, 'credentials-migration.json') };
  await writeFile(paths.file, contents, { mode: 0o600 });
  return { dir, paths };
}
const entries = (store) => Object.fromEntries([...store.data].map(([d, c]) => [d, { ...c }]));

test('every login moves to the store, is read back, and only then is the file removed', async () => {
  const { dir, paths } = await fixture('flux-cred-move-');
  await writeFile(paths.file + '.bak', JSON.stringify(logins), { mode: 0o600 });
  const store = new MemoryCredentialBackend();

  const result = await migrateToSecureStore(paths, store, silent);
  assert.equal(result.status, 'migrated');
  assert.deepEqual(result.domains.sort(), Object.keys(logins).sort());
  assert.deepEqual(entries(store), logins);
  assert.ok(!existsSync(paths.file) && !existsSync(paths.file + '.bak'), 'the plaintext file and its backup are gone');
  const journal = await readJournal(paths.journal);
  assert.equal(journal.state, 'done');
  assert.equal(journal.version, 1);

  const text = await readFile(paths.journal, 'utf8');
  for (const { username, password } of Object.values(logins)) {
    assert.ok(!text.includes(username) && !text.includes(password), 'the journal names domains only');
  }
  assert.deepEqual((await readdir(dir)).sort(), ['credentials-migration.json']);
  assert.equal((await migrateToSecureStore(paths, store, silent)).status, 'nothing-to-migrate');
});

test('a migration stopped halfway keeps the file and finishes on the next start', async () => {
  const { paths } = await fixture('flux-cred-resume-');
  const before = await readFile(paths.file);
  const shared = new Map();

  const first = await migrateToSecureStore(paths, new MemoryCredentialBackend(shared, { failSetFrom: 2 }), silent);
  assert.equal(first.status, 'failed');
  assert.equal(first.copied.length, 1);
  assert.deepEqual(await readFile(paths.file), before, 'the file is untouched');
  assert.equal((await readJournal(paths.journal)).state, 'copying');

  const second = await migrateToSecureStore(paths, new MemoryCredentialBackend(shared), silent);
  assert.equal(second.status, 'migrated');
  assert.equal(second.resumed, true);
  assert.deepEqual(Object.fromEntries(shared), logins);
  assert.ok(!existsSync(paths.file));
});

test('stopped after the copy was verified: the next start only removes the file', async () => {
  const { paths } = await fixture('flux-cred-verified-');
  const store = new MemoryCredentialBackend(new Map(Object.entries(logins)));
  // As if the process stopped between "verified" and removing the file.
  await writeFile(
    paths.journal,
    JSON.stringify({ migration: 'credentials-file-to-secure-store', version: 1, target: 'memory', state: 'verified', domains: Object.keys(logins), skipped: 0 }),
  );
  const again = await migrateToSecureStore(paths, store, silent);
  assert.equal(again.status, 'migrated');
  assert.equal(again.resumed, true);
  assert.ok(!existsSync(paths.file));

  // Stopped after removing the file but before the journal said "done".
  const { paths: gone } = await fixture('flux-cred-verified2-');
  await writeFile(
    gone.journal,
    JSON.stringify({ migration: 'credentials-file-to-secure-store', version: 1, target: 'memory', state: 'verified', domains: ['example.com'], skipped: 0 }),
  );
  await writeFile(gone.file + '.bak', '{}');
  await (await import('node:fs/promises')).rm(gone.file);
  const finished = await migrateToSecureStore(gone, new MemoryCredentialBackend(), silent);
  assert.equal(finished.status, 'migrated');
  assert.ok(!existsSync(gone.file + '.bak'), 'the leftover backup is removed');
  assert.equal((await readJournal(gone.journal)).state, 'done');
});

test('a file that cannot be read is left exactly as it is and nothing is written to the store', async () => {
  const broken = '{"example.com": {"username": "ana", "password": "unterminated';
  const { dir, paths } = await fixture('flux-cred-corrupt-', broken);
  const store = new MemoryCredentialBackend();
  const result = await migrateToSecureStore(paths, store, silent);
  assert.equal(result.status, 'source-unreadable');
  assert.equal(await readFile(paths.file, 'utf8'), broken);
  assert.equal(store.sets, 0);
  assert.deepEqual(await readdir(dir), ['credentials.json'], 'no journal, backup or renamed copy');
});

test('a store that does not return what was written stops the migration and keeps the file', async () => {
  const { paths } = await fixture('flux-cred-verify-');
  const result = await migrateToSecureStore(paths, new MemoryCredentialBackend(new Map(), { corruptWrites: true }), silent);
  assert.equal(result.status, 'failed');
  assert.match(result.error, /did not read back/);
  assert.deepEqual(JSON.parse(await readFile(paths.file, 'utf8')), logins);
});

test('entries that are not a username and password are kept aside, not dropped', async () => {
  const odd = { ...logins, 'half.example': { username: 'only-a-name' } };
  const { dir, paths } = await fixture('flux-cred-skipped-', JSON.stringify(odd));
  const result = await migrateToSecureStore(paths, new MemoryCredentialBackend(), silent);
  assert.equal(result.status, 'migrated');
  assert.equal(result.skipped, 1);
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'credentials.skipped.json'), 'utf8')), { 'half.example': { username: 'only-a-name' } });
});

test('a rollback writes the file, reads it back, then empties the store; logins in the file win', async () => {
  const { paths } = await fixture('flux-cred-rollback-');
  const store = new MemoryCredentialBackend();
  await migrateToSecureStore(paths, store, silent);
  // An older FLUX wrote a newer password to the file after the move.
  const newer = { 'example.com': { username: 'ana@example.com', password: 'changed' } };
  await writeFile(paths.file, JSON.stringify(newer));

  const result = await rollbackToFile(paths, store, silent);
  assert.equal(result.status, 'rolled-back');
  assert.deepEqual(JSON.parse(await readFile(paths.file, 'utf8')), { ...logins, ...newer });
  assert.equal(store.data.size, 0);
  assert.equal((await readJournal(paths.journal)).state, 'rolled-back');

  // And forward again.
  assert.equal((await migrateToSecureStore(paths, store, silent)).status, 'migrated');
  assert.deepEqual(entries(store), { ...logins, ...newer });
});

test('a rollback onto an unreadable file changes nothing', async () => {
  const { paths } = await fixture('flux-cred-rollback-broken-', 'not json');
  const store = new MemoryCredentialBackend(new Map(Object.entries(logins)));
  const result = await rollbackToFile(paths, store, silent);
  assert.equal(result.status, 'file-unreadable');
  assert.equal(await readFile(paths.file, 'utf8'), 'not json');
  assert.equal(store.data.size, 3);
});

// ---- The engine, with a stand-in for the desktop app's vault -------------------------------

/** Speaks the vault protocol (backend/src/services/credential-backends.ts) from a Map. */
async function fakeVault(dir, { stallSetFrom } = {}) {
  const data = new Map();
  const calls = [];
  // A socket path has at most 104 bytes on macOS. Under a long TMPDIR the socket goes in a short
  // private folder of its own instead, removed when the vault closes.
  const own = Buffer.byteLength(join(dir, 'vault.sock')) > 100 ? await mkdtemp('/tmp/flux-vault-') : undefined;
  const path = join(own ?? dir, 'vault.sock');
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const request = JSON.parse(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        calls.push(request.op);
        const reply = (body) => socket.write(JSON.stringify({ id: request.id, ok: true, ...body }) + '\n');
        if (request.op === 'hello') reply({ version: 1, store: 'keychain' });
        else if (request.op === 'list') reply({ domains: [...data.keys()] });
        else if (request.op === 'get') reply({ credential: data.get(request.domain) ?? null });
        else if (request.op === 'delete') reply({ deleted: data.delete(request.domain) });
        else if (request.op === 'set') {
          const sets = calls.filter((op) => op === 'set').length;
          if (stallSetFrom && sets >= stallSetFrom) continue; // never answers, as if the app hung
          data.set(request.domain, request.credential);
          reply({});
        }
      }
    });
    socket.on('error', () => {});
  });
  server.listen(path);
  await once(server, 'listening');
  // Hang up on the engine too, as the app does when it quits; otherwise close() waits for it.
  const close = () => {
    for (const socket of sockets) socket.destroy();
    return new Promise((resolve) => server.close(resolve)).then(() => own && rm(own, { recursive: true, force: true }));
  };
  return { path, data, calls, close };
}

async function freePort() {
  const probe = http.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

async function until(read, accept, message, ms = 10000) {
  const start = Date.now();
  let value;
  while (Date.now() - start < ms) {
    value = await read().catch(() => undefined);
    if (accept(value)) return value;
    await delay(100);
  }
  throw new Error(message + ': ' + JSON.stringify(value));
}

function startEngine(t, dir, vars) {
  return (async () => {
    const port = await freePort();
    const engine = spawn(process.execPath, [new URL('../dist/index.js', import.meta.url).pathname], {
      env: {
        PATH: process.env.PATH,
        PORT: String(port),
        HOST: '127.0.0.1',
        NODE_ENV: 'production',
        HOME: join(dir, 'home'),
        DOWNLOAD_DIR: join(dir, 'downloads'),
        FLUX_ISOLATED: '1',
        ...authEnv,
        ...vars,
      },
      stdio: 'ignore',
    });
    const stop = async (signal = 'SIGTERM') => {
      if (engine.exitCode !== null || engine.signalCode !== null) return;
      const exited = once(engine, 'exit');
      engine.kill(signal);
      await exited;
    };
    t.after(() => stop());
    const root = `http://127.0.0.1:${port}/api/v1/settings/credentials`;
    const logins = () => fetch(root).then((r) => r.json());
    return { engine, root, logins, stop };
  })();
}

async function engineFixture(prefix) {
  const dir = await scratchDir(prefix);
  const state = join(dir, 'downloads', '.flux');
  await mkdir(join(dir, 'home'), { recursive: true });
  await mkdir(state, { recursive: true, mode: 0o700 });
  const file = join(state, 'credentials.json');
  await writeFile(file, JSON.stringify(logins), { mode: 0o600 });
  return { dir, state, file };
}

test('the engine moves logins into the app vault, then saves and removes them there', async (t) => {
  const { dir, file } = await engineFixture('flux-cred-engine-');
  const vault = await fakeVault(dir);
  t.after(vault.close);
  const { root, logins: list } = await startEngine(t, dir, { FLUX_CREDENTIAL_STORE: 'keychain', FLUX_VAULT_SOCKET: vault.path });

  const listed = await until(list, (j) => j?.credentials?.length === 3, 'Logins were not listed');
  assert.equal(listed.store, 'keychain');
  assert.ok(listed.credentials.every((c) => !('password' in c)), 'passwords are never returned');
  assert.deepEqual(Object.fromEntries(vault.data), logins);
  assert.ok(!existsSync(file), 'the plaintext file was removed');

  const added = await fetch(root, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ domain: 'New.Example', username: 'dee', password: 'pw' }) });
  assert.equal(added.status, 201);
  assert.equal((await added.json()).store, 'keychain');
  assert.deepEqual(vault.data.get('new.example'), { username: 'dee', password: 'pw' });
  assert.ok(!existsSync(file), 'a new login is not written to a file');

  assert.equal((await fetch(root + '/video.example.org', { method: 'DELETE' })).status, 200);
  assert.ok(!vault.data.has('video.example.org'));
});

test('an engine killed in the middle of the move loses nothing and finishes on the next start', async (t) => {
  const { dir, file } = await engineFixture('flux-cred-kill-');
  const before = await readFile(file);
  const stalled = await fakeVault(dir, { stallSetFrom: 2 });
  const first = await startEngine(t, dir, { FLUX_CREDENTIAL_STORE: 'keychain', FLUX_VAULT_SOCKET: stalled.path });
  await until(async () => stalled.calls.filter((op) => op === 'set').length, (n) => n >= 2, 'The engine did not start moving logins');
  await first.stop('SIGKILL');
  await stalled.close();
  assert.deepEqual(await readFile(file), before, 'the file survives the kill byte for byte');
  assert.equal(stalled.data.size, 1);

  // The app restarts the engine with a vault that answers; it keeps what was already copied.
  const vault = await fakeVault(dir);
  t.after(vault.close);
  for (const [domain, credential] of stalled.data) vault.data.set(domain, credential);
  const second = await startEngine(t, dir, { FLUX_CREDENTIAL_STORE: 'keychain', FLUX_VAULT_SOCKET: vault.path });
  await until(second.logins, (j) => j?.credentials?.length === 3, 'Logins were not listed after the restart');
  assert.deepEqual(Object.fromEntries(vault.data), logins);
  assert.ok(!existsSync(file));
});

test('without the app, keychain mode keeps using the file; choosing the file again moves logins back', async (t) => {
  const { dir, file, state } = await engineFixture('flux-cred-modes-');
  const alone = await startEngine(t, dir, { FLUX_CREDENTIAL_STORE: 'keychain' });
  const listed = await until(alone.logins, (j) => j?.credentials?.length === 3, 'Logins were not listed');
  assert.equal(listed.store, 'file');
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), logins);
  await alone.stop();

  const vault = await fakeVault(dir);
  t.after(vault.close);
  const moved = await startEngine(t, dir, { FLUX_CREDENTIAL_STORE: 'keychain', FLUX_VAULT_SOCKET: vault.path });
  await until(moved.logins, (j) => j?.store === 'keychain' && j.credentials.length === 3, 'Logins did not move');
  await moved.stop();
  assert.ok(!existsSync(file));

  const back = await startEngine(t, dir, { FLUX_CREDENTIAL_STORE: 'file', FLUX_VAULT_SOCKET: vault.path });
  const restored = await until(back.logins, (j) => j?.store === 'file' && j.credentials.length === 3, 'Logins did not move back');
  assert.equal(restored.credentials.length, 3);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), logins);
  assert.equal(vault.data.size, 0, 'the vault was emptied after the file was read back');
  assert.equal((await readJournal(join(state, 'credentials-migration.json'))).state, 'rolled-back');
});

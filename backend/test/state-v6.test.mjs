// Run after npm run build. State version 6: a job's proxy keeps its address, and a login in it
// moves to the credential store, named by `proxyCredential`. A synthetic version 5 queue (and its
// backup) with logins in its proxies loads with every proxy still working, the logins gone from
// state.json and state.json.bak, one stored login per proxy and login, Tor jobs on the Tor
// address, and site logins untouched. A store that cannot save keeps the logins where they were.
// Loopback fixtures only: a source and an HTTP proxy that requires the synthetic login.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { scratchDir } from './scratch.mjs';
import { httpProxy, listen, SECRET_PASS, SECRET_USER, startEngine, until } from './net-fixtures.mjs';
import { rawFetch } from './auth-env.mjs';

const OTHER_PASS = 'another-secret-55';

async function source(t) {
  const body = Buffer.alloc(32 * 1024, 9);
  const server = http.createServer((req, res) => res.writeHead(200, { 'Content-Length': body.length }).end(body));
  const port = await listen(server);
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return port;
}

function job(id, fields) {
  return {
    id,
    url: 'http://127.0.0.1:9/' + id + '.bin',
    filename: id + '.bin',
    type: 'http',
    status: 'completed',
    progress: 100,
    size: 1,
    downloaded: 1,
    speed: 0,
    speedHistory: [],
    connections: 0,
    eta: 'Done',
    createdAt: '2026-12-01T10:00:00.000Z',
    priority: 'normal',
    category: 'General',
    ...fields,
  };
}

async function versionFive(t, { siteLogin = true } = {}) {
  const dir = await scratchDir('flux-state6-');
  const home = join(dir, 'home');
  const downloads = join(dir, 'downloads');
  const tmp = join(dir, 'tmp');
  const state = join(downloads, '.flux');
  await mkdir(state, { recursive: true, mode: 0o700 });
  await mkdir(tmp);
  const port = await source(t);
  const proxy = await httpProxy(t, { login: { user: SECRET_USER, pass: SECRET_PASS } });
  const withLogin = 'http://' + SECRET_USER + ':' + SECRET_PASS + '@127.0.0.1:' + proxy.port;
  const saved = {
    version: 5,
    settings: { maxConcurrent: 2, maxRetries: 0, torDefault: false, totalLimit: false, networkWait: 0, resumeOnLaunch: false },
    downloads: [
      // Queued: it runs at start, through the proxy, with the login from the store.
      job('a', { url: 'http://127.0.0.1:' + port + '/a.bin', status: 'queued', progress: 0, size: 0, downloaded: 0, eta: 'Queued', proxy: withLogin }),
      job('b', { proxy: withLogin }),
      job('c', { proxy: 'socks5h://other:' + OTHER_PASS + '@127.0.0.1:1080' }),
      job('d', { useTor: true, proxy: 'socks5://127.0.0.1:9050' }),
      job('e', { proxy: 'http://127.0.0.1:3128' }),
      job('f', { proxy: 'not a url ' + SECRET_USER + ':' + SECRET_PASS + '@host' }),
    ],
    queue: ['a'],
    active: [],
    speedLimitBps: 0,
    uploadLimit: '1K',
    highThroughput: true,
  };
  await writeFile(join(state, 'state.json'), JSON.stringify(saved), { mode: 0o600 });
  await writeFile(join(state, 'state.json.bak'), JSON.stringify(saved), { mode: 0o600 });
  if (siteLogin)
    await writeFile(join(state, 'credentials.json'), JSON.stringify({ 'example.com': { username: 'me', password: 'site-pass-1' } }), { mode: 0o600 });
  return { home, downloads, tmp, state, proxy, vars: { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp } };
}

const read = async (file) => readFile(file, 'utf8');

test('a version 5 queue moves its proxy logins to the credential store and keeps every proxy working', async (t) => {
  const fixture = await versionFive(t);
  const { state, proxy } = fixture;
  let engine = await startEngine(t, fixture.vars);
  // The queued job ran through the proxy with its login, which came from the store.
  const a = await until(async () => (await engine.call('/downloads/a')).body, (j) => j.status === 'completed', 'The migrated job did not run', 20000);
  assert.ok(proxy.requests.some((r) => r.auth === 'ok'), 'the proxy got the login');
  assert.ok(proxy.requests.every((r) => r.auth !== 'wrong'));
  assert.equal(a.proxy, 'http://127.0.0.1:' + proxy.port);
  await engine.stop();

  const saved = JSON.parse(await read(join(state, 'state.json')));
  assert.equal(saved.version, 6);
  const byId = Object.fromEntries(saved.downloads.map((d) => [d.id, d]));
  assert.equal(byId.a.proxy, 'http://127.0.0.1:' + proxy.port);
  assert.equal(byId.b.proxy, byId.a.proxy);
  assert.match(byId.a.proxyCredential, /^flux-proxy:[0-9a-f-]{36}$/);
  assert.equal(byId.b.proxyCredential, byId.a.proxyCredential, 'one stored login for one proxy and login');
  assert.equal(byId.c.proxy, 'socks5h://127.0.0.1:1080');
  assert.notEqual(byId.c.proxyCredential, byId.a.proxyCredential);
  assert.equal(byId.d.proxy, 'socks5h://127.0.0.1:9050', 'the old Tor default resolves names through Tor now');
  assert.equal(byId.d.proxyCredential, undefined);
  assert.equal(byId.e.proxy, 'http://127.0.0.1:3128', 'a proxy without a login is kept as it was');
  assert.equal(byId.e.proxyCredential, undefined);
  assert.equal(byId.f.proxy, '***@host', 'an address FLUX cannot read keeps nothing that looks like a login');
  for (const file of ['state.json', 'state.json.bak']) {
    const text = await read(join(state, file));
    for (const secret of [SECRET_PASS, OTHER_PASS]) assert.ok(!text.includes(secret), file + ' still holds a login');
  }
  const store = JSON.parse(await read(join(state, 'credentials.json')));
  assert.deepEqual(store['example.com'], { username: 'me', password: 'site-pass-1' }, 'site logins are untouched');
  assert.deepEqual(store[byId.a.proxyCredential], { username: SECRET_USER, password: SECRET_PASS });
  assert.deepEqual(store[byId.c.proxyCredential], { username: 'other', password: OTHER_PASS });
  assert.equal(Object.keys(store).length, 3);

  // A second start changes nothing; site logins list without the proxy logins; removing the
  // last job that names a login removes the login.
  engine = await startEngine(t, fixture.vars);
  const sites = (await engine.call('/settings/credentials')).body.credentials.map((c) => c.domain);
  assert.deepEqual(sites, ['example.com']);
  assert.equal((await engine.call('/downloads/a')).body.proxyCredential, byId.a.proxyCredential);
  assert.equal((await engine.call('/downloads/a', 'DELETE')).status, 200);
  assert.ok(JSON.parse(await read(join(state, 'credentials.json')))[byId.a.proxyCredential], 'still used by b');
  assert.equal((await engine.call('/downloads/b', 'DELETE')).status, 200);
  assert.equal(JSON.parse(await read(join(state, 'credentials.json')))[byId.a.proxyCredential], undefined);
  await engine.stop();
  assert.equal(JSON.parse(await read(join(state, 'state.json'))).downloads.find((d) => d.id === 'c').proxyCredential, byId.c.proxyCredential);
});

test('Download again reuses a stored proxy login only for FLUX itself and only with that job’s proxy', async (t) => {
  const fixture = await versionFive(t);
  const engine = await startEngine(t, fixture.vars);
  const b = (await engine.call('/downloads/b')).body;
  const again = await engine.call('/downloads', 'POST', { url: 'http://127.0.0.1:9/again.bin', filename: 'again.bin', proxy: b.proxy, proxyCredential: b.proxyCredential });
  assert.equal(again.status, 201, again.raw);
  assert.equal(again.body.proxyCredential, b.proxyCredential);
  const elsewhere = await engine.call('/downloads', 'POST', { url: 'http://127.0.0.1:9/x.bin', proxy: 'http://127.0.0.1:1', proxyCredential: b.proxyCredential });
  assert.equal(elsewhere.status, 400);
  assert.match(elsewhere.body.error, /no longer stored/);
  const invented = await engine.call('/downloads', 'POST', { url: 'http://127.0.0.1:9/y.bin', proxy: b.proxy, proxyCredential: 'flux-proxy:00000000-0000-4000-8000-000000000000' });
  assert.equal(invented.status, 400);
  // A paired extension (scope "capture") may add links, but not name a stored login.
  const origin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
  const asked = await rawFetch(engine.root + '/api/v1/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ name: 'FLUX Capture (Chrome)' }),
  });
  const pairing = await asked.json();
  assert.equal((await engine.call('/clients/pending/' + pairing.id + '/approve', 'POST')).status, 200);
  const { token } = await (await rawFetch(engine.root + '/api/v1/pair/' + pairing.id, { headers: { Origin: origin } })).json();
  const asExtension = (body) =>
    rawFetch(engine.root + '/api/v1/downloads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin, Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
  assert.equal((await asExtension({ url: 'http://127.0.0.1:9/z.bin', proxy: b.proxy, proxyCredential: b.proxyCredential })).status, 403);
  const plain = await asExtension({ url: 'http://127.0.0.1:9/z.bin', filename: 'z.bin', useTor: false });
  assert.equal(plain.status, 201, 'the extension can still add links');
  await engine.call('/downloads/' + (await plain.json()).id, 'DELETE');
  await engine.call('/downloads/' + again.body.id, 'DELETE');
});

test('when the credential store cannot save, the logins stay in state.json and the jobs keep working', async (t) => {
  const fixture = await versionFive(t, { siteLogin: false });
  // A folder where the credentials file belongs: the store cannot load or save.
  await mkdir(join(fixture.state, 'credentials.json'));
  const engine = await startEngine(t, fixture.vars);
  await until(async () => (await engine.call('/downloads/a')).body, (j) => j.status === 'completed', 'The job did not run with its login', 20000);
  assert.ok(fixture.proxy.requests.some((r) => r.auth === 'ok'));
  // The API shows the address only; the engine says what happened.
  const listed = (await engine.call('/downloads')).raw;
  assert.ok(!listed.includes(SECRET_PASS));
  assert.match(engine.output(), /Proxy logins could not be moved to the credential store/);
  assert.ok(!engine.output().includes(SECRET_PASS));
  await engine.stop();
  const saved = JSON.parse(await read(join(fixture.state, 'state.json')));
  assert.equal(saved.version, 6);
  const a = saved.downloads.find((d) => d.id === 'a');
  assert.ok(a.proxy.includes(SECRET_PASS), 'the login is kept, not dropped');
  assert.equal(a.proxyCredential, undefined);
});

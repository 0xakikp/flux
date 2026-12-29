// Run after npm run build. Controls found missing or untested in the 3.0 release review: what a
// paired browser (capture scope) may choose, request targets with a fragment, query strings in 404
// replies and logs, the Vite dev server's origin, expired media tickets and the engine's own folder
// behind the file routes. Every engine has a scratch home; every source is on loopback.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createHash, createHmac } from 'node:crypto';
import { join } from 'node:path';
import { stat } from 'node:fs/promises';
import { scratchDir } from './scratch.mjs';
import { rawFetch, TOKEN } from './auth-env.mjs';
import { closedPort, startEngine, until } from './net-fixtures.mjs';

const ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const json = { 'Content-Type': 'application/json' };

async function engineIn(t, prefix) {
  const dir = await scratchDir(prefix);
  const engine = await startEngine(t, { HOME: join(dir, 'home'), DOWNLOAD_DIR: join(dir, 'downloads') });
  return { ...engine, dir };
}

/** An engine with a paired browser: `as` sends with the browser's capture-scope token. */
async function paired(t) {
  const engine = await engineIn(t, 'flux-scope-');
  const asked = await (await rawFetch(engine.root + '/api/v1/pair', { method: 'POST', headers: { ...json, Origin: ORIGIN }, body: '{}' })).json();
  assert.equal((await engine.call('/clients/pending/' + asked.id + '/approve', 'POST')).status, 200);
  const { token } = await (await rawFetch(engine.root + '/api/v1/pair/' + asked.id, { headers: { Origin: ORIGIN } })).json();
  assert.match(token, /^[0-9a-f]{64}$/);
  const as = (path, body) =>
    rawFetch(engine.root + '/api/v1' + path, { method: 'POST', headers: { ...json, Origin: ORIGIN, Authorization: 'Bearer ' + token }, body: JSON.stringify(body) })
      .then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
  return { ...engine, token, as };
}

test('a paired browser cannot choose a proxy, a browser cookie store or other options FLUX itself sets', async (t) => {
  const { call, as } = await paired(t);
  assert.equal((await call('/system/settings', 'POST', { torDefault: true })).status, 200);
  const fixture = 'http://127.0.0.1:' + (await closedPort());
  for (const [path, body] of [
    ['/downloads', { url: fixture + '/a.bin', proxy: 'http://127.0.0.1:9' }],
    ['/downloads/inspect', { url: fixture + '/b.bin', proxy: 'socks5://127.0.0.1:9' }],
    ['/downloads', { url: fixture + '/watch', type: 'youtube', cookiesFromBrowser: 'chrome' }],
    ['/downloads/inspect', { url: fixture + '/watch', type: 'youtube', cookiesFromBrowser: 'safari' }],
    ['/downloads', { url: fixture + '/c.bin', force: true }],
    ['/downloads', { url: fixture + '/d.bin', category: 'Programs' }],
    ['/downloads', { url: fixture + '/e.bin', priority: 'highest' }],
    ['/downloads', { url: fixture + '/f.torrent', seedTime: 999 }],
    ['/downloads', { url: fixture + '/g.mp4', type: 'convert' }],
  ]) {
    const res = await as(path, body);
    assert.equal(res.status, 403, path + ' ' + JSON.stringify(body));
    assert.match(res.body.error, /chosen in FLUX itself/);
  }
  const list = (await call('/downloads')).body.downloads;
  assert.deepEqual(list, [], 'nothing was added');
  // What the extension does send is still taken.
  const sent = await as('/downloads', { url: fixture + '/ok.bin', type: 'http', filename: 'ok.bin', referer: fixture + '/', userAgent: 'Test', browserCookies: [{ name: 'a', value: 'b', path: '/', secure: false }] });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  assert.equal(sent.body.useTor, true, 'it keeps the Tor default');
});

test('a request target with a fragment is refused before the scope check', async (t) => {
  const { port, token, call } = await paired(t);
  const added = await call('/downloads', 'POST', { url: 'http://127.0.0.1:' + (await closedPort()) + '/x.bin', filename: 'x.bin' });
  assert.equal(added.status, 201);
  const raw = (target, body) =>
    new Promise((resolve) => {
      const socket = net.connect(port, '127.0.0.1');
      const text = JSON.stringify(body);
      socket.end(
        `POST ${target} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nAuthorization: Bearer ${token}\r\nContent-Type: application/json\r\nContent-Length: ${text.length}\r\nConnection: close\r\n\r\n${text}`,
      );
      let out = '';
      socket.on('data', (d) => (out += d));
      socket.on('close', () => resolve(Number(out.split(' ')[1])));
    });
  for (const target of ['/api/v1/downloads/pause-all#/pause', '/api/v1/downloads/batch#/pause', '/api/v1/downloads/clear#/retry'])
    assert.equal(await raw(target, { action: 'remove', ids: [added.body.id], status: 'error', files: 'all' }), 400, target);
  // Without the fragment the scope check answers, as before.
  assert.equal(await raw('/api/v1/downloads/batch', { action: 'remove', ids: [added.body.id] }), 403);
  assert.equal((await call('/downloads/' + added.body.id)).status, 200, 'the transfer is still there');
});

test('a 404 reply and the engine log name the path without its query string', async (t) => {
  const engine = await engineIn(t, 'flux-404-');
  const res = await fetch(engine.root + '/api/v1/no-such-route/x?t=1999999999999.secret-ticket-value&sig=SIGNED-SECRET-123');
  assert.equal(res.status, 404);
  const body = await res.text();
  assert.match(body, /no-such-route\/x/);
  assert.doesNotMatch(body, /secret-ticket-value|SIGNED-SECRET-123/);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.doesNotMatch(engine.output(), /secret-ticket-value|SIGNED-SECRET-123/);
});

test('a release engine does not trust the Vite dev server origin unless it is named', async (t) => {
  const engine = await engineIn(t, 'flux-vite-');
  for (const origin of ['http://localhost:5173', 'http://127.0.0.1:5173']) {
    const res = await fetch(engine.root + '/api/v1/downloads', { headers: { Origin: origin } });
    assert.equal(res.status, 403, origin);
    const pairing = await rawFetch(engine.root + '/api/v1/pair', { method: 'POST', headers: { ...json, Origin: origin }, body: '{}' });
    assert.equal(pairing.status, 403, 'no pairing request from ' + origin);
  }
  const dir = await scratchDir('flux-vite-named-');
  const named = await startEngine(t, { HOME: join(dir, 'home'), DOWNLOAD_DIR: join(dir, 'downloads'), FLUX_ALLOWED_ORIGINS: 'http://localhost:5173' });
  assert.equal((await fetch(named.root + '/api/v1/downloads', { headers: { Origin: 'http://localhost:5173' } })).status, 200);
});

test('an expired media ticket is refused even with a valid signature, and file routes never serve the engine folder', async (t) => {
  const engine = await engineIn(t, 'flux-ticket-');
  const key = createHash('sha256').update(TOKEN).digest();
  const sign = (at) => at + '.' + createHmac('sha256', key).update('flux-ticket:' + at).digest('hex');
  const path = engine.root + '/api/v1/files/stream/General/none.bin?t=';
  // A ticket signed like the engine's, but expired a second ago.
  assert.equal((await rawFetch(path + sign(Date.now() - 1000))).status, 401, 'expired');
  // The same signature for a time still ahead reaches the route (which has no such file).
  assert.notEqual((await rawFetch(path + sign(Date.now() + 60000))).status, 401, 'valid ticket');
  // The engine's own folder (credentials, state) is never served, with a ticket or a token.
  assert.equal((await engine.call('/settings/credentials', 'POST', { domain: 'site.test', username: 'standin', password: 'standin-pass' })).status, 201);
  assert.equal((await engine.call('/system/settings', 'POST', { maxConcurrent: 4 })).status, 200);
  await until(() => stat(join(engine.dir, 'downloads', '.flux', 'state.json')).then(() => true, () => false), Boolean, 'state.json was not saved', 10000);
  await stat(join(engine.dir, 'downloads', '.flux', 'credentials.json'));
  const { ticket } = (await engine.call('/auth/ticket')).body;
  for (const name of ['.flux/state.json', '.flux/credentials.json', '.kelex/state.json', 'General/../.flux/state.json'])
    for (const url of [engine.root + '/api/v1/files/stream/' + name + '?t=' + ticket, engine.root + '/api/v1/files/stream/' + name]) {
      const res = await (url.includes('?t=') ? rawFetch : fetch)(url);
      assert.ok([400, 403, 404].includes(res.status), url + ' answered ' + res.status);
    }
});

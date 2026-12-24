import '../../backend/test/isolation-guard.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import { createHash, createHmac } from 'node:crypto';

const extensionScript = (name) => readFile(new URL('../../extension/' + name, import.meta.url), 'utf8');
const [links, engine] = await Promise.all([extensionScript('links.js'), extensionScript('engine.js')]);

test('YouTube embeds and short links queue the same full video', () => {
  const { youtubeWatchUrl } = vm.runInNewContext(links + '\n;({youtubeWatchUrl})', { URL });
  const id = 'jNQXAC9IVRw';
  for (const url of [
    'https://youtu.be/' + id + '?t=5',
    'https://m.youtube.com/watch?v=' + id + '&t=5',
    'https://www.youtube.com/shorts/' + id,
    'https://www.youtube-nocookie.com/embed/' + id,
  ])
    assert.equal(youtubeWatchUrl(url), 'https://www.youtube.com/watch?v=' + id);
  assert.equal(youtubeWatchUrl('https://example.org/watch?v=' + id), null);
  assert.equal(youtubeWatchUrl('https://youtube.com/watch?v=bad'), null);
});

const proofFor = (token, port, challenge) =>
  createHmac('sha256', createHash('sha256').update(token).digest())
    .update('flux-proof:' + port + ':' + challenge)
    .digest('hex');

// Loads engine.js with fake engines on 3001/3002 and a fake chrome.storage. Each engine knows one
// client token; `provesFor` makes it answer as if reached on another port (a relay).
function extension({ engines, pairing }) {
  const stored = pairing ? { fluxPairing: pairing } : {};
  const chrome = {
    storage: {
      local: {
        get: async (key) => ({ [key]: stored[key] }),
        set: async (values) => void Object.assign(stored, values),
        remove: async (key) => void delete stored[key],
      },
    },
  };
  const calls = [];
  const fetch = async (url, options = {}) => {
    const u = new URL(url);
    const engine = engines[u.port];
    if (!engine) throw new TypeError('connection refused');
    const reply = (status, data) => ({ ok: status < 400, status, json: async () => data });
    if (u.pathname === '/api/v1/health') {
      const known = engine.token && u.searchParams.get('client') === engine.clientId;
      const proof = known ? proofFor(engine.token, engine.provesFor ?? u.port, u.searchParams.get('challenge')) : null;
      return reply(200, { service: 'service' in engine ? engine.service : 'kelex', ...(engine.auth === false ? {} : { auth: 'token', proof }) });
    }
    if (u.pathname === '/api/v1/pair') return reply(201, { id: 'p1', code: 'ABC-DEF', expiresAt: Date.now() + 1e5 });
    if (u.pathname === '/api/v1/pair/p1') return reply(200, { status: 'approved', token: 'fresh-token', clientId: 'c9' });
    calls.push({ url, auth: options.headers?.Authorization, body: options.body && JSON.parse(options.body) });
    return engine.status === 401 ? reply(401, { error: 'Connect to FLUX first.' }) : reply(200, { id: 'fixture' });
  };
  const context = vm.createContext({ fetch, AbortSignal, crypto: globalThis.crypto, TextEncoder, URL, chrome });
  vm.runInContext(engine, context);
  return { calls, stored, run: (name) => vm.runInContext(name, context) };
}

const token = 'b'.repeat(64);
const paired = { token, clientId: 'c1' };
const body = { url: 'https://example.org/asset', expectMedia: true, userAgent: 'fixture', referer: 'https://example.org/' };

test('links and cookies go only to an engine that proves it holds the pairing token', async () => {
  for (const squatter of [
    { token: 'c'.repeat(64), clientId: 'c1' }, // answers like FLUX, but with another token
    { token, clientId: 'c1', provesFor: 3002 }, // relays the real engine's proof from 3002
  ]) {
    const { calls, run } = extension({ engines: { 3001: squatter, 3002: { token, clientId: 'c1' } }, pairing: paired });
    assert.equal((await run('engineRequest')('downloads', body)).id, 'fixture');
    assert.deepEqual(calls, [{ url: 'http://127.0.0.1:3002/api/v1/downloads', auth: 'Bearer ' + token, body }]);
  }
});

test('the extension trusts engines that answer flux or kelex and no other service', async () => {
  for (const name of ['flux', 'kelex']) {
    const { calls, run } = extension({
      engines: { 3001: { service: 'something-else', token, clientId: 'c1' }, 3002: { service: name, token, clientId: 'c1' } },
      pairing: paired,
    });
    await run('engineRequest')('downloads', { url: body.url });
    assert.deepEqual(calls.map((c) => c.url), ['http://127.0.0.1:3002/api/v1/downloads']);
  }
  const { calls, run } = extension({
    engines: { 3001: { service: 'something-else' }, 3002: { service: undefined } },
    pairing: paired,
  });
  await assert.rejects(run('engineRequest')('downloads', body), /Open the FLUX desktop app/);
  assert.deepEqual(calls, []);
});

test('an unpaired extension sends nothing and asks to connect', async () => {
  const { calls, run } = extension({ engines: { 3001: { token, clientId: 'c1' } } });
  await assert.rejects(run('engineRequest')('downloads', body), (err) => err.name === 'PairingRequired' && err.base === 'http://127.0.0.1:3001');
  assert.deepEqual(calls, []);
  const outdated = extension({ engines: { 3001: { auth: false } }, pairing: paired });
  await assert.rejects(outdated.run('engineRequest')('downloads', body), /Update the FLUX desktop app/);
  assert.deepEqual(outdated.calls, []);
});

test('pairing saves the approved token, and a revoked token is forgotten', async () => {
  const fresh = extension({ engines: { 3001: {} } });
  const request = await fresh.run('requestPairing')();
  assert.equal(request.code, 'ABC-DEF');
  assert.equal(await fresh.run('pairingProgress')(request.base, request.id), 'approved');
  assert.deepEqual({ ...fresh.stored.fluxPairing }, { token: 'fresh-token', clientId: 'c9' });

  const revoked = extension({ engines: { 3001: { token, clientId: 'c1', status: 401 } }, pairing: paired });
  await assert.rejects(revoked.run('engineRequest')('downloads', body), (err) => err.name === 'PairingRequired');
  assert.equal(revoked.stored.fluxPairing, undefined);
});

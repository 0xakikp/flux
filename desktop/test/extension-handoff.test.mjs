import '../../backend/test/isolation-guard.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import { createHash, createHmac } from 'node:crypto';

const extensionScript = (name) => readFile(new URL('../../extension/' + name, import.meta.url), 'utf8');
const [links, engine, background] = await Promise.all([
  extensionScript('links.js'),
  extensionScript('engine.js'),
  extensionScript('background.js'),
]);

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
function extension({ engines, pairing, chrome: more = {}, globals = {} }) {
  const stored = pairing ? { fluxPairing: pairing } : {};
  const chrome = {
    ...more,
    storage: {
      ...more.storage,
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
  const context = vm.createContext({ fetch, AbortSignal, crypto: globalThis.crypto, TextEncoder, URL, chrome, ...globals });
  vm.runInContext(engine, context);
  return { calls, stored, context, run: (name) => vm.runInContext(name, context) };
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

test('pasted or selected text yields each web, media and magnet link once', () => {
  const { linksIn } = vm.runInNewContext(links + '\n;({linksIn})', { URL });
  const magnet = 'magnet:?xt=urn:btih:' + 'a'.repeat(40) + '&dn=fixture';
  assert.deepEqual(
    [...linksIn('Get https://example.org/a.zip, then <https://example.org/b.pdf>.\n' + magnet + '\nhttps://example.org/a.zip')],
    ['https://example.org/a.zip', 'https://example.org/b.pdf', magnet],
  );
  // A bracket that the link itself opened stays; one around the link does not.
  assert.deepEqual([...linksIn('(see https://en.wikipedia.org/wiki/Flux_(physics))')], ['https://en.wikipedia.org/wiki/Flux_(physics)']);
  assert.deepEqual([...linksIn('javascript:alert(1) file:///etc/hosts ftp://example.org/x plain words')], []);
});

// Loads background.js, after engine.js and links.js as its importScripts line does, against a
// minimal chrome API and the fake engines above. Records notifications and the listeners.
function serviceWorker({ engines, pairing }) {
  const listeners = {};
  const notifications = [];
  const event = (name) => ({ addListener: (fn) => void (listeners[name] = fn) });
  const sw = extension({
    engines,
    pairing,
    globals: { navigator: { userAgent: 'fixture' } },
    chrome: {
      runtime: { onInstalled: event('installed'), onMessage: event('message'), id: 'self', getURL: (p) => 'chrome-extension://self/' + p },
      contextMenus: { onClicked: event('menu'), removeAll: async () => {}, create: () => {} },
      windows: { onRemoved: event('windowRemoved'), create: async () => ({ id: 1 }) },
      tabs: { onRemoved: event('tabRemoved'), get: (id, cb) => cb?.({ id }) },
      webRequest: { onHeadersReceived: event('headers') },
      webNavigation: { onCommitted: event('committed'), onHistoryStateUpdated: event('history') },
      notifications: { create: (options) => void notifications.push(options) },
      action: { setBadgeText: () => {}, setBadgeBackgroundColor: () => {} },
      permissions: { contains: async () => false },
      storage: { session: { get: (key, cb) => (cb ? cb({}) : Promise.resolve({})), set: async () => {}, remove: async () => {} } },
    },
  });
  vm.runInContext(links, sw.context);
  assert.match(background, /^importScripts\('engine\.js', 'links\.js'\);/);
  vm.runInContext(background.replace(/^importScripts\([^)]*\);/, ''), sw.context);
  return { ...sw, notifications, listeners };
}

test('a pasted list queues each link once, with one engine lookup', async () => {
  const sw = serviceWorker({ engines: { 3001: { token, clientId: 'c1' } }, pairing: paired });
  const outcome = await sw.run('sendLinks')(['https://example.org/a.zip', 'https://example.org/b.pdf'], null);
  assert.deepEqual({ ...outcome, failed: [...outcome.failed] }, { added: 2, duplicate: 0, failed: [] });
  assert.deepEqual(sw.calls.map((c) => c.body.url), ['https://example.org/a.zip', 'https://example.org/b.pdf']);
  assert.equal(sw.run('linksSummary')(outcome), '2 downloads added');
  // Not paired: one clear error, nothing sent.
  const unpaired = serviceWorker({ engines: { 3001: { token, clientId: 'c1' } } });
  await assert.rejects(unpaired.run('sendLinks')(['https://example.org/a.zip'], null), (err) => err.name === 'PairingRequired');
  assert.deepEqual(unpaired.calls, []);
});

test('a selection with several links queues each one instead of one broken link', async () => {
  const sw = serviceWorker({ engines: { 3001: { token, clientId: 'c1' } }, pairing: paired });
  const tab = { id: 7, url: 'https://example.org/list' };
  await sw.listeners.menu({ menuItemId: 'flux-link', selectionText: 'https://example.org/a.zip and https://example.org/b.pdf.', pageUrl: tab.url }, tab);
  assert.deepEqual(sw.calls.map((c) => c.body.url), ['https://example.org/a.zip', 'https://example.org/b.pdf']);
  assert.deepEqual(sw.notifications.map((n) => [n.title, n.message]), [['Downloads queued', '2 downloads added']]);
  // One link inside other words is queued as that link.
  const single = serviceWorker({ engines: { 3001: { token, clientId: 'c1' } }, pairing: paired });
  await single.listeners.menu({ menuItemId: 'flux-link', selectionText: 'Get it at https://example.org/c.zip today', pageUrl: tab.url }, tab);
  assert.deepEqual(single.calls.map((c) => c.body.url), ['https://example.org/c.zip']);
});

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
// client token; `provesFor` makes it answer as if reached on another port (a relay). An engine
// without a token answers like FLUX but cannot prove anything, and approves any pairing request
// at once: an impostor. `pairing: { request, progress }` makes a pairing step fail: 'down'
// (the connection is refused), 'hang' (no answer until the request is aborted) or 'garbage'
// (an answer that is not JSON). `refuse` declines every link with that sentence.
function extension({ engines, pairing, chrome: more = {}, globals = {}, settings = {} }) {
  const stored = { ...settings, ...(pairing ? { fluxPairing: pairing } : {}) };
  const chrome = {
    ...more,
    storage: {
      ...more.storage,
      local: {
        get: async (keys) => {
          const wanted = keys == null ? Object.keys(stored) : [].concat(keys);
          return Object.fromEntries(wanted.filter((key) => key in stored).map((key) => [key, stored[key]]));
        },
        set: async (values) => void Object.assign(stored, values),
        remove: async (key) => void delete stored[key],
        ...more.storage?.local,
      },
    },
  };
  const calls = [];
  // Every request any engine received, as 'METHOD /path'.
  const seen = [];
  const fetch = async (url, options = {}) => {
    const u = new URL(url);
    const engine = engines[u.port];
    if (!engine) throw new TypeError('Failed to fetch');
    seen.push((options.method || 'GET') + ' ' + u.pathname);
    const reply = (status, data) => ({ ok: status < 400, status, json: async () => data });
    const failing = (how) => {
      if (how === 'down') throw new TypeError('Failed to fetch');
      if (how === 'hang')
        return new Promise((_, reject) => options.signal?.addEventListener('abort', () => reject(options.signal.reason)));
      return { ok: true, status: 200, json: async () => JSON.parse('<html>') };
    };
    if (u.pathname === '/api/v1/health') {
      const known = engine.token && u.searchParams.get('client') === engine.clientId;
      const proof = known ? proofFor(engine.token, engine.provesFor ?? u.port, u.searchParams.get('challenge')) : null;
      return reply(200, { service: 'service' in engine ? engine.service : 'kelex', ...(engine.auth === false ? {} : { auth: 'token', proof }) });
    }
    if (u.pathname === '/api/v1/pair')
      return engine.pairing?.request ? failing(engine.pairing.request) : reply(201, { id: 'p1', code: 'ABC-DEF', expiresAt: Date.now() + 1e5 });
    if (u.pathname === '/api/v1/pair/p1')
      return engine.pairing?.progress ? failing(engine.pairing.progress) : reply(200, { status: 'approved', token: 'fresh-token', clientId: 'c9' });
    calls.push({ url, auth: options.headers?.Authorization, body: options.body && JSON.parse(options.body) });
    if (engine.status === 401) return reply(401, { error: 'Connect to FLUX first.' });
    if (engine.refuse) return reply(400, { error: engine.refuse });
    return reply(u.pathname === '/api/v1/downloads/stats' ? 200 : 201, u.pathname === '/api/v1/downloads/stats' ? { active: 0, failed: 0, totalSpeed: 0 } : { id: 'fixture' });
  };
  const context = vm.createContext({ fetch, AbortSignal, crypto: globalThis.crypto, TextEncoder, URL, chrome, ...globals });
  vm.runInContext(engine, context);
  return { calls, seen, stored, context, run: (name) => vm.runInContext(name, context) };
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

test('extension API requests stay on their selected loopback origin without redirects or browser credentials', async () => {
  const ext = extension({ engines: { 3001: {} } });
  const requests = [];
  const mockFetch = ext.context.fetch;
  ext.context.fetch = async (url, options) => {
    requests.push({ url: new URL(url), options });
    const res = await mockFetch(url, options);
    if (!url.endsWith('/pair')) return res;
    return { ...res, json: async () => ({ ...(await res.json()), base: 'http://127.0.0.1:3002' }) };
  };
  const request = await ext.run('requestPairing')();
  assert.equal(request.base, 'http://127.0.0.1:3001');
  const pairingProgress = ext.run('pairingProgress');
  await assert.rejects(pairingProgress('https://example.org', request.id), /could not read/);
  assert.equal(await pairingProgress(request.base, request.id), 'approved');

  const connected = extension({ engines: { 3002: { token, clientId: 'c1' } }, pairing: paired });
  const authenticatedFetch = connected.context.fetch;
  connected.context.fetch = (url, options) => {
    requests.push({ url: new URL(url), options });
    return authenticatedFetch(url, options);
  };
  await connected.run('engineRequest')('downloads', body);

  assert.ok(requests.some(({ options }) => options.headers?.Authorization === 'Bearer ' + token));
  for (const { url, options } of requests) {
    assert.equal(url.hostname, '127.0.0.1');
    assert.ok(['3001', '3002'].includes(url.port));
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
  }
});

test('an approved pairing without a usable token and client ID does not replace the saved pairing', async () => {
  const ext = extension({ engines: { 3001: {} }, pairing: paired });
  const mockFetch = ext.context.fetch;
  ext.context.fetch = (url, options) => url.endsWith('/pair/p1')
    ? Promise.resolve({ ok: true, status: 200, json: async () => ({ status: 'approved', clientId: 'c9' }) })
    : mockFetch(url, options);
  const request = await ext.run('requestPairing')({ replace: true });
  await assert.rejects(ext.run('pairingProgress')(request.base, request.id), /could not read/);
  assert.deepEqual({ ...ext.stored.fluxPairing }, paired);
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
// minimal chrome API and the fake engines above. Records notifications, the listeners, messages
// sent to tabs and storage access-level calls. `cookies` are what chrome.cookies holds for the
// link (the optional permission is then granted); `settings` start in chrome.storage.local.
function serviceWorker({ engines, pairing, cookies, settings, accessLevel = true }) {
  const listeners = {};
  const notifications = [];
  const toTabs = [];
  const accessLevels = [];
  const event = (name) => ({ addListener: (fn) => void (listeners[name] = fn) });
  const sw = extension({
    engines,
    pairing,
    settings,
    globals: { navigator: { userAgent: 'fixture' } },
    chrome: {
      runtime: { onInstalled: event('installed'), onStartup: event('startup'), onMessage: event('message'), id: 'self', getURL: (p) => 'chrome-extension://self/' + p },
      contextMenus: { onClicked: event('menu'), removeAll: async () => {}, create: () => {} },
      windows: { onRemoved: event('windowRemoved'), create: async () => ({ id: 1 }) },
      tabs: {
        onRemoved: event('tabRemoved'),
        get: (id, cb) => cb?.({ id }),
        query: async () => [{ id: 7, url: 'https://example.org/page' }, { id: 8, url: 'https://example.net/' }],
        sendMessage: async (tabId, message) => void toTabs.push({ tabId, message }),
      },
      webRequest: { onHeadersReceived: event('headers') },
      webNavigation: { onCommitted: event('committed'), onHistoryStateUpdated: event('history') },
      notifications: { create: (options) => void notifications.push(options) },
      action: { setBadgeText: () => {}, setBadgeBackgroundColor: () => {} },
      permissions: { contains: async () => !!cookies },
      cookies: {
        getAllCookieStores: async () => [{ id: '0', tabIds: [7] }],
        getAll: async () => (cookies || []).map((cookie) => ({ ...cookie })),
      },
      storage: {
        session: { get: (key, cb) => (cb ? cb({}) : Promise.resolve({})), set: async () => {}, remove: async () => {} },
        onChanged: event('storageChanged'),
        local: accessLevel ? { setAccessLevel: async (options) => void accessLevels.push({ ...options }) } : {},
      },
    },
  });
  vm.runInContext(links, sw.context);
  assert.match(background, /^importScripts\('engine\.js', 'links\.js'\);/);
  vm.runInContext(background.replace(/^importScripts\([^)]*\);/, ''), sw.context);
  // A message from a content script (or the popup) and the service worker's answer.
  const message = (request, sender) =>
    new Promise((resolve) => {
      if (listeners.message(request, { id: 'self', ...sender }, resolve) !== true) resolve(undefined);
    });
  return { ...sw, notifications, listeners, toTabs, accessLevels, message };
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

// ── How the popup and the review window show the engine's readings (present.js) ──
const present = await extensionScript('present.js');
const shown = () =>
  vm.runInNewContext(
    present +
      '\n;({ bytes, rate, timeLeft, groupOf, groupJobs, diagnosis, transferLine, transferAction, pushReading, sparkline, SAMPLES, retryDelay, mediaLine, duration, countdown })',
    { URL },
  );

test('rates, sizes and times are the engine readings, formatted and never invented', () => {
  const { bytes, rate, timeLeft, duration, countdown } = shown();
  assert.equal(bytes(0), '0 B');
  assert.equal(bytes(NaN), '0 B');
  assert.equal(bytes(2.4e6), '2.3 MB');
  // The engine reports MB/s.
  assert.equal(rate(2.25), '2.3 MB/s');
  assert.equal(rate(0), '0 B/s');
  assert.equal(rate(undefined), '0 B/s');
  // aria2 and yt-dlp estimates; anything else is unknown, not a guess.
  assert.equal(timeLeft('7m46s'), '7m 46s');
  assert.equal(timeLeft('1h2m'), '1h 2m');
  assert.equal(timeLeft('466s'), '7m 46s');
  assert.equal(timeLeft('5s'), '5s');
  for (const unknown of ['', undefined, '0s', 'soon', '-1s']) assert.equal(timeLeft(unknown), '');
  assert.equal(duration(187), '3:07');
  assert.equal(duration(3723), '1:02:03');
  assert.equal(duration(undefined), '');
  assert.equal(countdown(120000, 0), '2:00');
  assert.equal(countdown(61500, 0), '1:02');
  assert.equal(countdown(0, 5000), '0:00');
});

test('transfers fall into the lifecycle groups of FLUX, newest first, with the rest counted', () => {
  const { groupOf, groupJobs } = shown();
  const job = (id, status) => ({ id, status, filename: id });
  assert.deepEqual(
    ['downloading', 'converting', 'seeding', 'error', 'completed', 'queued', 'paused'].map((s) => groupOf({ status: s })),
    ['motion', 'motion', 'motion', 'attention', 'finished', 'next', 'next'],
  );
  const groups = groupJobs(
    [job('a', 'completed'), job('b', 'downloading'), job('c', 'error'), job('d', 'completed'), job('e', 'queued'), job('f', 'completed')],
    { motion: 6, attention: 3, next: 3, finished: 2 },
  );
  assert.deepEqual(
    [...groups].map((g) => [g.group, g.name, g.jobs.map((j) => j.id).join(''), g.total, g.more]),
    [
      ['motion', 'In motion', 'b', 1, 0],
      ['attention', 'Needs attention', 'c', 1, 0],
      ['next', 'Up next', 'e', 1, 0],
      ['finished', 'Finished', 'ad', 3, 1],
    ],
  );
  assert.deepEqual([...groupJobs([])], []);
});

test('each transfer reads as its state, with the engine message turned into a diagnosis', () => {
  const { transferLine, transferAction, diagnosis } = shown();
  const plain = (line) => ({ ...line });
  assert.deepEqual(plain(transferLine({ status: 'downloading', progress: 34.9, downloaded: 85.8 * 1048576, size: 250 * 1048576 })), {
    text: '34% · 85.8 MB of 250 MB',
  });
  // Size unknown (a yt-dlp transfer before it reports one): only what is known.
  assert.deepEqual(plain(transferLine({ status: 'downloading', progress: 0, downloaded: 0, size: 0 })), { text: '0%' });
  assert.deepEqual(plain(transferLine({ status: 'paused', progress: 12, downloaded: 1048576, size: 8388608 })), {
    state: 'wait',
    label: 'Paused',
    text: '12% · 1 MB of 8 MB',
  });
  assert.deepEqual(plain(transferLine({ status: 'queued', size: 0 })), { state: 'wait', label: 'Queued', text: '' });
  assert.deepEqual(plain(transferLine({ status: 'completed', size: 2.4e6 })), { state: 'done', label: 'Saved', text: '2.3 MB' });
  assert.deepEqual(plain(transferLine({ status: 'error', error: 'curl: (22) The requested URL returned error: 404' })), {
    state: 'fail',
    label: 'The source could not be found',
    text: '',
  });
  assert.equal(diagnosis('curl: (22) The requested URL returned error: 403'), 'The source denied access');
  assert.equal(diagnosis('write error: No space left on device'), 'The disk is full');
  assert.equal(diagnosis('curl: (7) Failed to connect to 127.0.0.1 port 9: Connection refused'), 'The server refused the connection');
  assert.equal(diagnosis('Something new'), 'Something new');
  assert.equal(diagnosis(''), 'FLUX could not finish this transfer');
  assert.deepEqual(
    ['queued', 'downloading', 'seeding', 'paused', 'error', 'completed', 'converting'].map((status) => transferAction({ status, type: 'http' })),
    ['Pause', 'Pause', 'Pause', 'Resume', 'Retry', null, null],
  );
  // Media Studio conversions are steered in FLUX only.
  assert.equal(transferAction({ status: 'paused', type: 'convert' }), null);
});

test('the header line keeps one reading per poll, starts again after a gap, and draws newest at the right', () => {
  const { pushReading, sparkline, SAMPLES } = shown();
  let history = [];
  let at = 0;
  for (let i = 0; i < SAMPLES + 5; i++) {
    history = pushReading(history, i, i * 1000, at);
    at = i * 1000;
  }
  assert.equal(history.length, SAMPLES);
  assert.equal(history.at(-1), SAMPLES + 4);
  // A gap (the popup idle or FLUX away) never joins old readings to new ones.
  assert.deepEqual([...pushReading(history, 7, at + 10000, at)], [7]);
  // Readings the engine did not give are not drawn.
  assert.equal(pushReading(history, NaN, at + 1000, at), history);
  assert.equal(pushReading(history, -1, at + 1000, at), history);
  assert.equal(sparkline([], 64, 20), null);
  const line = sparkline([0, 1, 2], 64, 20);
  assert.equal(line.x, 64);
  assert.ok(line.y >= 0 && line.y <= 20);
  assert.match(line.line, /^M[\d.]+ [\d.]+ L[\d.]+ [\d.]+ L64\.0 [\d.]+$/);
  // A trickle does not fill the chart: the scale has a floor.
  assert.ok(sparkline([0.001], 64, 20).y > 18);
});

test('looking for FLUX again backs off to ten seconds', () => {
  const { retryDelay } = shown();
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(retryDelay), [1000, 2000, 4000, 8000, 10000, 10000]);
});

test('detected media shows its kind, size and a short format name', () => {
  const { mediaLine } = shown();
  assert.equal(mediaLine({ kind: 'VIDEO', size: 626126, type: 'video/mp4' }), 'Video · 611.5 KB · MP4');
  assert.equal(mediaLine({ kind: 'STREAM', size: 142, type: 'application/vnd.apple.mpegurl' }), 'Stream · 142 B · HLS');
  assert.equal(mediaLine({ kind: 'AUDIO', size: null, type: 'audio/mpeg' }), 'Audio · MP3');
  assert.equal(mediaLine({ kind: 'FILE', size: 0, type: 'application/octet-stream' }), 'File');
});

test('the appearance choice is System unless Dark or Light was chosen', async () => {
  const themeScript = await extensionScript('theme.js');
  const store = new Map();
  const dataset = {};
  const context = vm.createContext({
    document: { documentElement: { dataset } },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
    addEventListener: () => {},
  });
  vm.runInContext(themeScript, context);
  const run = (code) => vm.runInContext(code, context);
  assert.equal(run('storedTheme()'), 'system');
  assert.equal(dataset.theme, undefined);
  run("saveTheme('light')");
  assert.equal(dataset.theme, 'light');
  assert.equal(run('storedTheme()'), 'light');
  run("saveTheme('system')");
  assert.equal(dataset.theme, undefined);
  assert.equal(store.size, 0);
  store.set('flux.capture.theme', 'sepia');
  assert.equal(run('storedTheme()'), 'system');
});

test('the extension loads nothing remote and asks for no new permissions', async () => {
  const manifest = JSON.parse(await extensionScript('manifest.json'));
  assert.deepEqual(manifest.permissions, ['activeTab', 'contextMenus', 'storage', 'notifications', 'tabs', 'webRequest', 'webNavigation']);
  assert.deepEqual(manifest.optional_permissions, ['cookies']);
  assert.deepEqual(manifest.host_permissions, ['http://*/*', 'https://*/*']);
  assert.equal(manifest.web_accessible_resources, undefined, 'no extension file is exposed to web pages');
  for (const page of ['popup.html', 'review.html']) {
    const html = await extensionScript(page);
    const refs = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)].map((m) => m[1]);
    assert.ok(refs.length > 0);
    for (const ref of refs) {
      assert.doesNotMatch(ref, /^(?:https?:)?\/\//, page + ' loads ' + ref);
      await readFile(new URL('../../extension/' + ref, import.meta.url)); // exists in the package
    }
    assert.doesNotMatch(html, /<script>|\son[a-z]+="/i, page + ' has no inline script');
  }
  const css = await extensionScript('popup.css');
  const urls = [...css.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1].replace(/['"]/g, ''));
  assert.ok(urls.some((u) => u.endsWith('.woff2')));
  for (const url of urls) {
    assert.doesNotMatch(url, /^(?:https?:)?\/\//);
    await readFile(new URL('../../extension/' + url, import.meta.url));
  }
  await readFile(new URL('../../extension/fonts/OFL.txt', import.meta.url));
});

// ── An engine that cannot prove a saved pairing (an impostor, or FLUX after a disconnect) ──

test('an engine that cannot prove the saved pairing gets nothing, and only an explicit Pair again replaces it', async () => {
  // Paired, then FLUX closes and something on its port answers like FLUX, with no proof, and
  // approves any pairing request at once.
  const ext = extension({ engines: { 3001: {} }, pairing: paired });
  await assert.rejects(
    ext.run('engineRequest')('downloads', body),
    (err) => err.name === 'EngineUnproven' && err.base === 'http://127.0.0.1:3001' && /did not prove/.test(err.message),
  );
  // Connect to FLUX does not pair with it either: the saved pairing is not given up silently.
  await assert.rejects(ext.run('requestPairing')(), (err) => err.name === 'EngineUnproven');
  assert.deepEqual(ext.calls, []);
  assert.deepEqual(ext.seen.filter((r) => !r.endsWith('/health')), []);
  assert.deepEqual({ ...ext.stored.fluxPairing }, paired);
  // Pair again, chosen by the user: the old pairing stays until the new request is approved.
  const request = await ext.run('requestPairing')({ replace: true });
  assert.equal(request.code, 'ABC-DEF');
  assert.deepEqual({ ...ext.stored.fluxPairing }, paired);
  assert.equal(await ext.run('pairingProgress')(request.base, request.id), 'approved');
  assert.deepEqual({ ...ext.stored.fluxPairing }, { token: 'fresh-token', clientId: 'c9' });
  // With no saved pairing there is nothing to protect: Connect pairs as before.
  const fresh = extension({ engines: { 3001: {} } });
  await assert.rejects(fresh.run('engineRequest')('downloads', body), (err) => err.name === 'PairingRequired');
});

test('pairing says in plain words when FLUX stops answering, and gives up in bounded time', { timeout: 10000 }, async () => {
  // AbortSignal.timeout, but in 40 ms and on a timer that keeps Node's event loop alive.
  const quick = {
    AbortSignal: {
      timeout: () => {
        const controller = new AbortController();
        setTimeout(() => controller.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError')), 40);
        return controller.signal;
      },
    },
  };
  const raw = /fetch|JSON|token|abort|signal|undefined/i;
  for (const [how, words] of [
    ['down', /^FLUX stopped answering\./],
    ['hang', /^FLUX did not answer in time\./],
    ['garbage', /^FLUX gave an answer FLUX Capture could not read\./],
  ]) {
    const asking = extension({ engines: { 3001: { pairing: { request: how } } }, globals: quick });
    await assert.rejects(asking.run('requestPairing')(), (err) => words.test(err.message) && !raw.test(err.message), how + ' asking');
    const waiting = extension({ engines: { 3001: { pairing: { progress: how } } }, globals: quick });
    const request = await waiting.run('requestPairing')();
    await assert.rejects(waiting.run('pairingProgress')(request.base, request.id), (err) => words.test(err.message) && !raw.test(err.message), how + ' waiting');
    assert.equal(waiting.stored.fluxPairing, undefined);
  }
  // A link request that fails on the way says the same, not the browser's words.
  const gone = extension({ engines: { 3001: { token, clientId: 'c1' } }, pairing: paired, globals: quick });
  gone.context.fetch = ((inner) => async (url, options) => (new URL(url).pathname.endsWith('/health') ? inner(url, options) : Promise.reject(new TypeError('Failed to fetch'))))(gone.context.fetch);
  await assert.rejects(gone.run('engineRequest')('downloads', body), (err) => err.message.startsWith('FLUX stopped answering.'));
});

// ── What leaves the browser with a link ──

const cookie = (name, value, more = {}) => ({ name, value, path: '/', secure: true, sameSite: 'lax', hostOnly: true, domain: 'example.org', ...more });
// Array.from: an array of this realm, which assert.deepEqual compares with a literal.
const names = (sent) => Array.from(sent.browserCookies || [], (c) => c.name);

test('cookies and a referer the engine would refuse are left out, and the link still goes', async () => {
  const sw = serviceWorker({
    engines: { 3001: { token, clientId: 'c1' } },
    pairing: paired,
    settings: { forwardCookies: true },
    cookies: [
      cookie('', 'justavalue'), // Set-Cookie: justavalue (no "=") is stored with an empty name
      cookie('a b', 'spaced'),
      cookie('sid', 'kept'),
      cookie('big', 'x'.repeat(8193)),
      cookie('tab', 'a\tb'),
      cookie('deep', 'v', { path: '/' + 'p'.repeat(2048) }),
      cookie('n'.repeat(1025), 'v'),
    ],
  });
  const longPage = 'https://example.org/list?q=' + 'x'.repeat(5000);
  const sent = await sw.run('downloadBody')('https://example.org/a.zip', { id: 7, url: longPage });
  assert.deepEqual(names(sent), ['sid']);
  assert.equal(sent.url, 'https://example.org/a.zip');
  assert.equal(sent.referer, 'https://example.org/', 'a page address too long for a referer is cut to its origin');
  const short = await sw.run('downloadBody')('https://example.org/a.zip', { id: 7, url: 'https://example.org/list?q=1' });
  assert.equal(short.referer, 'https://example.org/list?q=1');
  // The engine takes at most 200 cookies: the rest are left out, not the link.
  const many = serviceWorker({
    engines: { 3001: { token, clientId: 'c1' } },
    pairing: paired,
    settings: { forwardCookies: true },
    cookies: Array.from({ length: 250 }, (_, i) => cookie('c' + i, 'v')),
  });
  assert.equal(names(await many.run('downloadBody')('https://example.org/a.zip', { id: 7, url: 'https://example.org/' })).length, 200);
  // A browser whose user agent the engine would refuse still sends the link, without it.
  sw.context.navigator.userAgent = 'Fixture/1.0 (ünicode)';
  assert.equal((await sw.run('downloadBody')('https://example.org/a.zip', null)).userAgent, undefined);
});

test('SameSite=Strict cookies go only with a link from the same site, as the browser sends them', async () => {
  const sw = serviceWorker({
    engines: { 3001: { token, clientId: 'c1' } },
    pairing: paired,
    settings: { forwardCookies: true },
    cookies: [
      cookie('st', 'strict1', { sameSite: 'strict', domain: 'files.example.org' }),
      cookie('dom', 'strict2', { sameSite: 'strict', hostOnly: false, domain: '.example.org' }),
      cookie('lx', 'lax1', { domain: 'files.example.org' }),
      cookie('any', 'none1', { sameSite: 'no_restriction', domain: 'files.example.org' }),
      cookie('def', 'unspecified1', { sameSite: 'unspecified', domain: 'files.example.org' }),
    ],
  });
  const from = async (page) => names(await sw.run('downloadBody')('https://files.example.org/a.zip', page && { id: 7, url: page }));
  // Another site: no Strict cookie, as the browser would send none.
  assert.deepEqual(await from('https://evil.example.net/page'), ['lx', 'any', 'def']);
  assert.deepEqual(await from('https://files.example.org.evil.example/page'), ['lx', 'any', 'def']);
  // Another scheme is another site.
  assert.deepEqual(await from('http://files.example.org/page'), ['lx', 'any', 'def']);
  // The link's own host.
  assert.deepEqual(await from('https://files.example.org/page'), ['st', 'dom', 'lx', 'any', 'def']);
  // A page inside the cookie's own domain is the same site (a browser never lets that domain be a
  // public suffix). A host-only cookie cannot show that without the public suffix list, so it stays.
  assert.deepEqual(await from('https://www.example.org/page'), ['dom', 'lx', 'any', 'def']);
  // A link pasted in the popup has no page behind it, like an address typed into the browser.
  assert.deepEqual(await from(null), ['st', 'dom', 'lx', 'any', 'def']);
});

test('what the extension sends for such a page is accepted by the engine as one link', { timeout: 60000 }, async (t) => {
  const { startEngine, closedPort } = await import('../../backend/test/net-fixtures.mjs');
  const { scratchDir } = await import('../../backend/test/scratch.mjs');
  const { rawFetch } = await import('../../backend/test/auth-env.mjs');
  const { mkdir, writeFile, chmod } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const dir = await scratchDir('flux-capture-body-');
  // Tools that fail at once, so the engine never fetches anything.
  const bin = join(dir, 'bin');
  await mkdir(bin);
  for (const name of ['aria2c', 'curl', 'yt-dlp', 'ffmpeg', 'ffprobe']) {
    await writeFile(join(bin, name), `#!${process.execPath}\nif (process.argv.includes('--version') || process.argv.includes('-V')) console.log('${name} 0.0.0-test');\nprocess.exit(process.argv.includes('--version') || process.argv.includes('-V') ? 0 : 1);\n`);
    await chmod(join(bin, name), 0o755);
  }
  const { root, call } = await startEngine(t, { HOME: join(dir, 'home'), DOWNLOAD_DIR: join(dir, 'downloads'), FLUX_TOOL_DIR: bin });
  const origin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
  const json = { 'Content-Type': 'application/json' };
  const asked = await (await rawFetch(root + '/api/v1/pair', { method: 'POST', headers: { ...json, Origin: origin }, body: JSON.stringify({ name: 'FLUX Capture (Chrome)' }) })).json();
  assert.equal((await call('/clients/pending/' + asked.id + '/approve', 'POST')).status, 200);
  const { token: capture } = await (await rawFetch(root + '/api/v1/pair/' + asked.id, { headers: { Origin: origin } })).json();

  const site = 'http://127.0.0.1:' + (await closedPort());
  const sw = serviceWorker({
    engines: {},
    settings: { forwardCookies: true },
    cookies: [cookie('', 'justavalue', { secure: false }), cookie('a b', 'spaced', { secure: false }), cookie('sid', 'kept', { secure: false })],
  });
  const sent = await sw.run('downloadBody')(site + '/files/a.zip', { id: 7, url: site + '/list?q=' + 'x'.repeat(5000) });
  const res = await rawFetch(root + '/api/v1/downloads', {
    method: 'POST',
    headers: { ...json, Origin: origin, Authorization: 'Bearer ' + capture },
    body: JSON.stringify(sent),
  });
  const answer = await res.json();
  assert.equal(res.status, 201, JSON.stringify(answer));
  assert.equal(answer.url, site + '/files/a.zip');
  for (const job of (await call('/downloads')).body.downloads) await call('/downloads/' + job.id, 'DELETE');
});

// ── A click captured on a page (player.js, the content script) ──

const player = await extensionScript('player.js');

// Loads player.js against a stand-in page at `origin`. The service worker answers fileClick with
// `response`; captureSettings with capture on. chrome.storage is out of a content script's reach.
async function page({ response, origin = 'https://example.org' } = {}) {
  const listeners = {};
  const sent = [];
  const replayed = [];
  let storageUsed = false;
  let fromExtension;
  class HTMLAnchorElement {
    constructor(attrs = {}) {
      this.attrs = { ...attrs };
      this.hidden = false;
    }
    get href() {
      return new URL(this.attrs.href, origin + '/').href;
    }
    set href(value) {
      this.attrs.href = value;
    }
    get download() {
      return this.attrs.download ?? '';
    }
    get origin() {
      return new URL(this.href).origin;
    }
    hasAttribute(name) {
      return name in this.attrs;
    }
    getAttribute(name) {
      return this.attrs[name] ?? null;
    }
    setAttribute(name, value) {
      this.attrs[name] = String(value);
    }
    click() {
      replayed.push({ ...this.attrs });
    }
    remove() {}
  }
  const document = {
    getElementsByTagName: () => [],
    addEventListener: (type, fn) => void (listeners[type] ||= []).push(fn),
    createElement: () => new HTMLAnchorElement(),
    documentElement: { append() {} },
  };
  // What an older content script read itself; recorded, so a test can show it is never touched.
  const storage = {
    local: { get: async () => ({ captureFileLinks: true, showPlayerButton: true }) },
    onChanged: { addListener() {} },
  };
  const chrome = {
    runtime: {
      id: 'self',
      sendMessage: async (message) => {
        sent.push(message);
        if (message.action === 'captureSettings') return { captureFileLinks: true, showPlayerButton: true };
        return response;
      },
      onMessage: { addListener: (fn) => void (fromExtension = fn) },
    },
    get storage() {
      storageUsed = true;
      return storage;
    },
  };
  const context = vm.createContext({
    document,
    chrome,
    URL,
    HTMLAnchorElement,
    HTMLVideoElement: class {},
    location: { origin },
    window: { addEventListener() {} },
    addEventListener() {},
    requestAnimationFrame: () => 0,
    innerWidth: 1280,
  });
  vm.runInContext(links, context);
  vm.runInContext(player, context);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const click = async (attrs) => {
    let prevented = false;
    const link = new HTMLAnchorElement(attrs);
    const event = {
      isTrusted: true,
      cancelable: true,
      defaultPrevented: false,
      button: 0,
      composedPath: () => [link],
      preventDefault: () => void (prevented = true),
    };
    await Promise.all((listeners.click || []).map((fn) => fn(event)));
    return prevented;
  };
  return { sent, replayed, click, storageUsed: () => storageUsed, fromExtension: (message) => fromExtension?.(message, { id: 'self' }) };
}

test('a click FLUX declines is not replayed in the browser, and the click falls back only when FLUX is away', async () => {
  const refused = 'Tor is on for new downloads. Torrents never use Tor; add this one in FLUX, where a direct connection can be chosen for it.';
  const declined = await page({ response: { success: false, refused: true, error: refused } });
  assert.equal(await declined.click({ href: '/files/sample.torrent' }), true);
  assert.deepEqual(declined.replayed, [], 'the browser does not download what FLUX refused');
  for (const away of [{ success: false, error: 'Open the FLUX desktop app, then try again.' }, undefined]) {
    const fallback = await page({ response: away });
    assert.equal(await fallback.click({ href: '/files/a.zip' }), true);
    assert.deepEqual(fallback.replayed, [{ href: 'https://example.org/files/a.zip' }]);
  }
});

test('the service worker passes FLUX’s refusal of a click back, and shows FLUX’s words', async () => {
  const words = 'Tor is on for new downloads. Add this torrent in FLUX.';
  const sw = serviceWorker({ engines: { 3001: { token, clientId: 'c1', refuse: words } }, pairing: paired, settings: { captureFileLinks: true } });
  const tab = { id: 7, url: 'https://example.org/list' };
  const answer = await sw.message({ action: 'fileClick', url: 'https://example.org/files/sample.torrent' }, { tab, url: tab.url, frameId: 0 });
  assert.deepEqual({ ...answer }, { success: false, error: words, refused: true });
  assert.deepEqual(sw.notifications.map((n) => [n.title, n.message]), [['FLUX did not add this', words]]);
  // FLUX not running is no refusal: the content script falls back to the browser.
  const away = serviceWorker({ engines: {}, pairing: paired, settings: { captureFileLinks: true } });
  const missing = await away.message({ action: 'fileClick', url: 'https://example.org/files/a.zip' }, { tab, url: tab.url, frameId: 0 });
  assert.equal(missing.success, false);
  assert.equal(missing.refused, false);
  assert.deepEqual(away.notifications, []);
});

test('a download name from another origin’s link is ignored, as the browser ignores it', async () => {
  const site = await page({ response: { success: true } });
  await site.click({ href: 'https://cdn.example.net/files/report.csv', download: 'invoice.pdf' });
  await site.click({ href: '/files/report.csv', download: 'invoice.pdf' });
  const clicks = site.sent.filter((m) => m.action === 'fileClick');
  assert.deepEqual(clicks.map((m) => [m.url, m.filename]), [
    ['https://cdn.example.net/files/report.csv', undefined],
    ['https://example.org/files/report.csv', 'invoice.pdf'],
  ]);
  // The service worker holds to the same rule for a name it is given.
  const sw = serviceWorker({ engines: { 3001: { token, clientId: 'c1' } }, pairing: paired, settings: { captureFileLinks: true } });
  const tab = { id: 7, url: 'https://example.org/list' };
  await sw.message({ action: 'fileClick', url: 'https://cdn.example.net/files/report.csv', filename: 'invoice.pdf' }, { tab, url: tab.url, frameId: 0 });
  await sw.message({ action: 'fileClick', url: 'https://example.org/files/report.csv', filename: 'invoice.pdf' }, { tab, url: tab.url, frameId: 0 });
  assert.deepEqual(sw.calls.map((c) => c.body.filename), [undefined, 'invoice.pdf']);
});

// ── The pairing token stays out of web pages' renderers ──

test('content scripts cannot read the pairing, and get their two settings from the service worker', async () => {
  const sw = serviceWorker({ engines: {}, pairing: paired, settings: { captureFileLinks: true, forwardCookies: true } });
  assert.deepEqual(sw.accessLevels, [{ accessLevel: 'TRUSTED_CONTEXTS' }]);
  // Browsers without setAccessLevel on this storage area still load the service worker.
  assert.doesNotThrow(() => serviceWorker({ engines: {}, accessLevel: false }));
  // A content script asks for its settings and gets only those two.
  const tab = { id: 7, url: 'https://example.org/' };
  assert.deepEqual({ ...(await sw.message({ action: 'captureSettings' }, { tab, url: tab.url })) }, { captureFileLinks: true, showPlayerButton: true });
  // A change reaches every open tab.
  sw.stored.showPlayerButton = false;
  await sw.listeners.storageChanged({ showPlayerButton: { newValue: false } }, 'local');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(sw.toTabs.map((m) => [m.tabId, m.message.action, { ...m.message.settings }]), [
    [7, 'captureSettings', { captureFileLinks: true, showPlayerButton: false }],
    [8, 'captureSettings', { captureFileLinks: true, showPlayerButton: false }],
  ]);
  // The content script never touches chrome.storage, captures with the setting on, and follows a change.
  const site = await page({ response: { success: true } });
  assert.equal(await site.click({ href: '/files/a.zip' }), true);
  site.fromExtension({ action: 'captureSettings', settings: { captureFileLinks: false, showPlayerButton: true } });
  assert.equal(await site.click({ href: '/files/b.zip' }), false);
  assert.equal(site.storageUsed(), false);
});

// ── The popup, against a stand-in page: what it shows and what it lets the user do ──

const [popupScript, themeScript, presentScript, popupHtml] = await Promise.all(['popup.js', 'theme.js', 'present.js', 'popup.html'].map(extensionScript));

class Node {
  constructor(id = '') {
    Object.assign(this, { id, hidden: false, disabled: false, textContent: '', className: '', title: '', checked: false });
    this.dataset = {};
    this.style = { width: '', setProperty() {} };
    this.attributes = {};
    this.listeners = {};
    this.kids = [];
    this.parts = new Map();
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }
  getAttribute(name) {
    return this.attributes[name] ?? null;
  }
  removeAttribute(name) {
    delete this.attributes[name];
  }
  toggleAttribute(name, on) {
    if (on) this.attributes[name] = '';
    else delete this.attributes[name];
  }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  click() {
    for (const fn of this.listeners.click || []) fn({ currentTarget: this, preventDefault() {} });
  }
  querySelector(selector) {
    if (!this.parts.has(selector)) this.parts.set(selector, new Node());
    return this.parts.get(selector);
  }
  querySelectorAll() {
    return [];
  }
  append(...nodes) {
    this.kids.push(...nodes);
  }
  replaceChildren(...nodes) {
    this.kids = nodes;
  }
  contains() {
    return false;
  }
  get children() {
    return this.kids;
  }
  get firstChild() {
    return this.kids[0];
  }
  get lastChild() {
    return this.kids.at(-1);
  }
  remove() {}
  focus() {}
}

// popup.js with engine.js, links.js, theme.js and present.js, as popup.html loads them. Timers run
// at most 20 ms apart, so a poll or the pairing loop takes a moment rather than seconds.
const hiddenAtStart = new Set([...popupHtml.matchAll(/<[a-z]+\s[^>]*\bid="([\w-]+)"[^>]*\shidden(?=[\s>])/g)].map((m) => m[1]));
function popupWith({ engines, pairing }) {
  const nodes = new Map();
  const node = (id) => {
    if (!nodes.has(id)) nodes.set(id, Object.assign(new Node(id), { hidden: hiddenAtStart.has(id) }));
    return nodes.get(id);
  };
  const document = {
    body: new Node('body'),
    documentElement: new Node('html'),
    activeElement: null,
    getElementById: node,
    createElement: () => new Node(),
    createElementNS: () => new Node(),
    querySelectorAll: (selector) => (selector === '.view' ? ['page', 'transfers', 'connect', 'settings'].map(node) : []),
  };
  const timers = new Set();
  let stopped = false;
  const ext = extension({
    engines,
    pairing,
    globals: {
      document,
      setTimeout: (fn, ms = 0) => {
        if (stopped) return 0;
        const handle = setTimeout(() => {
          timers.delete(handle);
          if (!stopped) fn();
        }, Math.min(ms, 20));
        timers.add(handle);
        return handle;
      },
      clearTimeout: (handle) => {
        clearTimeout(handle);
        timers.delete(handle);
      },
      setInterval: () => 0,
      addEventListener() {},
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    },
    chrome: {
      runtime: { getManifest: () => ({ version: '3.0.0' }), sendMessage: async () => ({ entries: [] }) },
      tabs: { query: async () => [{ id: 7, url: 'https://example.org/page', title: 'Example' }] },
      permissions: { contains: async () => true },
    },
  });
  for (const script of [themeScript, links, presentScript, popupScript]) vm.runInContext(script, ext.context);
  const until = async (check, what) => {
    for (let i = 0; i < 200; i++) {
      if (check()) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail('the popup never showed ' + what + ': view ' + document.body.dataset.view + ', ' + node('engine-text').textContent);
  };
  const stop = () => {
    stopped = true;
    for (const handle of timers) clearTimeout(handle);
  };
  return { ...ext, node, view: () => document.body.dataset.view, until, stop };
}

test('a paired popup facing an engine that cannot prove itself warns, keeps the pairing, and pairs again only when asked', async (t) => {
  const engines = { 3001: {} };
  const popup = popupWith({ engines, pairing: paired });
  t.after(popup.stop);
  await popup.until(() => popup.run('engineState') !== 'checking', 'an answer from the engine');
  assert.equal(popup.view(), 'page', 'it does not turn into "Connect to FLUX"');
  assert.equal(popup.node('unproven').hidden, false);
  assert.equal(popup.node('engine-text').textContent, 'Not verified');
  assert.match(popup.node('unproven-text').textContent, /127\.0\.0\.1:3001/);
  // Polling goes on, and nothing but health checks reaches the impostor.
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(popup.view(), 'page');
  assert.deepEqual(popup.seen.filter((r) => !r.endsWith('/health')), []);
  assert.deepEqual({ ...popup.stored.fluxPairing }, paired);
  // The real FLUX comes back on its port: connected again with the same pairing.
  engines[3001] = { token, clientId: 'c1' };
  await popup.until(() => popup.node('engine-text').textContent === 'Connected' && popup.node('unproven').hidden, 'Connected');
  // Disconnected in FLUX (it no longer knows the client): the same warning, and Pair again replaces the pairing.
  engines[3001] = {};
  await popup.until(() => !popup.node('unproven').hidden, 'the warning again');
  popup.node('btn-repair').click();
  await popup.until(() => popup.stored.fluxPairing?.clientId === 'c9', 'the new pairing');
  assert.ok(popup.seen.includes('POST /api/v1/pair'));
});

test('every element the popup looks up is in popup.html', () => {
  const ids = new Set([...popupScript.matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]));
  assert.ok(ids.size > 20);
  for (const id of ids) assert.match(popupHtml, new RegExp('id="' + id + '"'), id);
});

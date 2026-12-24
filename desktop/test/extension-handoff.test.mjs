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

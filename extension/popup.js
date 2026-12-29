// The FLUX Capture popup: this tab (its page, the media it loaded, a link field), the transfers in
// FLUX grouped by what they need, pairing, and the extension's settings. Every figure shown is the
// engine's own reading (see present.js); the popup renders with textContent only.
const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
let tab,
  primaryMedia,
  view = 'page',
  toastTimer,
  poll,
  generation = 0,
  lastMedia = '',
  pairing = null,
  // The user chose Pair again: the next pairing may replace a saved one that FLUX did not prove.
  replacing = false,
  // The engine as last seen: 'checking', 'online', 'pairing' (not paired), 'unproven' (paired, and
  // what answers cannot prove it is that FLUX) or 'offline'.
  engineState = 'checking',
  // Failed attempts in a row while FLUX is away, and when the next one runs.
  attempt = 0,
  retryAt = 0,
  retrying = false,
  // The engine's total download rate, one reading per poll while the popup is open.
  readings = [],
  readAt = 0;

function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
const setText = (node, value) => {
  if (node.textContent !== value) node.textContent = value;
};

function message(value, error = false) {
  clearTimeout(toastTimer);
  $('toast').textContent = value;
  $('toast').className = error ? 'error' : '';
  $('toast').hidden = false;
  toastTimer = setTimeout(
    () => {
      $('toast').hidden = true;
    },
    error ? 10000 : 3500,
  );
}

function changeView(next) {
  view = next;
  if (next !== 'connect') replacing = false;
  document.body.dataset.view = next;
  for (const section of document.querySelectorAll('.view')) section.hidden = section.id !== next;
  for (const btn of document.querySelectorAll('[data-view]')) {
    if (btn.dataset.view === next) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  }
  $('views').hidden = next === 'connect';
  showNotice();
  void refresh();
}

// ── The engine's state in the header ──
function setEngine(state, text) {
  engineState = state;
  $('engine').dataset.state = state;
  setText($('engine-text'), text);
  renderSteps();
}
function drawPulse(stats) {
  // A line needs a few readings to say anything; until then the figure stands alone.
  const line = readings.length >= 3 ? sparkline(readings, 64, 20) : null;
  const svg = $('pulse-line');
  svg.toggleAttribute('hidden', !line);
  svg.querySelector('.pulse-area').setAttribute('d', line ? line.area : '');
  svg.querySelector('.pulse-stroke').setAttribute('d', line ? line.line : '');
  const now = svg.querySelector('.pulse-now');
  now.setAttribute('cx', line ? Math.min(62, line.x).toFixed(1) : '62');
  now.setAttribute('cy', line ? line.y.toFixed(1) : '18');
  const figure = rate(stats.totalSpeed);
  setText($('pulse-rate'), figure);
  const label =
    'Total download rate reported by FLUX: ' +
    figure +
    '. The line shows its last ' +
    readings.length +
    (readings.length === 1 ? ' reading' : ' readings') +
    ' while this popup was open.';
  svg.setAttribute('aria-label', label);
  $('pulse').title = label + ' ' + stats.active + ' active' + (stats.failed ? ' · ' + stats.failed + ' need attention' : '');
}
function showOnline(stats) {
  const recovered = engineState === 'offline' || engineState === 'unproven';
  attempt = 0;
  retrying = false;
  const now = Date.now();
  readings = pushReading(readings, stats.totalSpeed, now, readAt);
  readAt = now;
  const live = stats.active > 0;
  $('pulse').hidden = !live;
  $('engine').hidden = live;
  setEngine('online', 'Connected');
  if (live) drawPulse(stats);
  setText($('transfer-count'), stats.active ? String(stats.active) : '');
  $('views').dataset.alert = stats.failed > 0 ? 'true' : 'false';
  $('views').querySelector('[data-view="transfers"]').setAttribute(
    'aria-label',
    'Transfers: ' + stats.active + ' active' + (stats.failed ? ', ' + stats.failed + ' need attention' : ''),
  );
  showNotice();
  if (recovered) message('Connected to FLUX.');
}
function showAway(state, text) {
  readings = [];
  readAt = 0;
  $('pulse').hidden = true;
  $('engine').hidden = false;
  setEngine(state, text);
  setText($('transfer-count'), '');
  $('views').dataset.alert = 'false';
}

// ── FLUX is not running: back off, count down, and offer to try at once ──
let offlineReason = '';
function showOffline(reason) {
  offlineReason = reason;
  showAway('offline', 'Offline');
  const delay = retryDelay(attempt++);
  retryAt = Date.now() + delay;
  retrying = false;
  showNotice();
  return delay;
}
// ── Paired, and what answers on FLUX's port cannot prove it is that FLUX: a program posing as FLUX,
// or FLUX after this browser was disconnected there. The pairing is kept and nothing is sent;
// pairing again is the user's choice, never the popup's. ──
let unprovenAt = '';
function showUnproven(base) {
  unprovenAt = base.replace(/^https?:\/\//, '');
  attempt = 0;
  retrying = false;
  showAway('unproven', 'Not verified');
  setText($('connection-detail'), 'What answers at ' + unprovenAt + ' did not prove it is FLUX. The pairing is kept, and nothing is sent to it.');
  showNotice();
}
function showNotice() {
  const unproven = engineState === 'unproven' && ['page', 'transfers', 'connect'].includes(view) && !(view === 'connect' && replacing);
  $('unproven').hidden = !unproven;
  if (unproven)
    setText(
      $('unproven-text'),
      'Something at ' +
        unprovenAt +
        ' answers as FLUX but cannot prove it is the FLUX this browser is paired with. FLUX Capture sent it nothing and kept the pairing. If you disconnected this browser in FLUX, choose Pair again.',
    );
  const away = engineState === 'offline' && ['page', 'transfers', 'connect'].includes(view);
  $('offline').hidden = !away;
  if (!away) return;
  // locateEngine() says which: no FLUX on either port, or one too old to pair. Anything else is a
  // request that failed on the way (the engine stopped, or answered with an error).
  const outdated = offlineReason.startsWith('Update the FLUX desktop app');
  const missing =
    !offlineReason || /^Open the FLUX desktop app|^FLUX stopped answering|^FLUX did not answer in time|Failed to fetch|NetworkError|aborted|timed out/i.test(offlineReason);
  setText($('offline-title'), outdated ? 'FLUX needs an update' : missing ? 'FLUX is not running' : 'FLUX did not answer');
  setText(
    $('offline-text'),
    missing ? 'Open the FLUX desktop app on this computer. FLUX Capture connects again as soon as it answers.' : offlineReason,
  );
  tickClock();
}
function tickClock() {
  if (!$('offline').hidden) {
    $('btn-retry').disabled = retrying;
    setText(
      $('retry-in'),
      retrying ? 'Looking for FLUX…' : 'Next try in ' + Math.max(1, Math.ceil((retryAt - Date.now()) / 1000)) + ' s',
    );
  }
  if (pairing) setText($('pair-expiry'), countdown(pairing.expiresAt, Date.now()));
}

// ── This tab ──
async function send(url, currentTab, button, media = false, page = false) {
  button.disabled = true;
  try {
    const result = await chrome.runtime.sendMessage({
      action: 'sendDownload',
      url,
      tab: currentTab,
      media,
      page,
    });
    if (result && !result.success && result.refused) {
      showRefused(url, result.error);
      return false;
    }
    if (!result?.success) throw new Error(result?.error || 'Open FLUX and try again.');
    showRefused();
    if (result.review) return true;
    message(result.duplicate ? 'Already in your queue' : 'Added to FLUX');
    changeView('transfers');
    return true;
  } catch (err) {
    message(err.message, true);
    return false;
  } finally {
    button.disabled = false;
  }
}
// A pasted list arrives as one line (text fields turn line breaks into spaces); queue each link.
async function sendList(text, button) {
  button.disabled = true;
  try {
    const result = await chrome.runtime.sendMessage({ action: 'sendLinks', text, tab: null });
    const refused = result?.outcome?.failed.find((f) => f.refused);
    if (refused) showRefused(refused.link, result.summary, result.success);
    else showRefused();
    if (!result?.success) {
      if (refused) return false;
      throw new Error(result?.summary || result?.error || 'Open FLUX and try again.');
    }
    message(result.summary, result.outcome.failed.length > 0);
    changeView('transfers');
    return true;
  } catch (err) {
    message(err.message, true);
    return false;
  } finally {
    button.disabled = false;
  }
}
// The engine refused a link it will not send the way it would have to (a torrent under the Tor
// default, for one). Its own words stay on screen until dismissed: a route is chosen in FLUX only.
function showRefused(link, text, partly = false) {
  $('refused').hidden = !text;
  if (!text) return;
  const torrent = /^magnet:|\.torrent(?:[?#]|$)/i.test(link || '');
  setText(
    $('refused-title'),
    partly ? 'Some links were not added' : torrent ? 'FLUX did not add this torrent' : 'FLUX did not add this link',
  );
  setText($('refused-text'), text);
}
const kindIcon = { VIDEO: 'video', AUDIO: 'audio', STREAM: 'stream', FILE: 'file' };
function renderMedia(entries) {
  const data = JSON.stringify(entries);
  if (data === lastMedia) return;
  lastMedia = data;
  const pageMedia = entries.filter((entry) => entry.frameId === 0 && entry.kind !== 'FILE');
  primaryMedia = tab?.url && !youtubeWatchUrl(tab.url) && pageMedia.length === 1 ? pageMedia[0] : null;
  if (tab?.url && !$('btn-download-tab').hidden) {
    const type = primaryMedia && { VIDEO: 'video', STREAM: 'stream', AUDIO: 'audio' }[primaryMedia.kind];
    $('btn-download-tab').querySelector('span').textContent = type
      ? 'Download ' + type
      : youtubeWatchUrl(tab.url)
        ? 'Download video'
        : fileLink(tab.url)
          ? 'Download file'
          : 'Send page to FLUX';
  }
  const list = $('media-list');
  list.replaceChildren();
  setText($('media-count'), entries.length ? String(entries.length) : '');
  $('media-empty').hidden = !!entries.length;
  for (const item of entries) {
    const name = item.filename || 'Media';
    const row = el('div', 'item');
    const tile = el('span', 'tile');
    tile.append(icon(kindIcon[item.kind] || 'file'));
    const text = el('div', 'item-text');
    const title = el('span', 'item-name', name);
    title.title = name;
    const meta = el('span', 'meta', mediaLine(item));
    text.append(title, meta);
    const btn = el('button', 'round');
    btn.append(icon('down'));
    btn.setAttribute('aria-label', 'Download ' + name);
    btn.title = 'Download with FLUX';
    btn.addEventListener('click', () => send(item.url, tab, btn, true));
    row.append(tile, text, btn);
    list.append(row);
  }
}
async function refreshMedia(current) {
  if (tab?.id === undefined) return;
  try {
    const res = await chrome.runtime.sendMessage({ action: 'getSniffedMedia', tabId: tab.id });
    if (current === generation) renderMedia(res?.entries || []);
  } catch {
    /* The next poll retries the service worker. */
  }
}

// ── Transfers, grouped by what they need ──
const rows = new Map();
const heads = new Map();
const kindOf = (job) => {
  if (job.type === 'torrent' || job.type === 'magnet') return 'magnet';
  if (job.type === 'youtube' || /\.(mp4|webm|mkv|mov|m4v|avi)$/i.test(job.filename || '')) return 'video';
  if (/\.(mp3|m4a|ogg|opus|flac|wav|aac)$/i.test(job.filename || '')) return 'audio';
  if (/\.(zip|rar|7z|tar|gz|bz2|xz|zst|iso|dmg|pkg)$/i.test(job.filename || '')) return 'archive';
  return 'file';
};
function groupHead(group) {
  let head = heads.get(group.group);
  if (!head) {
    head = el('h3', 'group-label flow-head');
    head.dataset.group = group.group;
    head.append(el('span', '', group.name), el('span', 'group-count'));
    heads.set(group.group, head);
  }
  setText(head.lastChild, String(group.total));
  return head;
}
async function act(job, verb, btn) {
  btn.disabled = true;
  try {
    await engineRequest('downloads/' + encodeURIComponent(job.id) + '/' + verb.toLowerCase(), {});
    await refresh();
  } catch (err) {
    message(err.message, true);
  } finally {
    btn.disabled = false;
  }
}
function jobRow(job) {
  let row = rows.get(job.id);
  if (!row) {
    const node = el('div', 'row');
    const tile = el('span', 'tile');
    const text = el('div', 'row-text');
    const name = el('span', 'row-name');
    const meta = el('span', 'meta');
    const state = el('span', 'state');
    const detail = el('span', 'detail');
    meta.append(state, detail);
    const lane = el('span', 'lane');
    lane.append(el('i'));
    text.append(name, meta, lane);
    const figures = el('span', 'figures');
    const speed = el('span', 'figure rate');
    const left = el('span', 'figure left');
    figures.append(speed, left);
    node.append(tile, text, figures);
    row = { node, tile, name, meta, state, detail, lane, figures, speed, left, kind: '', verb: undefined, button: null, job };
    rows.set(job.id, row);
  }
  row.job = job;
  const group = groupOf(job);
  if (row.node.dataset.group !== group) row.node.dataset.group = group;
  if (row.node.dataset.status !== job.status) row.node.dataset.status = job.status;
  const kind = kindOf(job);
  if (row.kind !== kind) {
    row.kind = kind;
    row.tile.replaceChildren(icon(kind));
  }
  setText(row.name, job.filename || 'Download');
  row.name.title = job.filename || '';
  const line = transferLine(job);
  setText(row.state, line.label || '');
  row.state.hidden = !line.label;
  if (line.state) row.state.dataset.state = line.state;
  setText(row.detail, line.text || '');
  row.detail.hidden = !line.text;
  row.meta.title = job.status === 'error' ? job.error || '' : '';
  const laned = ['downloading', 'converting', 'paused'].includes(job.status) && job.progress > 0;
  row.lane.hidden = !(laned || job.status === 'downloading');
  const width = percent(job) + '%';
  if (row.lane.firstChild.style.width !== width) row.lane.firstChild.style.width = width;
  row.lane.setAttribute('role', 'progressbar');
  row.lane.setAttribute('aria-label', (job.filename || 'Download') + ' progress');
  row.lane.setAttribute('aria-valuenow', String(percent(job)));
  const moving = job.status === 'downloading';
  const seeding = job.status === 'seeding' && job.uploadSpeed !== undefined;
  row.figures.hidden = !(moving || seeding);
  setText(row.speed, moving ? rate(job.speed) : seeding ? '↑ ' + rate(job.uploadSpeed) : '');
  setText(row.left, moving ? timeLeft(job.eta) : '');
  const verb = transferAction(job);
  if (verb !== row.verb) {
    row.verb = verb;
    row.button?.remove();
    row.button = null;
    if (verb) {
      const retry = verb === 'Retry';
      const btn = el('button', retry ? 'btn primary small' : 'round');
      btn.append(icon({ Pause: 'pause', Resume: 'play', Retry: 'retry' }[verb]));
      if (retry) btn.append(document.createTextNode('Retry'));
      btn.title = verb;
      btn.addEventListener('click', () => act(row.job, verb, btn));
      row.node.append(btn);
      row.button = btn;
    }
  }
  if (row.button) {
    const label = verb + ' ' + (job.filename || 'download');
    if (row.button.getAttribute('aria-label') !== label) row.button.setAttribute('aria-label', label);
    row.button.dataset.key = job.id + ':' + verb;
  }
  return row.node;
}
function renderJobs(jobs) {
  const groups = groupJobs(jobs);
  const empty = $('jobs-empty');
  setText(empty, 'Nothing in FLUX yet. Links and media you send appear here.');
  empty.hidden = groups.length > 0;
  const nodes = [];
  const seen = new Set();
  for (const group of groups) {
    nodes.push(groupHead(group));
    for (const job of group.jobs) {
      seen.add(job.id);
      nodes.push(jobRow(job));
    }
    if (group.more) {
      const more = el('p', 'more', group.more + ' more in FLUX');
      more.dataset.group = group.group;
      nodes.push(more);
    }
  }
  for (const id of rows.keys()) if (!seen.has(id)) rows.delete(id);
  const list = $('job-list');
  const same = nodes.length === list.children.length && nodes.every((node, i) => list.children[i] === node);
  if (same) return;
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  list.replaceChildren(...nodes);
  if (focused) Array.from(list.querySelectorAll('button')).find((b) => b.dataset.key === focused)?.focus();
}
function clearJobs() {
  rows.clear();
  $('job-list').replaceChildren();
}

// ── Polling: every second while something moves, every 2.5 s when idle, backing off while away ──
function schedule(ms) {
  clearTimeout(poll);
  poll = setTimeout(() => void refresh(), ms);
}
async function refresh() {
  clearTimeout(poll);
  const current = ++generation;
  let next = 2500;
  try {
    if (view === 'connect') {
      if (pairing) return; // The pairing loop drives this view.
      await locateEngine(); // Throws until paired.
      if (current !== generation) return;
      setEngine('online', 'Connected');
      changeView('page');
      return;
    }
    if (view === 'settings') {
      const { base } = await locateEngine();
      if (current !== generation) return;
      setText($('connection-detail'), 'Connected to FLUX at ' + base.replace(/^https?:\/\//, '') + '.');
    }
    const data = await engineRequest(view === 'transfers' ? 'downloads' : 'downloads/stats');
    if (current !== generation) return;
    const stats = data.stats || data;
    showOnline(stats);
    if (view === 'transfers') renderJobs(data.downloads || []);
    if (stats.active > 0) next = 1000;
  } catch (err) {
    if (current !== generation) return;
    if (err.name === 'EngineUnproven') {
      showUnproven(err.base);
      clearJobs();
      if (view === 'transfers') $('jobs-empty').hidden = true;
    } else if (err.name === 'PairingRequired') {
      showAway('pairing', 'Not connected');
      setText($('connection-detail'), 'Not connected. Choose Connect to FLUX to pair this browser.');
      showNotice();
      clearJobs();
      if (view !== 'connect' && view !== 'settings') {
        changeView('connect');
        return;
      }
    } else {
      next = showOffline(err.message);
      setText(
        $('connection-detail'),
        err.message.startsWith('Update the FLUX') ? err.message : 'FLUX is not running. FLUX Capture keeps looking for it.',
      );
      if (view === 'transfers') {
        $('jobs-empty').hidden = true;
        clearJobs();
      }
    }
  }
  if (current !== generation) return;
  if (view === 'page') await refreshMedia(current);
  if (current === generation) schedule(next);
}

// ── Pairing: the same three steps as FLUX's setup, with the code under the last ──
const stepMarks = {
  start: ['done', 'current', 'waiting'],
  connecting: ['done', 'current', 'waiting'],
  waiting: ['done', 'done', 'current'],
  denied: ['done', 'done', 'failed'],
  expired: ['done', 'done', 'failed'],
};
function renderSteps() {
  const state = $('connect').dataset.state || 'start';
  // FLUX not found yet: opening it is the step to take.
  const marks = ['offline', 'checking'].includes(engineState) && state === 'start' ? ['current', 'waiting', 'waiting'] : stepMarks[state];
  $('connect-steps')
    .querySelectorAll(':scope > li')
    .forEach((li, i) => {
      li.dataset.state = marks[i];
      if (marks[i] === 'current') li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
    });
}
function pairingView(state) {
  const waiting = state === 'waiting';
  const answered = state === 'denied' || state === 'expired';
  $('pair').hidden = !(waiting || answered);
  $('pair').dataset.state = state;
  $('btn-connect').hidden = waiting;
  $('btn-connect').disabled = state === 'connecting';
  $('connect').dataset.state = state;
  const copy = {
    start: ['Connect to FLUX', 'FLUX Capture needs your permission in FLUX before it can send links.', 'Connect to FLUX'],
    connecting: ['Connect to FLUX', 'Asking FLUX for a code…', 'Connecting…'],
    waiting: ['Allow it in FLUX', 'FLUX shows “Connect a browser?” with this code. Allow it there if the codes match.', ''],
    denied: ['Not connected', 'FLUX did not allow this connection. Try again for a new code.', 'Try again'],
    expired: ['Not connected', 'The request expired before it was allowed. Try again for a new code.', 'Try again'],
  }[state];
  if (replacing && state === 'start')
    copy.splice(0, 3, 'Pair again', 'FLUX Capture keeps its current pairing until FLUX allows a new one.', 'Pair again');
  setText($('connect-title'), copy[0]);
  setText($('connect-text'), copy[1]);
  if (copy[2]) setText($('btn-connect').querySelector('span'), copy[2]);
  setText($('pair-state'), waiting ? 'Expires in' : state === 'denied' ? 'Not allowed in FLUX' : 'Expired');
  if (!waiting) setText($('pair-expiry'), '');
  renderSteps();
}
async function connect() {
  const button = $('btn-connect');
  pairingView('connecting');
  try {
    const request = await requestPairing({ replace: replacing });
    if (request.paired) return changeView('page');
    pairing = request;
    setText($('connect-code'), request.code);
    $('connect-code').setAttribute('aria-describedby', 'pair-state');
    pairingView('waiting');
    tickClock();
    while (pairing === request) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const status = await pairingProgress(request.base, request.id);
      if (status === 'pending') continue;
      pairing = null;
      if (status === 'approved') {
        replacing = false;
        pairingView('start');
        message('Connected to FLUX.');
        changeView('page');
      } else pairingView(status === 'denied' ? 'denied' : 'expired');
    }
  } catch (err) {
    pairing = null;
    pairingView('start');
    // Not proven and not chosen as Pair again: the warning says it, with the choice.
    if (err.name === 'EngineUnproven') void refresh();
    else message(err.message, true);
  } finally {
    button.disabled = false;
    // Keep watching while this view stays: FLUX may close, or this browser may be paired elsewhere.
    if (view === 'connect' && !pairing) schedule(2500);
  }
}

// ── Settings ──
async function settingsStart() {
  const settings = await chrome.storage.local.get(['forwardCookies', 'captureFileLinks', 'showPlayerButton']);
  for (const [id, key, initial] of [
    ['toggle-cookies', 'forwardCookies', false],
    ['toggle-capture', 'captureFileLinks', false],
    ['toggle-player', 'showPlayerButton', true],
  ]) {
    const box = $(id);
    box.checked = settings[key] ?? initial;
    box.addEventListener('change', async () => {
      try {
        if (key === 'forwardCookies' && box.checked)
          box.checked = await chrome.permissions.request({ permissions: ['cookies'] });
        await chrome.storage.local.set({ [key]: box.checked });
        // Turned off: give the cookies permission back, so the extension holds it only while sharing is on.
        if (key === 'forwardCookies' && !box.checked) await chrome.permissions.remove({ permissions: ['cookies'] });
      } catch (err) {
        box.checked = !box.checked;
        message(err.message, true);
      }
    });
  }
  const choices = Array.from(document.querySelectorAll('[data-theme-choice]'));
  const mark = () => {
    const current = storedTheme();
    for (const choice of choices) choice.setAttribute('aria-checked', String(choice.dataset.themeChoice === current));
  };
  for (const choice of choices)
    choice.addEventListener('click', () => {
      saveTheme(choice.dataset.themeChoice);
      mark();
    });
  addEventListener('storage', mark);
  mark();
  setText($('version'), chrome.runtime.getManifest().version);
}

async function start() {
  $('btn-connect').addEventListener('click', () => void connect());
  $('btn-refused').addEventListener('click', () => showRefused());
  $('btn-unproven-retry').addEventListener('click', () => void refresh());
  $('btn-repair').addEventListener('click', () => {
    replacing = true;
    changeView('connect');
    void connect();
  });
  $('btn-retry').addEventListener('click', () => {
    retrying = true;
    tickClock();
    void refresh();
  });
  for (const btn of document.querySelectorAll('[data-view]'))
    btn.addEventListener('click', () => changeView(btn.dataset.view === view && view === 'settings' ? 'page' : btn.dataset.view));
  $('btn-download-tab').addEventListener('click', (e) => {
    if (primaryMedia) return send(primaryMedia.url, tab, e.currentTarget, true);
    return send(tab.url, tab, e.currentTarget, false, true);
  });
  $('link-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const field = $('url-input');
    const value = field.value.trim();
    if (!value || $('btn-add-url').disabled) return;
    const sent =
      linksIn(value).length > 1 ? await sendList(value, $('btn-add-url')) : await send(value, null, $('btn-add-url'));
    if (sent) field.value = '';
  });
  setInterval(tickClock, 500);
  await settingsStart();
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.url && /^(https?:|magnet:)/i.test(tab.url)) {
    const target = new URL(tab.url);
    $('tab-title').textContent = tab.title || target.hostname || 'Magnet link';
    $('tab-url').textContent = target.hostname || 'Magnet link';
    $('btn-download-tab').disabled = false;
    renderMedia([]);
    // Site access withheld ("On click" or "On specific sites"): the extension cannot see what this
    // page loads, so say that rather than "nothing yet".
    if (target.protocol !== 'magnet:') {
      const allowed = await chrome.permissions.contains({ origins: [target.origin + '/*'] }).catch(() => true);
      if (!allowed) {
        $('media-empty').dataset.state = 'blocked';
        $('media-empty').textContent =
          'FLUX Capture has no access to this site, so it cannot see the media it loads. Allow it in your browser’s extension settings, or right-click a link and choose Download with FLUX.';
      }
    }
  } else {
    $('tab-title').textContent = 'Paste a link below';
    $('tab-url').textContent = 'Browser page';
    $('btn-download-tab').hidden = true;
    $('media-empty').textContent = 'Pages like this one have no media to detect.';
  }
  changeView('page');
}
start().catch((err) => message(err.message, true));

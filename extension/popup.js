const $ = (id) => document.getElementById(id);
let tab,
  primaryMedia,
  view = 'page',
  timer,
  generation = 0,
  lastRows = '',
  lastMedia = '';
const statuses = {
  queued: 'Queued',
  downloading: 'Downloading',
  paused: 'Paused',
  completed: 'Saved',
  error: 'Failed',
  seeding: 'Seeding',
  converting: 'Converting',
};

function bytes(n) {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log2(n) / 10));
  return Number((n / 1024 ** i).toFixed(1)) + ' ' + units[i];
}
function message(value, error = false) {
  clearTimeout(timer);
  $('toast').textContent = value;
  $('toast').className = error ? 'error' : '';
  $('toast').hidden = false;
  timer = setTimeout(
    () => {
      $('toast').hidden = true;
    },
    error ? 10000 : 3500,
  );
}
function changeView(next) {
  view = next;
  for (const el of document.querySelectorAll('.view')) el.hidden = el.id !== next;
  for (const btn of document.querySelectorAll('[data-view]')) {
    if (btn.dataset.view === next) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  }
  void refresh();
}
function addRow(list, name, detail, action, label, run) {
  const row = document.createElement('div'),
    info = document.createElement('div'),
    title = document.createElement('div'),
    meta = document.createElement('div');
  row.className = 'item';
  info.className = 'item-info';
  title.className = 'item-name';
  meta.className = 'meta';
  title.textContent = title.title = name;
  meta.textContent = meta.title = detail;
  info.append(title, meta);
  row.append(info);
  if (action) {
    const btn = document.createElement('button');
    btn.textContent = action;
    btn.setAttribute('aria-label', label);
    btn.addEventListener('click', () => run(btn));
    row.append(btn);
  }
  list.append(row);
  return { info, meta };
}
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
    if (!result?.success) throw new Error(result?.error || 'Open FLUX and try again.');
    if (result.review) return true;
    message(result.duplicate ? 'Already in your queue' : 'Added to your queue');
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
    if (!result?.success) throw new Error(result?.summary || result?.error || 'Open FLUX and try again.');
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
function renderMedia(entries) {
  const list = $('media-list');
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
          : 'Download from page';
  }
  list.replaceChildren();
  $('media-count').textContent = entries.length;
  $('media-empty').hidden = !!entries.length;
  for (const item of entries) {
    const name = item.filename || 'Media';
    addRow(
      list,
      name,
      [item.kind, item.size ? bytes(item.size) : '', item.type].filter(Boolean).join(' · '),
      item === primaryMedia ? null : 'Download',
      'Download ' + name,
      (btn) => send(item.url, tab, btn, true),
    );
  }
}
function renderJobs(jobs) {
  const list = $('job-list');
  const rows = jobs.slice(0, 12).map((j) => ({
    id: j.id,
    filename: j.filename,
    status: j.status,
    type: j.type,
    pct: Math.max(0, Math.min(100, Math.floor(j.progress || 0))),
    size: j.size,
    error: j.error,
  }));
  const data = JSON.stringify(rows);
  $('jobs-empty').textContent = 'Your queue is empty.';
  $('jobs-empty').hidden = !!rows.length;
  if (data === lastRows) return;
  const focused = list.contains(document.activeElement)
    ? document.activeElement.getAttribute('aria-label')
    : null;
  lastRows = data;
  list.replaceChildren();
  for (const j of rows) {
    const verb =
      j.type === 'convert'
        ? null
        : { queued: 'Pause', downloading: 'Pause', seeding: 'Pause', paused: 'Resume', error: 'Retry' }[
            j.status
          ];
    const status = statuses[j.status] || j.status;
    const text =
      j.status === 'error'
        ? [status, j.error].filter(Boolean).join(' · ')
        : [status, j.size ? bytes(j.size) : '', j.status === 'downloading' ? j.pct + '%' : '']
            .filter(Boolean)
            .join(' · ');
    const { info, meta } = addRow(list, j.filename, text, verb, verb + ' ' + j.filename, async (btn) => {
      btn.disabled = true;
      try {
        await engineRequest('downloads/' + encodeURIComponent(j.id) + '/' + verb.toLowerCase(), {});
        await refresh();
      } catch (err) {
        message(err.message, true);
      } finally {
        btn.disabled = false;
      }
    });
    if (j.status === 'error') meta.classList.add('error');
    if (j.status === 'downloading') {
      const bar = document.createElement('progress');
      bar.max = 100;
      bar.value = j.pct;
      bar.setAttribute('aria-label', j.filename + ' progress');
      info.append(bar);
    }
  }
  if (focused)
    Array.from(list.querySelectorAll('button'))
      .find((b) => b.getAttribute('aria-label') === focused)
      ?.focus();
}
async function refresh() {
  const current = ++generation;
  try {
    if (view === 'connect') {
      if (!pairing) await locateEngine(); // throws until paired
      else return;
      changeView('page');
      return;
    }
    const data = await engineRequest(view === 'transfers' ? 'downloads' : 'downloads/stats');
    if (current !== generation) return;
    $('status-pill').className = 'online';
    $('status-text').textContent = 'Connected';
    $('status-pill').title = 'Connected to the desktop engine';
    const stats = data.stats || data;
    $('queue-summary').textContent =
      stats.active + ' active · ' + bytes(stats.totalSpeed * 1048576) + '/s';
    if (view === 'transfers') renderJobs(data.downloads);
  } catch (err) {
    if (current !== generation) return;
    $('status-pill').className = 'offline';
    if (err.name === 'PairingRequired') {
      $('status-text').textContent = 'Not connected';
      $('queue-summary').textContent = '';
      if (view !== 'connect' && view !== 'settings') changeView('connect');
      return;
    }
    $('status-text').textContent = 'Open FLUX';
    $('queue-summary').textContent = '';
    $('jobs-empty').hidden = false;
    $('jobs-empty').textContent = err.message;
    $('job-list').replaceChildren();
    lastRows = '';
  }
  if (current === generation && view === 'page' && tab?.id !== undefined) {
    try {
      const res = await chrome.runtime.sendMessage({ action: 'getSniffedMedia', tabId: tab.id });
      if (current === generation) renderMedia(res?.entries || []);
    } catch {
      /* The next poll retries the service worker. */
    }
  }
}
let pairing = null;
async function connect() {
  const button = $('btn-connect');
  button.disabled = true;
  try {
    const request = await requestPairing();
    if (request.paired) return changeView('page');
    pairing = request;
    $('connect-code').textContent = request.code;
    $('connect-code').hidden = false;
    $('connect-text').textContent = 'Allow this request in FLUX if it shows the same code.';
    while (pairing === request) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const status = await pairingProgress(request.base, request.id);
      if (status === 'pending') continue;
      pairing = null;
      $('connect-code').hidden = true;
      if (status === 'approved') {
        message('Connected to FLUX.');
        changeView('page');
      } else {
        $('connect-text').textContent =
          status === 'denied' ? 'FLUX did not allow this connection.' : 'The request expired. Try again.';
      }
    }
  } catch (err) {
    pairing = null;
    $('connect-code').hidden = true;
    message(err.message, true);
  } finally {
    button.disabled = false;
  }
}
async function start() {
  $('btn-connect').addEventListener('click', () => void connect());
  for (const btn of document.querySelectorAll('[data-view]'))
    btn.addEventListener('click', () => changeView(btn.dataset.view));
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
  const settings = await chrome.storage.local.get([
    'forwardCookies',
    'captureFileLinks',
    'showPlayerButton',
  ]);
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
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.url && /^(https?:|magnet:)/i.test(tab.url)) {
    const target = new URL(tab.url);
    $('tab-title').textContent = tab.title || target.hostname || 'Magnet link';
    $('tab-url').textContent = target.hostname || 'Magnet link';
    $('btn-download-tab').disabled = false;
    renderMedia([]);
  } else {
    $('tab-title').textContent = 'Paste a link below';
    $('tab-url').textContent = 'Browser page';
    $('btn-download-tab').hidden = true;
    $('media-empty').textContent = 'No media on this tab.';
  }
  void refresh();
  setInterval(refresh, 2500);
}
start().catch((err) => message(err.message, true));

importScripts('engine.js', 'links.js');

// Content scripts run in web pages' renderers. Only the extension's own pages and this worker may
// read chrome.storage.local, where the pairing token is: a compromised page renderer cannot. The
// content scripts get their two settings from 'captureSettings' below instead. Browsers without
// setAccessLevel on this area keep their default.
function restrictStorage() {
  try {
    Promise.resolve(chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })).catch(() => {});
  } catch {
    /* Not supported for storage.local in this browser. */
  }
}
restrictStorage();

chrome.runtime.onInstalled.addListener(async () => {
  // Updates from the Kelex-named extension still have its menu items; replace them.
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({
    id: 'flux-link',
    title: 'Download with FLUX',
    contexts: ['link', 'image', 'video', 'audio', 'selection'],
  });
  chrome.contextMenus.create({ id: 'flux-page', title: 'Send page to FLUX', contexts: ['page'] });
});

// What the engine accepts with a link (createSchema in backend/src/routes/downloads.ts). A part it
// would refuse is left out rather than losing the link: a nameless cookie, a cookie name with a
// space, a page address too long to be a referer. The engine's limits stay as they are.
const COOKIES_MAX = 200;
const REFERER_MAX = 4096;
const acceptedCookie = ({ name, value, path }) =>
  typeof name === 'string' &&
  name.length >= 1 &&
  name.length <= 1024 &&
  /^[^\s=;]+$/.test(name) &&
  typeof value === 'string' &&
  value.length <= 8192 &&
  /^[^\r\n\t]*$/.test(value) &&
  typeof path === 'string' &&
  path.length <= 2048 &&
  /^\/[^\r\n\t]*$/.test(path);
const acceptedUserAgent = (agent) => typeof agent === 'string' && agent.length <= 512 && /^[\x20-\x7e]+$/.test(agent);

// A SameSite=Strict cookie goes only where the browser would send it: with a request from the same
// site (scheme and registrable domain). Without the public suffix list, a page counts as the same
// site when it is on the link's own host, or inside the cookie's own Domain, which the browser
// never lets be a public suffix. A host-only cookie on a sibling host is therefore left out, which
// the browser might have sent. A link with no page behind it (pasted in the popup) is like an
// address typed into the browser, which sends them.
function sameSite(source, target, cookie) {
  if (!source) return true;
  if (source.protocol !== target.protocol) return false;
  if (source.hostname === target.hostname) return true;
  const domain = String(cookie.domain || '').replace(/^\./, '').toLowerCase();
  return !cookie.hostOnly && !!domain && (source.hostname === domain || source.hostname.endsWith('.' + domain));
}

async function downloadBody(url, tab, media) {
  if (typeof url !== 'string') throw new Error('Choose a file or video link.');
  const target = new URL(youtubeWatchUrl(url) || url.trim());
  if (!['https:', 'http:', 'magnet:'].includes(target.protocol))
    throw new Error('Choose a web link, media stream or magnet.');
  const body = { url: target.href };
  if (media && !youtubeWatchUrl(target.href)) {
    if (media.kind === 'PAGE') body.expectMedia = true;
    else if (media.kind === 'STREAM') body.type = 'youtube';
    else if (/\.torrent$/i.test(target.pathname)) body.type = 'torrent';
    else {
      body.type = 'http';
      body.filename = media.filename;
      body.expectMedia = media.kind === 'VIDEO' || media.kind === 'AUDIO';
    }
  }
  if (target.protocol !== 'magnet:') {
    if (!youtubeWatchUrl(target.href) && acceptedUserAgent(navigator.userAgent)) body.userAgent = navigator.userAgent;
    // The page the link was on, if any; a page that is not on the web (a browser page) is none.
    let source = null;
    if (tab?.url) {
      try {
        source = new URL(tab.url);
        source.hash = '';
      } catch {
        source = null;
      }
    }
    if (source && /^https?:$/.test(source.protocol)) {
      if (source.href === target.href || youtubeWatchUrl(target.href)) {
        /* Let the page extractor set its own referrer. */
      } else if (source.origin === target.origin && source.href.length <= REFERER_MAX) body.referer = source.href;
      else if (!(source.protocol === 'https:' && target.protocol === 'http:'))
        body.referer = source.origin + '/';
    }
    const { forwardCookies } = await chrome.storage.local.get('forwardCookies');
    if (forwardCookies && (await chrome.permissions.contains({ permissions: ['cookies'] }))) {
      const stores = await chrome.cookies.getAllCookieStores();
      const storeId = stores.find((s) => s.tabIds.includes(tab?.id))?.id;
      const cookies = await chrome.cookies.getAll({ url: target.href, ...(storeId ? { storeId } : {}) });
      body.browserCookies = cookies
        .filter((cookie) => acceptedCookie(cookie) && (cookie.sameSite !== 'strict' || sameSite(source, target, cookie)))
        .slice(0, COOKIES_MAX)
        .map(({ name, value, path, secure }) => ({ name, value, path, secure }));
    }
  }
  return body;
}

async function sendDownload(url, tab, media) {
  const target = new URL(youtubeWatchUrl(url) || url);
  const video =
    ['PAGE', 'VIDEO', 'AUDIO', 'STREAM'].includes(media?.kind) ||
    !!youtubeWatchUrl(url) ||
    /\.(m3u8|mpd)$/i.test(target.pathname) ||
    (!fileLink(url) &&
      /(^|\.)(vimeo\.com|twitch\.tv|dailymotion\.com|bilibili\.com|tiktok\.com|instagram\.com|pornhub\.com|xvideos\.com)$/i.test(
        target.hostname,
      ));
  if (video && target.protocol !== 'magnet:') {
    const key = 'review-' + crypto.randomUUID();
    // Store only the source and its tab. Resolve session cookies at the time of each request.
    await chrome.storage.session.set({
      [key]: {
        url: target.href,
        tab: tab ? { id: tab.id, url: tab.url } : null,
        media: media ? { kind: media.kind, filename: media.filename } : undefined,
      },
    });
    try {
      const window = await chrome.windows.create({
        url: chrome.runtime.getURL('review.html#' + key),
        type: 'popup',
        width: 400,
        height: 405,
        focused: true,
      });
      await chrome.storage.session.set({ ['review-window-' + window.id]: key });
      return { review: true };
    } catch (err) {
      await chrome.storage.session.remove(key);
      throw err;
    }
  }
  return engineRequest('downloads', await downloadBody(url, tab, media));
}

// Several links at once (a selection or a pasted list) are queued directly, like a batch added in
// FLUX: no review window per link. The engine is located once, so an unavailable or unpaired
// engine is one clear error rather than one per link.
async function sendLinks(links, tab) {
  await locateEngine();
  const outcome = { added: 0, duplicate: 0, failed: [] };
  for (const link of links) {
    try {
      const result = await engineRequest('downloads', await downloadBody(link, tab));
      if (result.duplicate) outcome.duplicate++;
      else outcome.added++;
    } catch (err) {
      if (err.name === 'PairingRequired') throw err;
      outcome.failed.push({ link, error: err.message, refused: !!err.refused });
    }
  }
  return outcome;
}
function linksSummary({ added, duplicate, failed }) {
  const parts = [];
  if (added) parts.push(added === 1 ? '1 download added' : added + ' downloads added');
  if (duplicate) parts.push(duplicate + ' already in your queue');
  if (failed.length) parts.push(failed.length + ' could not be added: ' + failed[0].error);
  return parts.join(' · ');
}

async function sendPlayerSource(url, frameUrl, tab, frameId) {
  const watch = youtubeWatchUrl(frameUrl) || youtubeWatchUrl(tab.url);
  if (watch) return sendDownload(watch, tab);
  await sniffReady;
  const entries = sniffedMedia.get(tab.id) || [];
  const context = { ...tab, url: frameUrl };
  if (/^https?:\/\//i.test(url || '')) {
    return sendDownload(url, context, entries.find((entry) => entry.url === url) || { kind: 'VIDEO' });
  }
  const streams = entries.filter((entry) => entry.kind === 'STREAM' && entry.frameId === frameId);
  if (streams.length === 1) return sendDownload(streams[0].url, context, streams[0]);
  if (streams.length > 1) throw new Error('Choose a detected stream in the FLUX popup.');
  return sendDownload(frameUrl, context, { kind: 'PAGE' });
}

chrome.windows.onRemoved.addListener(async id=>{
  const windowKey = 'review-window-'+id;
  const key = (await chrome.storage.session.get(windowKey))[windowKey];
  if (key) await chrome.storage.session.remove([windowKey,key]);
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    const frameUrl = info.frameUrl || info.pageUrl || tab.url;
    const selected = !info.linkUrl && !info.srcUrl && info.selectionText ? linksIn(info.selectionText) : [];
    if (selected.length > 1) {
      const outcome = await sendLinks(selected, { ...tab, url: frameUrl });
      notify(outcome.added ? 'Downloads queued' : 'Nothing added', linksSummary(outcome));
      return;
    }
    if (selected.length === 1) info = { ...info, selectionText: selected[0] };
    const result =
      !info.linkUrl && ['video', 'audio'].includes(info.mediaType)
        ? await sendPlayerSource(info.srcUrl, frameUrl, tab, info.frameId ?? 0)
        : await sendDownload(
            info.linkUrl || info.srcUrl || info.selectionText || frameUrl,
            { ...tab, url: frameUrl },
            info.menuItemId === 'flux-page' ? { kind: 'PAGE' } : undefined,
          );
    if (result.review) return;
    notify(
      result.duplicate ? 'Already in your queue' : 'Download queued',
      result.download?.filename || result.filename,
    );
  } catch (err) {
    notify(err.refused ? 'FLUX did not add this' : 'Unable to add download', err.message);
  }
});
function notify(title, message) {
  chrome.notifications.create({
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title,
    message: message || 'FLUX',
  });
}
// ── Media Sniffer ──
const MEDIA_EXT_RE = /\.(mp4|webm|mkv|mov|m4v|mp3|m4a|ogg|opus|flac|wav|m3u8|mpd|ts)(\?|#|$)/i;
const AUDIO_EXT_RE = /\.(mp3|m4a|ogg|opus|flac|wav)(\?|#|$)/i;
const STREAM_EXT_RE = /\.(m3u8|mpd)(\?|#|$)/i;

const MAX_ENTRIES_PER_TAB = 50;
const SNIFF_STORAGE_KEY = 'sniffedMedia';

// tabId -> [entry, ...] (most recent first). Entry:
// { url, type, kind, size, filename, tabTitle, timestamp }
const sniffedMedia = new Map();

// Restore from session storage so a service-worker restart keeps entries
const sniffReady = new Promise((resolve) => {
  try {
    if (!chrome.storage?.session) {
      resolve();
      return;
    }
    chrome.storage.session.get(SNIFF_STORAGE_KEY, (res) => {
      if (!chrome.runtime.lastError && res && res[SNIFF_STORAGE_KEY]) {
        const data = res[SNIFF_STORAGE_KEY];
        for (const key of Object.keys(data)) {
          const tabId = Number(key);
          const entries = data[key];
          if (!Number.isNaN(tabId) && Array.isArray(entries) && entries.length) {
            sniffedMedia.set(tabId, entries);
          }
        }
      }
      resolve();
    });
  } catch {
    resolve();
  }
});

function persistSniffedMedia() {
  try {
    if (!chrome.storage?.session) return;
    const obj = {};
    for (const [tabId, entries] of sniffedMedia) obj[tabId] = entries;
    chrome.storage.session.set({ [SNIFF_STORAGE_KEY]: obj });
  } catch {
    // storage.session unavailable — in-memory only
  }
}

function getHeader(headers, name) {
  if (!headers) return null;
  const lower = name.toLowerCase();
  const h = headers.find((x) => x.name.toLowerCase() === lower);
  return h && h.value ? h.value : null;
}

// Returns 'VIDEO' | 'AUDIO' | 'STREAM' if the response looks like media, else null
function classifyMedia(url, contentType) {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('mpegurl') || ct.includes('dash+xml') || STREAM_EXT_RE.test(url)) return 'STREAM';
  if (ct.startsWith('video/')) return 'VIDEO';
  if (ct.startsWith('audio/')) return 'AUDIO';
  if (MEDIA_EXT_RE.test(url)) return AUDIO_EXT_RE.test(url) ? 'AUDIO' : 'VIDEO';
  return null;
}

function filenameFromDisposition(disposition) {
  if (!disposition) return null;
  const star = /filename\*\s*=\s*(?:UTF-8''|utf-8'')?([^;]+)/i.exec(disposition);
  if (star) {
    const raw = star[1].trim().replace(/^"|"$/g, '');
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(disposition);
  return plain ? plain[1].trim() : null;
}

function filenameFromUrl(url) {
  try {
    const base = new URL(url).pathname.split('/').filter(Boolean).pop();
    if (!base) return 'media';
    try {
      return decodeURIComponent(base);
    } catch {
      return base;
    }
  } catch {
    return 'media';
  }
}

function updateTabBadge(tabId) {
  const count = sniffedMedia.get(tabId)?.length || 0;
  if (count > 0) {
    // Media count overrides the global ON badge for this tab
    chrome.action.setBadgeText({ tabId, text: String(count) });
    // FLUX ink with white figures: monochrome, and readable on light and dark toolbars.
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#141418' });
    chrome.action.setBadgeTextColor?.({ tabId, color: '#ffffff' });
  } else {
    chrome.action.setBadgeText({ tabId, text: '' });
  }
}

function handleSniffedResponse(details) {
  const { tabId, url, responseHeaders } = details;

  // Skip extension-internal requests and the FLUX engine itself
  if (tabId < 0 || details.statusCode < 200 || details.statusCode >= 300) return;
  if (url.startsWith('chrome-extension://')) return;
  if ((details.initiator || '').startsWith('chrome-extension://')) return;
  try {
    const u = new URL(url);
    if (['127.0.0.1', 'localhost'].includes(u.hostname) && ['3001', '3002'].includes(u.port)) return;
  } catch {
    return;
  }

  const contentType = (getHeader(responseHeaders, 'content-type') || '').split(';')[0].trim();
  const disposition = getHeader(responseHeaders, 'content-disposition') || '';
  const kind =
    classifyMedia(url, contentType) || (/^attachment(?:;|$)/i.test(disposition) ? 'FILE' : null);
  // YouTube playback requests can be just one audio track or one signed byte range.
  // The watch URL provides the complete video and lets the extractor select and merge both tracks.
  if (/(^|\.)googlevideo\.com$/i.test(new URL(url).hostname)) return;
  if (!kind || /(?:video\/mp2t|iso\.segment)/i.test(contentType) || /\.(ts|m4s)(?:[?#]|$)/i.test(url))
    return;

  // Skip tiny range requests when the size is known
  const lenHeader = getHeader(responseHeaders, 'content-length');
  let size = null;
  if (lenHeader) {
    const parsed = parseInt(lenHeader, 10);
    if (!Number.isNaN(parsed)) {
      size = Number(getHeader(responseHeaders, 'content-range')?.split('/')[1]) || parsed;
    }
  }

  let entries = sniffedMedia.get(tabId);
  if (!entries) {
    entries = [];
    sniffedMedia.set(tabId, entries);
  }
  if (entries.some((e) => e.url === url && e.frameId === details.frameId)) return;

  const entry = {
    url,
    frameId: details.frameId,
    type: contentType || '',
    kind,
    size,
    filename: filenameFromDisposition(disposition) || filenameFromUrl(url),
    tabTitle: '',
    timestamp: Date.now(),
  };

  entries.unshift(entry);
  if (entries.length > MAX_ENTRIES_PER_TAB) entries.length = MAX_ENTRIES_PER_TAB;

  // Best-effort tab title
  chrome.tabs.get(tabId, (tab) => {
    if (chrome.runtime.lastError) return;
    if (tab && tab.title) {
      entry.tabTitle = tab.title;
      persistSniffedMedia();
    }
  });

  persistSniffedMedia();
  updateTabBadge(tabId);
}

chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    sniffReady.then(() => handleSniffedResponse(details)).catch(console.warn);
  },
  {
    urls: ['http://*/*', 'https://*/*'],
    types: ['main_frame', 'sub_frame', 'xmlhttprequest', 'media', 'other'],
  },
  ['responseHeaders'],
);

// Clear a tab's sniffed entries on main-frame navigation
function clearPage(details) {
  if (details.frameId !== 0) return;
  sniffReady.then(() => {
    const entries = sniffedMedia.get(details.tabId);
    if (!entries) return;
    // A top-level media response arrives before its navigation commits.
    const keep = entries.filter((entry) => entry.url === details.url);
    if (keep.length) sniffedMedia.set(details.tabId, keep);
    else sniffedMedia.delete(details.tabId);
    persistSniffedMedia();
    updateTabBadge(details.tabId);
  });
}
chrome.webNavigation.onCommitted.addListener(clearPage);
chrome.webNavigation.onHistoryStateUpdated.addListener(clearPage);

// Clear entries when a tab is closed
chrome.tabs.onRemoved.addListener((tabId) => {
  if (sniffedMedia.delete(tabId)) persistSniffedMedia();
});

// ── The two settings content scripts follow (they cannot read chrome.storage.local themselves) ──
async function captureSettings() {
  const settings = await chrome.storage.local.get(['captureFileLinks', 'showPlayerButton']);
  return { captureFileLinks: !!settings.captureFileLinks, showPlayerButton: settings.showPlayerButton !== false };
}
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !(changes.captureFileLinks || changes.showPlayerButton)) return;
  const settings = await captureSettings();
  for (const tab of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }))
    chrome.tabs.sendMessage(tab.id, { action: 'captureSettings', settings }).catch(() => {
      /* No content script in that tab (yet). */
    });
});

// A name from a link's download attribute counts only for a link on the page's own origin, as in
// the browser, which ignores it for another origin's link.
function ownName(filename, url, pageUrl) {
  try {
    return filename && new URL(url).origin === new URL(pageUrl).origin ? filename : undefined;
  } catch {
    return undefined;
  }
}

// ── Listen for messages from popup.js ──
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;
  if (request.action === 'captureSettings') {
    if (!sender.tab) return;
    captureSettings().then(sendResponse, () => sendResponse({ captureFileLinks: false, showPlayerButton: true }));
    return true;
  }
  if (request.action === 'playerDownload' || request.action === 'fileClick') {
    if (!sender.tab || !/^https?:\/\//i.test(sender.url || '')) return;
    sniffReady
      .then(async () => {
        const settings = await captureSettings();
        if (request.action === 'fileClick') {
          if (!settings.captureFileLinks) throw new Error('Browser link capture is off.');
          return sendDownload(
            request.url,
            { ...sender.tab, url: sender.url },
            {
              kind: 'FILE',
              filename: ownName(request.filename, request.url, sender.url),
            },
          );
        }
        if (!settings.showPlayerButton) throw new Error('Player downloads are off.');
        return sendPlayerSource(request.url, sender.url, sender.tab, sender.frameId);
      })
      .then((data) =>
        sendResponse({ success: true, review: !!data.review, duplicate: !!data.duplicate, id: data.download?.id || data.id }),
      )
      .catch((err) => {
        // FLUX declined it in its own words (a torrent under the Tor default, say): show them. The
        // page does not hand such a click to the browser, so nothing goes round the refusal.
        if (err.refused) notify('FLUX did not add this', err.message);
        sendResponse({ success: false, error: err.message, refused: !!err.refused });
      });
    return true;
  }
  if (!sender.url?.startsWith(chrome.runtime.getURL(''))) return;
  if (['inspectReview', 'queueReview'].includes(request.action)) {
    if (!sender.url.startsWith(chrome.runtime.getURL('review.html#review-'))) return;
    const key = new URL(sender.url).hash.slice(1);
    (async () => {
      const draft = (await chrome.storage.session.get(key))[key];
      if (!draft) throw new Error('This preview expired. Send the link again.');
      const body = await downloadBody(draft.url, draft.tab, draft.media);
      if (request.action === 'inspectReview') return engineRequest('downloads/inspect', body);
      if (request.name) body.filename = request.name;
      if (request.video) body.type = 'youtube';
      if (request.quality === 'audio') {
        body.quality = 'audio';
        body.format = 'mp3';
      } else if (request.quality && request.quality !== 'best') body.sourceFormat = request.quality;
      return engineRequest('downloads', body);
    })()
      .then((data) => sendResponse({ data }))
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }
  if (request.action === 'sendDownload') {
    sniffReady
      .then(() => {
        const entry = request.media
          ? sniffedMedia.get(request.tab?.id)?.find((e) => e.url === request.url)
          : undefined;
        if (request.media && !entry) throw new Error('This media entry expired. Play the video again.');
        const pageSource =
          request.page &&
          !fileLink(request.url) &&
          !youtubeWatchUrl(request.url) &&
          !request.url.startsWith('magnet:');
        const source =
          entry ||
          (request.page && sniffedMedia.get(request.tab?.id)?.find((e) => e.url === request.url));
        return sendDownload(
          request.url,
          request.tab,
          source || (pageSource ? { kind: 'PAGE' } : undefined),
        );
      })
      .then((data) =>
        sendResponse({ success: true, review: !!data.review, duplicate: !!data.duplicate, id: data.download?.id || data.id }),
      )
      .catch((err) => sendResponse({ success: false, error: err.message, refused: !!err.refused }));
    return true;
  }
  if (request.action === 'sendLinks') {
    const links = linksIn(request.text);
    (links.length ? sendLinks(links, request.tab) : Promise.reject(new Error('Paste a web link, media stream or magnet.')))
      .then((outcome) => sendResponse({ success: outcome.added + outcome.duplicate > 0, outcome, summary: linksSummary(outcome) }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }
  if (request.action === 'getSniffedMedia') {
    sniffReady.then(() => sendResponse({ entries: sniffedMedia.get(request.tabId) || [] }));
    return true;
  }
});

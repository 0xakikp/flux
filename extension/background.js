const KELEX_API = 'http://127.0.0.1:3001';

// ── Video site patterns (same list as backend for consistency) ──
const VIDEO_SITE_PATTERNS = [
  /youtube\.com\/watch/i,
  /youtu\.be\//i,
  /vimeo\.com/i,
  /dailymotion\.com/i,
  /pornhub\.com/i,
  /xvideos\.com/i,
  /xhamster\.com/i,
  /eporner\.com/i,
  /redtube\.com/i,
  /spankbang\.com/i,
  /xnxx\.com/i,
  /tiktok\.com/i,
  /twitter\.com\/.*\/status/i,
  /x\.com\/.*\/status/i,
  /instagram\.com\/(p|reel)\//i,
  /reddit\.com\/.*\/comments/i,
  /twitch\.tv/i,
];

const DIRECT_FILE_EXT = /\.(mp4|mkv|avi|mov|mp3|flac|wav|zip|rar|tar|gz|pdf|exe|dmg|iso|7z|apk|deb)(\?|$)/i;

function isVideoSiteUrl(url) {
  return VIDEO_SITE_PATTERNS.some(p => p.test(url)) && !DIRECT_FILE_EXT.test(url);
}

function isMagnetOrTorrent(url) {
  return /^magnet:/i.test(url) || /\.torrent(\?|$)/i.test(url);
}

// ── Setup Context Menus on Install ──
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'kelex-download-link',
    title: '⬇️ Download with Kelex',
    contexts: ['link', 'image', 'video', 'audio', 'selection'],
  });

  chrome.contextMenus.create({
    id: 'kelex-download-page',
    title: '⚡ Download Current Page / Video with Kelex',
    contexts: ['page'],
  });

  checkBackendStatus();
});

// Tracks backend reachability so per-tab sniffer badges can fall back to ON/OFF
let backendReachable = false;

// Periodically check if Kelex backend is running
setInterval(checkBackendStatus, 10000);
checkBackendStatus();

async function checkBackendStatus() {
  try {
    const res = await fetch(`${KELEX_API}/health`, { signal: AbortSignal.timeout(1500) });
    if (res.ok) {
      backendReachable = true;
      chrome.action.setBadgeText({ text: 'ON' });
      chrome.action.setBadgeBackgroundColor({ color: '#0A84FF' });
    } else {
      backendReachable = false;
      chrome.action.setBadgeText({ text: 'OFF' });
      chrome.action.setBadgeBackgroundColor({ color: '#666666' });
    }
  } catch {
    backendReachable = false;
    chrome.action.setBadgeText({ text: 'OFF' });
    chrome.action.setBadgeBackgroundColor({ color: '#FF3B30' });
  }
}

// ── Handle Context Menu Clicks ──
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  let targetUrl = info.linkUrl || info.srcUrl || info.selectionText || info.pageUrl || tab?.url;
  if (!targetUrl) return;

  targetUrl = targetUrl.trim();
  if (targetUrl.startsWith('javascript:')) return;

  await sendDownloadToKelex(targetUrl, tab);
});

// ── Extract cookies from the browser for the target domain ──
async function extractCookiesForUrl(url) {
  try {
    const hostname = new URL(url).hostname;
    // Get cookies for the exact domain and parent domain
    const parts = hostname.split('.');
    const domains = [hostname];
    if (parts.length > 2) {
      domains.push(parts.slice(-2).join('.')); // e.g. "eporner.com" from "www.eporner.com"
    }

    let allCookies = [];
    for (const domain of domains) {
      const cookies = await chrome.cookies.getAll({ domain });
      if (cookies && cookies.length > 0) {
        allCookies.push(...cookies);
      }
    }

    // De-duplicate by name
    const seen = new Set();
    const unique = [];
    for (const c of allCookies) {
      if (!seen.has(c.name)) {
        seen.add(c.name);
        unique.push(c);
      }
    }

    if (unique.length === 0) return null;

    // Return as "name=value; name2=value2" string for Cookie header
    return unique.map(c => `${c.name}=${c.value}`).join('; ');
  } catch (err) {
    console.warn('Failed to extract cookies:', err);
    return null;
  }
}

// ── Send download to Kelex backend ──
async function sendDownloadToKelex(url, tab) {
  try {
    // Always extract cookies for video sites (they almost always need auth cookies)
    let cookiesStr = null;
    const isVideo = isVideoSiteUrl(url);
    const isMagnet = isMagnetOrTorrent(url);

    // For video sites, always forward cookies (most need them for age-gated or premium content)
    if (isVideo || (tab && tab.url)) {
      cookiesStr = await extractCookiesForUrl(url);
    }

    // Determine the right endpoint and payload
    if (isMagnet) {
      // Magnet link or .torrent URL
      const res = await fetch(`${KELEX_API}/api/v1/torrents/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ magnet: url }),
      });

      if (res.ok) {
        const data = await res.json();
        showNotification('✓ Torrent Added to Kelex', `ID: ${data.id || 'Queued'}\n${data.filename || url}`);
      } else {
        const text = await res.text();
        showNotification('✕ Kelex Error', `Failed: ${text.slice(0, 60)}`);
      }
      return;
    }

    // For video sites OR YouTube — route to /api/v1/downloads with type: 'youtube'
    // The backend's smart URL detection will handle it via yt-dlp
    const body = {
      url,
      type: isVideo ? 'youtube' : undefined,
      cookiesFromBrowser: cookiesStr || undefined,
    };

    const res = await fetch(`${KELEX_API}/api/v1/downloads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (res.ok) {
      const data = await res.json();
      const typeLabel = isVideo ? '🎬 Video' : '📥 File';
      showNotification(`✓ ${typeLabel} Added to Kelex`, `ID: ${data.id || 'Queued'}\n${data.filename || url}`);
    } else {
      const text = await res.text();
      showNotification('✕ Kelex Error', `Failed: ${text.slice(0, 60)}`);
    }
  } catch (err) {
    showNotification('✕ Cannot Reach Kelex', 'Make sure Kelex backend is running on http://127.0.0.1:3001');
  }
}

function showNotification(title, message) {
  if (chrome.notifications) {
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title,
      message,
    });
  }
}

// ── Media Sniffer ──
const MEDIA_EXT_RE = /\.(mp4|webm|mkv|mov|m4v|mp3|m4a|ogg|opus|flac|wav|m3u8|mpd|ts)(\?|#|$)/i;
const AUDIO_EXT_RE = /\.(mp3|m4a|ogg|opus|flac|wav)(\?|#|$)/i;
const STREAM_EXT_RE = /\.(m3u8|mpd)(\?|#|$)/i;
const MIN_MEDIA_SIZE = 100 * 1024; // skip tiny range requests under ~100KB
const MAX_ENTRIES_PER_TAB = 50;
const SNIFF_STORAGE_KEY = 'sniffedMedia';

// tabId -> [entry, ...] (most recent first). Entry:
// { url, type, kind, size, filename, tabTitle, timestamp }
const sniffedMedia = new Map();

// Restore from session storage so a service-worker restart keeps entries
const sniffReady = new Promise((resolve) => {
  try {
    if (!chrome.storage?.session) { resolve(); return; }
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
  const h = headers.find(x => x.name.toLowerCase() === lower);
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
    try { return decodeURIComponent(raw); } catch { return raw; }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(disposition);
  return plain ? plain[1].trim() : null;
}

function filenameFromUrl(url) {
  try {
    const base = new URL(url).pathname.split('/').filter(Boolean).pop();
    if (!base) return 'media';
    try { return decodeURIComponent(base); } catch { return base; }
  } catch {
    return 'media';
  }
}

function updateTabBadge(tabId) {
  const count = sniffedMedia.get(tabId)?.length || 0;
  if (count > 0) {
    // Media count overrides the global ON badge for this tab
    chrome.action.setBadgeText({ tabId, text: String(count) });
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#AF52DE' });
  } else {
    chrome.action.setBadgeText({ tabId, text: backendReachable ? 'ON' : 'OFF' });
    chrome.action.setBadgeBackgroundColor({ tabId, color: backendReachable ? '#0A84FF' : '#FF3B30' });
  }
}

function handleSniffedResponse(details) {
  const { tabId, url, responseHeaders } = details;

  // Skip extension-internal requests and the Kelex backend itself
  if (tabId < 0) return;
  if (url.startsWith('chrome-extension://')) return;
  if ((details.initiator || '').startsWith('chrome-extension://')) return;
  try {
    const u = new URL(url);
    if ((u.hostname === '127.0.0.1' || u.hostname === 'localhost') && u.port === '3001') return;
  } catch {
    return;
  }

  const contentType = (getHeader(responseHeaders, 'content-type') || '').split(';')[0].trim();
  const kind = classifyMedia(url, contentType);
  if (!kind) return;

  // Skip tiny range requests when the size is known
  const lenHeader = getHeader(responseHeaders, 'content-length');
  let size = null;
  if (lenHeader) {
    const parsed = parseInt(lenHeader, 10);
    if (!Number.isNaN(parsed)) {
      if (parsed < MIN_MEDIA_SIZE) return;
      size = parsed;
    }
  }

  let entries = sniffedMedia.get(tabId);
  if (!entries) {
    entries = [];
    sniffedMedia.set(tabId, entries);
  }
  if (entries.some(e => e.url === url)) return; // duplicate for this tab

  const entry = {
    url,
    type: contentType || '',
    kind,
    size,
    filename: filenameFromDisposition(getHeader(responseHeaders, 'content-disposition')) || filenameFromUrl(url),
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
    try {
      handleSniffedResponse(details);
    } catch (err) {
      console.warn('Media sniffer error:', err);
    }
  },
  { urls: ['<all_urls>'], types: ['main_frame', 'sub_frame', 'xmlhttprequest', 'media', 'other'] }
);

// Clear a tab's sniffed entries on main-frame navigation
chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId !== 0) return;
  if (sniffedMedia.delete(details.tabId)) {
    persistSniffedMedia();
    updateTabBadge(details.tabId);
  }
});

// Clear entries when a tab is closed
chrome.tabs.onRemoved.addListener((tabId) => {
  if (sniffedMedia.delete(tabId)) persistSniffedMedia();
});

// ── Listen for messages from popup.js ──
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'sendDownload') {
    sendDownloadToKelex(request.url, request.tab).then(() => {
      sendResponse({ success: true });
    }).catch(err => {
      sendResponse({ success: false, error: err.message });
    });
    return true; // Keep channel open for async response
  }

  if (request.action === 'getSniffedMedia') {
    sniffReady.then(() => {
      const entries = sniffedMedia.get(request.tabId) || [];
      sendResponse({ success: true, entries });
    });
    return true; // Keep channel open for async response
  }
});

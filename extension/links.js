// Shared by the popup, the service worker, and the isolated player controls.
function youtubeWatchUrl(link) {
  try {
    const u = new URL(link);
    if (!['https:', 'http:'].includes(u.protocol)) return null;
    let id;
    if (u.hostname === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (/(^|\.)(youtube\.com|youtube-nocookie\.com)$/i.test(u.hostname)) {
      id =
        u.pathname === '/watch'
          ? u.searchParams.get('v')
          : /^\/(?:shorts|live|embed)\/([^/]+)/.exec(u.pathname)?.[1];
    }
    return id && /^[\w-]{11}$/.test(id) ? 'https://www.youtube.com/watch?v=' + id : null;
  } catch {
    return null;
  }
}

/** The web, media and magnet links in pasted or selected text, in order and without repeats. */
function linksIn(text) {
  const found = [];
  for (const word of String(text || '').split(/\s+/)) {
    let candidate = word.replace(/^[<("'[]+/, '').replace(/[>"'\],;.]+$/, '');
    // A closing bracket belongs to the link only when the link opened one, as in /wiki/Foo_(bar).
    while (candidate.endsWith(')') && candidate.split(')').length > candidate.split('(').length)
      candidate = candidate.slice(0, -1).replace(/[>"'\],;.]+$/, '');
    try {
      const url = new URL(candidate);
      if (['http:', 'https:', 'magnet:'].includes(url.protocol) && !found.includes(url.href)) found.push(url.href);
    } catch {
      /* Not a link. */
    }
  }
  return found;
}

function fileLink(link) {
  try {
    return /\.(?:zip|rar|7z|tar|gz|bz2|xz|zst|iso|bin|dmg|pkg|exe|msi|apk|deb|rpm|pdf|epub|docx?|xlsx?|pptx?|csv|txt|jpe?g|png|webp|mp[34]|webm|mkv|m4[av]|wav|flac|mov|ogg|opus|aac|avi|torrent)$/i.test(
      new URL(link).pathname,
    );
  } catch {
    return false;
  }
}

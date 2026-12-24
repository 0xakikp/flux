// New download, apart from React: how pasted text reads as links, and how a source's length is
// written. Pure, so the Node tests can load it.

export type LinkKind = 'web' | 'magnet' | 'torrent' | 'invalid';

export interface LinkLine {
  text: string;
  kind: LinkKind;
  /** What the link names: the file at the end of its path, a magnet's display name, or its host. */
  name: string;
  host: string;
}

/** The links New download would send, one per whitespace-separated word, as the engine takes them. */
export function readLinks(text: string): LinkLine[] {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((line) => {
      let url: URL;
      try {
        url = new URL(line);
      } catch {
        return { text: line, kind: 'invalid', name: line, host: '' };
      }
      if (url.protocol === 'magnet:') {
        const named = url.searchParams.get('dn');
        return { text: line, kind: 'magnet', name: named || 'Magnet link', host: '' };
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return { text: line, kind: 'invalid', name: line, host: '' };
      const last = url.pathname.split('/').filter(Boolean).at(-1) ?? '';
      let name = last;
      try {
        name = decodeURIComponent(last);
      } catch {
        /* keep it as written */
      }
      return { text: line, kind: /\.torrent$/i.test(url.pathname) ? 'torrent' : 'web', name: name || url.hostname, host: url.hostname };
    });
}

/** A source's length as New download shows it: 0:42, 12:05, 75:00. */
export function clockLength(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

/**
 * How a torrent added in New download connects. BitTorrent cannot go through Tor: its peer and
 * tracker traffic always leaves directly, and peers and trackers see the public IP address. With
 * Tor off for new downloads that is how every torrent runs. With Tor on, FLUX adds a torrent only
 * after the person chooses a direct connection for that one torrent and then confirms it; the Tor
 * setting itself never changes, and the engine is never left to decide.
 */
export interface TorrentRoute {
  /** Tor is on for new downloads, so this torrent needs a decision of its own. */
  needsChoice: boolean;
  /** Adding waits for that decision. */
  blocked: boolean;
  /** Add asks for confirmation before anything is sent. */
  confirmFirst: boolean;
  /** What the engine is sent: false only after a confirmed direct choice; otherwise its default. */
  useTor: false | undefined;
}

export function torrentRoute(o: { torrent: boolean; torDefault: boolean; direct: boolean; confirmed: boolean }): TorrentRoute {
  const needsChoice = o.torrent && o.torDefault;
  return {
    needsChoice,
    blocked: needsChoice && !o.direct,
    confirmFirst: needsChoice && o.direct && !o.confirmed,
    useTor: needsChoice && o.direct && o.confirmed ? false : undefined,
  };
}

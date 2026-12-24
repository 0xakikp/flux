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

// FLUX Capture on the window: what a drop onto Downloads offers. Links open New download filled
// in and a .torrent file opens it ready to import; nothing starts until the person confirms.
// Pure, so the Node tests can load it.

const linkPattern = /(?:https?:\/\/|magnet:\?)[^\s<>"'`]+/gi;

/** Cuts punctuation that ends a sentence rather than the link, and a closing bracket with no opening one. */
function trim(link: string) {
  let end = link.replace(/[.,;:!?]+$/, '');
  while (/[)\]]$/.test(end)) {
    const close = end.at(-1)!;
    const open = close === ')' ? '(' : '[';
    if (end.split(open).length >= end.split(close).length) break;
    end = end.slice(0, -1).replace(/[.,;:!?]+$/, '');
  }
  return end;
}

/** HTTP, HTTPS and magnet links in a dropped URI list (preferred) or text, in order, without repeats. */
export function droppedLinks(uriList: string, text: string): string[] {
  const listed = uriList
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  const source = listed.length ? listed.join('\n') : text;
  const links = (source.match(linkPattern) ?? []).map(trim).filter((link) => URL.canParse(link));
  return [...new Set(links)];
}

export const isTorrentFile = (name: string) => /\.torrent$/i.test(name);

/** Whether a drag carries something Downloads can take, judged by its types alone. */
export const offersCapture = (types: readonly string[]) =>
  types.includes('Files') || types.includes('text/uri-list') || types.includes('text/plain');

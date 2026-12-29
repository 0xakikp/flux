// The torrent search asks a public index (apibay.org) for magnet links. The request takes the
// route the caller chose or, when it does not say, the Tor default for new downloads, and is
// refused (RouteError) rather than sent directly when that route cannot be used.
import { FetchError, routedFetch, type FetchRoute } from './routed-fetch.js';

export interface TorrentSearchResult {
  title: string;
  magnet: string;
  size: string;
  seeds: number;
  leechers: number;
  category: string;
}

// The index answers a few hundred kilobytes at most; the limits hold on every route.
const SEARCH_MAX_BYTES = 4 * 1024 * 1024;
const SEARCH_TIMEOUT_MS = 20_000;
const SEARCH_MAX_REDIRECTS = 5;
/** The index's address. Only tests that import this module change it, to a local fixture. */
export const searchIndex = { url: 'https://apibay.org/q.php' };

/**
 * Searches the public index. Throws RouteError if `route` cannot be used and FetchError if the
 * index cannot be reached or answers with an error; an empty list means no results.
 */
export async function searchPublicTorrents(query: string, route?: FetchRoute): Promise<TorrentSearchResult[]> {
  const res = await routedFetch(searchIndex.url + '?q=' + encodeURIComponent(query), {
    route,
    timeoutMs: SEARCH_TIMEOUT_MS,
    maxBytes: SEARCH_MAX_BYTES,
    maxRedirects: SEARCH_MAX_REDIRECTS,
    headers: { Accept: 'application/json' },
    what: 'The torrent search',
    // FLUX's own request: it and its redirects reach only the internet (utils/destinations.ts).
    destinations: { private: false },
  });
  if (res.status < 200 || res.status >= 300) throw new FetchError('The torrent search answered HTTP ' + res.status + '.');
  let data: any[];
  try {
    data = JSON.parse(res.body.toString('utf8'));
  } catch {
    throw new FetchError('The torrent search did not answer with results.');
  }
  if (!Array.isArray(data) || data.length === 0 || data[0]?.id === '0') return [];
  return data
    .filter((item) => typeof item?.info_hash === 'string' && /^[0-9a-f]{40}$/i.test(item.info_hash))
    .slice(0, 15)
    .map((item) => {
      const name = String(item.name ?? '');
      const bytes = Number(item.size) || 0;
      return {
        title: name,
        magnet: `magnet:?xt=urn:btih:${item.info_hash}&dn=${encodeURIComponent(name)}`,
        size: (bytes / (1024 * 1024)).toFixed(1) + ' MB',
        seeds: Number(item.seeders) || 0,
        leechers: Number(item.leechers) || 0,
        category: 'Torrent',
      };
    });
}

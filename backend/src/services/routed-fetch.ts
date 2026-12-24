// HTTP GET for the engine's own requests (RSS feed checks, the torrent search, extractor updates),
// through the route the routing policy chose (DownloadManager.lookupRoute). Node's fetch has no proxy
// support without another package, so a routed request goes through curl, which FLUX already
// needs: socks5h (Tor: names are resolved by Tor, never on this machine), SOCKS5, SOCKS4 and HTTP
// or HTTPS proxies, with or without a login.
//
// Nothing about the request is on curl's command line, which any account on the Mac can read with
// `ps`: the address (a feed URL can carry a passkey), the proxy and its login all go to curl on
// standard input (`--config -`). A request without a route is curl too, so it honours the
// environment's proxy variables exactly as transfers do; Node's fetch is used only when curl is
// missing and no route is required. The limits hold on every path: a total time limit, a redirect
// limit (http and https only, through the same route), and a size limit on the decoded body.
import { spawnTool, stopTool } from '../utils/children.js';
import { findSystemBinary } from '../utils/dependencies.js';
import { redactText, withLogin, ProxyAddressError } from '../utils/redact.js';
import { curlProxyOptions, curlQuote, routeProxy, type ToolProxy } from './tool-options.js';

export interface FetchRoute {
  /** The proxy URL, login included. Kept in memory and handed to curl on standard input only. */
  proxy: string;
  /** How messages name the route: "Tor" or "the proxy". */
  label: string;
  /** The setting that asked for the route, for messages. */
  setting: string;
  /** Where the proxy's address is set, for messages (FLUX_TOR_PROXY for Tor). */
  address?: string;
}

export interface RoutedFetchOptions {
  route?: FetchRoute;
  timeoutMs: number;
  maxBytes: number;
  maxRedirects: number;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** What is being fetched, for messages: "The feed", "The torrent search". */
  what: string;
}

export interface RoutedResponse {
  status: number;
  /** Where the last redirect led. */
  url: string;
  body: Buffer;
}

/** Where curl is found. Only tests replace `find`, to check what happens without curl. */
export const curlBinary = { find: (): string | null => findSystemBinary('curl') };

/** A tool's proxy (a transfer's route, or the gate with its one-transfer login) as a FetchRoute. */
export function toolRoute(p: ToolProxy, label: string, setting: string): FetchRoute {
  const login = p.user !== undefined ? { user: p.user, pass: p.pass ?? '' } : undefined;
  return { proxy: withLogin(p.url, login), label, setting };
}

/** A request that cannot go through its route. It is refused; FLUX never connects directly instead. */
export class RouteError extends Error {
  readonly status = 409;
}

/** The request went out but failed: the source, the proxy or Tor could not be reached, or refused. */
export class FetchError extends Error {
  readonly status = 502;
}

const CONTROL = /[\x00-\x1f\x7f]/;
const SCHEMES = /^(https?|socks4a?|socks5h?):$/;

/** curl options for a route, for its standard input. Throws RouteError if curl cannot use it. */
export function curlRouteConfig(route: FetchRoute): string[] {
  const where = route.address ?? route.setting;
  let proxy: ToolProxy;
  try {
    proxy = routeProxy(route.proxy);
  } catch (err) {
    throw new RouteError(
      (err instanceof ProxyAddressError ? err.message : 'The proxy address is not valid.') +
        ' Check ' + where + '. FLUX did not connect directly instead.',
    );
  }
  const scheme = new URL(proxy.url).protocol;
  if (!SCHEMES.test(scheme))
    throw new RouteError(
      'curl cannot use the ' + scheme.replace(':', '') + ' proxy that ' + where +
        ' sets. FLUX did not connect directly instead. Use socks5h://, socks5://, http:// or https://.',
    );
  try {
    return curlProxyOptions(proxy);
  } catch (err) {
    throw new RouteError((err as Error).message + ' Check ' + where + '. FLUX did not connect directly instead.');
  }
}

// curl exit codes for a proxy that could not be reached or refused the request.
const PROXY_FAILURES = new Set([5, 7, 97]);

function curlRequest(url: string, o: RoutedFetchOptions, curl: string): Promise<RoutedResponse> {
  const lines = [
    'url = ' + curlQuote(url),
    // Brackets and braces in an address are characters, not curl's URL patterns.
    'globoff',
    'silent',
    'show-error',
    'location',
    'max-redirs = ' + Math.max(0, Math.floor(o.maxRedirects)),
    'proto = "=http,https"',
    'proto-redir = "=http,https"',
    'max-time = ' + (o.timeoutMs / 1000).toFixed(1),
    'max-filesize = ' + o.maxBytes,
    'compressed',
    // The status and final address go to standard error, after curl's own messages.
    'write-out = "%{stderr}\\nFLUX_RESULT %{http_code} %{url_effective}\\n"',
    ...Object.entries(o.headers ?? {}).map(([name, value]) => 'header = ' + curlQuote(name + ': ' + value)),
    ...(o.route ? curlRouteConfig(o.route) : []),
    '',
  ];
  return new Promise((resolve, reject) => {
    const child = spawnTool(curl, ['-q', '--config', '-'], { input: lines.join('\n') });
    const chunks: Buffer[] = [];
    let size = 0;
    let stderr = '';
    let failure: Error | undefined;
    const stop = (err: Error) => {
      failure ??= err;
      stopTool(child, 'SIGKILL');
    };
    const timer = setTimeout(() => stop(new FetchError(o.what + ' did not answer within ' + Math.round(o.timeoutMs / 1000) + ' seconds.')), o.timeoutMs + 2000);
    const onAbort = () => stop(new Error('Cancelled'));
    o.signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > o.maxBytes) return stop(new FetchError(o.what + ' is larger than ' + Math.round(o.maxBytes / 1048576) + ' MB.'));
      chunks.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 65536) stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      failure ??= err;
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', onAbort);
      if (failure) return reject(failure);
      const result = /FLUX_RESULT (\d{3}) (\S*)\s*$/.exec(stderr);
      const message = stderr.replace(/\n?FLUX_RESULT .*$/s, '').trim().split('\n').pop() || '';
      if (code !== 0) {
        const why = code === 63 ? o.what + ' is larger than ' + Math.round(o.maxBytes / 1048576) + ' MB.' : redactText(message) || 'curl exited with code ' + code + '.';
        if (!o.route) return reject(new FetchError(o.what + ' could not be fetched: ' + why));
        const hint = PROXY_FAILURES.has(code ?? 0)
          ? ' Check that ' + (o.route.label === 'Tor' ? 'Tor is running' : 'the proxy is running') + '. FLUX did not connect directly instead.'
          : '';
        return reject(new FetchError(o.what + ' could not be fetched through ' + o.route.label + ': ' + why + hint));
      }
      resolve({ status: Number(result?.[1]) || 0, url: result?.[2] || url, body: Buffer.concat(chunks) });
    });
  });
}

/** Without curl and without a route only: Node's fetch, with the same limits. */
async function directRequest(url: string, o: RoutedFetchOptions): Promise<RoutedResponse> {
  const signal = AbortSignal.any([AbortSignal.timeout(o.timeoutMs), ...(o.signal ? [o.signal] : [])]);
  let current = url;
  for (let hop = 0; ; hop++) {
    let res: Response;
    try {
      res = await fetch(current, { signal, redirect: 'manual', headers: o.headers });
    } catch (err) {
      throw new FetchError(o.what + ' could not be fetched: ' + redactText((err as Error).cause ? String(((err as Error).cause as Error).message) : (err as Error).message));
    }
    const next = res.status >= 300 && res.status < 400 && res.headers.get('location');
    if (next) {
      await res.body?.cancel();
      if (hop >= o.maxRedirects) throw new FetchError(o.what + ' redirected more than ' + o.maxRedirects + ' times.');
      current = new URL(next, current).toString();
      if (!/^https?:/i.test(current)) throw new FetchError(o.what + ' redirected to an address that is not http or https.');
      continue;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res.body ?? []) {
      size += (chunk as Uint8Array).length;
      if (size > o.maxBytes) {
        await res.body?.cancel().catch(() => undefined);
        throw new FetchError(o.what + ' is larger than ' + Math.round(o.maxBytes / 1048576) + ' MB.');
      }
      chunks.push(Buffer.from(chunk as Uint8Array));
    }
    return { status: res.status, url: current, body: Buffer.concat(chunks) };
  }
}

/**
 * GET `url` through `o.route` (or without a route). Throws RouteError, before anything is sent, if
 * the route cannot be used, and FetchError if the request fails. Never falls back to a direct
 * connection when a route is given.
 */
export async function routedFetch(url: string, o: RoutedFetchOptions): Promise<RoutedResponse> {
  if (CONTROL.test(url) || !/^https?:\/\//i.test(url)) throw new FetchError(o.what + ' address must be an http or https URL.');
  const curl = curlBinary.find();
  if (!curl) {
    if (o.route)
      throw new RouteError(
        o.what + ' must go through ' + o.route.label + ' (' + o.route.setting + '), and FLUX needs curl for that. ' +
          'curl was not found, so FLUX did not connect directly instead. Install curl, or turn the route off.',
      );
    return directRequest(url, o);
  }
  return curlRequest(url, o, curl);
}

// How each tool is told which proxy to use and with which login, without the login ever being on
// a command line or in a file (docs/NETWORK_PRIVACY.md). The options below are written to the
// tool's standard input (utils/children.ts):
//
// - curl:   `curl -q --config -`, curl's own configuration syntax;
// - aria2c: `aria2c --input-file=-`, the address on the first line and its options below it;
// - yt-dlp: `yt-dlp --config-locations -`, options parsed like a shell command line.
//
// The proxy is either the transfer's own route or, for media, the engine's loopback gate
// (services/bandwidth.ts), whose one-transfer login is then the only login the tools see.
import { splitProxy, withLogin } from '../utils/redact.js';
import type { GateLease } from './bandwidth.js';

export interface ToolProxy {
  /** The proxy address, without a login. */
  url: string;
  user?: string;
  pass?: string;
  /** Tunnel plain HTTP too (CONNECT). Set for the gate unless the route behind it is an HTTP proxy. */
  tunnel?: boolean;
  /** This is the engine's loopback gate, not the route itself. */
  gate?: boolean;
}

/** A route URL (login included) as the tools take it. Throws ProxyAddressError if it is not a URL. */
export function routeProxy(route: string): ToolProxy {
  const { address, login } = splitProxy(route);
  return { url: address, user: login?.user, pass: login?.pass };
}

/** The gate, for one transfer. */
export function leaseProxy(lease: GateLease): ToolProxy {
  return { url: lease.proxy, user: lease.user, pass: lease.pass, tunnel: lease.tunnel, gate: true };
}

const CONTROL = /[\x00-\x1f\x7f]/;
function checked(...values: (string | undefined)[]) {
  for (const value of values)
    if (value && CONTROL.test(value)) throw new Error('The proxy settings contain control characters, which FLUX cannot pass to its tools.');
}

/** curl's configuration syntax: double quotes, with backslash escapes for \ and ". */
export const curlQuote = (value: string) => '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
/** yt-dlp reads its configuration like a POSIX shell. */
export const shellQuote = (value: string) => "'" + value.replace(/'/g, `'"'"'`) + "'";

/** Lines for `curl --config -`. */
export function curlProxyOptions(p: ToolProxy): string[] {
  checked(p.url, p.user, p.pass);
  return [
    'proxy = ' + curlQuote(p.url),
    ...(p.user !== undefined ? ['proxy-user = ' + curlQuote(p.user + ':' + (p.pass ?? ''))] : []),
    ...(p.tunnel ? ['proxytunnel'] : []),
    // NO_PROXY in the environment must not send any request around the route.
    'noproxy = ""',
  ];
}

/** Option lines for one address in `aria2c --input-file=-` (each is indented when written). */
export function aria2ProxyOptions(p: ToolProxy): string[] {
  checked(p.url, p.user, p.pass);
  return [
    // all-proxy covers ftp:// too, where a source can redirect a transfer.
    'all-proxy=' + p.url,
    ...(p.user !== undefined ? ['all-proxy-user=' + p.user, 'all-proxy-passwd=' + (p.pass ?? '')] : []),
    // CONNECT for plain HTTP too through the gate, unless the route behind it is an HTTP proxy:
    // those often allow CONNECT only to port 443, so plain HTTP goes to it as a proxy request.
    'proxy-method=' + (p.tunnel ? 'tunnel' : 'get'),
  ];
}

/** Lines for `yt-dlp --config-locations -`. yt-dlp takes the login inside the proxy URL. */
export function ytdlpProxyOptions(p: ToolProxy): string[] {
  checked(p.url, p.user, p.pass);
  const login = p.user !== undefined ? { user: p.user, pass: p.pass ?? '' } : undefined;
  return ['--proxy ' + shellQuote(withLogin(p.url, login))];
}

/** Lines for `yt-dlp --config-locations -` with a site login. */
export function ytdlpLoginOptions(username: string, password: string): string[] {
  return ['--username ' + shellQuote(username), '--password ' + shellQuote(password)];
}

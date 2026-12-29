// Proxy logins and the gate's per-transfer logins must never leave the engine in a log line, an
// error message, an API answer or a WebSocket message (docs/NETWORK_PRIVACY.md). The engine keeps
// a proxy's address and its login apart from the moment a proxy URL arrives (splitProxy); this
// module is the second line: every log line, job log, stored error and error reply passes through
// redactText(), which removes logins written into URLs, the gate's login format, Basic
// credentials, and any secret the engine registered while it is in use.

/** What a redacted secret is replaced with. */
export const HIDDEN = '***';

// scheme://user[:password]@ — the login part of a URL, up to the @ before the host.
const URL_LOGIN = /\b([a-z][a-z0-9+.-]{1,15}):\/\/[^\s/?#@"'<>\\]+@/gi;
// The gate's logins (services/bandwidth.ts): flux-<18 hex>:<48 hex>, as yt-dlp or FFmpeg might echo them.
const GATE_LOGIN = /\bflux-[0-9a-f]{18}:[0-9a-f]{48}\b/g;
// A Basic login sent to a proxy or a server.
const BASIC = /\b((?:proxy-)?authorization\s*[:=]\s*["']?basic\s+)[A-Za-z0-9+/=]{4,}/gi;
// Where a header name starts: the start of the text, after a character that is not part of a name,
// or after an escaped line break ("\r\n" written out, as in FFmpeg's -headers list).
const NAME_START = String.raw`(?<=^|[^\w-]|\\[rn])`;
// Any other credential in an Authorization or Proxy-Authorization header (Bearer, token, Digest,
// or a bare value), as a header line, a JSON field or an option ("Authorization: Bearer x",
// {"Authorization": "Bearer x"}). The value runs to the end of the line, a quote or a backslash;
// the scheme's name stays. A value already hidden ("Basic ***") is left as it is.
const AUTHORIZATION = new RegExp(
  NAME_START +
    String.raw`((?:proxy-)?authorization["']?\s*[:=]\s*["']?\s*(?:[a-z][a-z0-9-]*\s+(?=[^\s*"'\\]))?)` +
    String.raw`(?!\*\*\*|[a-z][a-z0-9-]*\s+\*\*\*)[^\s"'\\][^\r\n"'\\]*`,
  'gi',
);
// Cookie and Set-Cookie headers carry a site's session: their whole value goes.
const COOKIE = new RegExp(NAME_START + String.raw`((?:set-)?cookie["']?\s*:\s*["']?)(?!\*\*\*)[^\r\n"'\\]+`, 'gi');
// FFmpeg's -cookies option, as yt-dlp builds it and prints it in its debug output.
const COOKIES_OPTION = /(-cookies\s+["']?)(?!\*\*\*)[^\r\n"'\\]+/g;

/** Secrets in use (proxy passwords, gate passwords), with how many holders registered each. */
const secrets = new Map<string, number>();
// Shorter values are only removed where they appear as a URL login: replacing every "pass" in a
// log would make it unreadable and protect nothing.
const MIN_SECRET = 6;

function variants(value: string) {
  const out = new Set([value]);
  try {
    out.add(encodeURIComponent(value));
  } catch {
    /* lone surrogate: keep the raw value only */
  }
  return [...out].filter((v) => v.length >= MIN_SECRET);
}

/** Registers a secret so redactText() removes it wherever it appears. Returns its release. */
export function rememberSecret(value: string | undefined): () => void {
  if (!value) return () => undefined;
  const keys = variants(value);
  for (const key of keys) secrets.set(key, (secrets.get(key) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const key of keys) {
      const left = (secrets.get(key) ?? 1) - 1;
      if (left > 0) secrets.set(key, left);
      else secrets.delete(key);
    }
  };
}

/** Registers a login: its password, and the Basic form of user:password a tool might print. */
export function rememberLogin(user: string | undefined, pass: string | undefined): () => void {
  if (!pass) return () => undefined;
  const releases = [
    rememberSecret(pass),
    rememberSecret(Buffer.from((user ?? '') + ':' + pass).toString('base64')),
  ];
  return () => releases.forEach((release) => release());
}

/** `text` without logins in URLs, gate logins, Basic credentials or registered secrets. */
export function redactText(text: string): string;
export function redactText(text: string | undefined): string | undefined;
export function redactText(text: string | undefined): string | undefined {
  if (!text) return text;
  let out = text
    .replace(URL_LOGIN, '$1://' + HIDDEN + '@')
    .replace(GATE_LOGIN, HIDDEN)
    .replace(BASIC, '$1' + HIDDEN)
    .replace(AUTHORIZATION, '$1' + HIDDEN)
    .replace(COOKIE, '$1' + HIDDEN)
    .replace(COOKIES_OPTION, '$1' + HIDDEN);
  if (secrets.size) {
    // Longest first, so a secret that contains another is removed whole.
    for (const secret of [...secrets.keys()].sort((a, b) => b.length - a.length))
      if (out.includes(secret)) out = out.split(secret).join(HIDDEN);
  }
  return out;
}

// A URL in free text: scheme, an optional login, host and path, then an optional query and fragment.
const URL_IN_TEXT = /\b([a-z][a-z0-9+.-]{1,15}:\/\/)(?:[^\s/?#@"'<>\\]*@)?([^\s/?#"'<>\\]*)([^\s?#"'<>\\]*)(\?[^\s#"'<>\\]*)?(#[^\s"'<>\\]*)?/gi;

/**
 * A job log line (tool output, the engine's own messages): redactText, and every URL in it without
 * its login, query string or fragment, where signed links, passkeys and tokens travel. The scheme,
 * host and path stay, so the log still says what was fetched.
 */
export function redactLogLine(text: string): string {
  return redactText(text).replace(URL_IN_TEXT, (_all, scheme: string, host: string, path: string, query?: string, fragment?: string) =>
    scheme + host + path + (query && query.length > 1 ? '?' + HIDDEN : query ?? '') + (fragment && fragment.length > 1 ? '#' + HIDDEN : fragment ?? ''),
  );
}

/** A URL for a log line: no login and no query string (feed passkeys, signed links). */
export function loggableUrl(url: string | undefined): string | undefined {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    parsed.username = '';
    parsed.password = '';
    const query = parsed.search ? '?' + HIDDEN : '';
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString() + query;
  } catch {
    return redactText(url.replace(/\?.*$/, '?' + HIDDEN));
  }
}

export interface ProxyLogin {
  user: string;
  pass: string;
}

/** Thrown for a proxy address FLUX cannot use. Its message never contains the address. */
export class ProxyAddressError extends Error {}

// Control characters would end a line in the option text handed to curl, aria2 or yt-dlp.
const CONTROL = /[\x00-\x1f\x7f]/;

/**
 * A proxy URL taken apart: the address without any login, and the login (decoded), if any.
 * Throws ProxyAddressError, whose message names no part of the URL, if it is not a URL.
 */
export function splitProxy(proxy: string): { address: string; login?: ProxyLogin } {
  let url: URL;
  try {
    url = new URL(proxy);
  } catch {
    throw new ProxyAddressError('The proxy address is not a valid URL, such as http://127.0.0.1:8080 or socks5h://127.0.0.1:9050.');
  }
  if (!url.hostname) throw new ProxyAddressError('The proxy address has no host.');
  let login: ProxyLogin | undefined;
  if (url.username || url.password) {
    let user: string, pass: string;
    try {
      user = decodeURIComponent(url.username);
      pass = decodeURIComponent(url.password);
    } catch {
      throw new ProxyAddressError('The proxy login is not correctly encoded.');
    }
    if (CONTROL.test(user) || CONTROL.test(pass))
      throw new ProxyAddressError('The proxy login contains control characters, which FLUX cannot pass to its tools.');
    login = { user, pass };
  }
  url.username = '';
  url.password = '';
  // Only scheme, host and port name a proxy; a path or query would only confuse the tools.
  const address = url.protocol + '//' + url.host;
  if (CONTROL.test(address)) throw new ProxyAddressError('The proxy address contains control characters.');
  return { address, login };
}

/** The proxy address without its login, for state, the API and logs. Undefined stays undefined. */
export function publicProxy(proxy: string | undefined): string | undefined {
  if (!proxy) return proxy;
  try {
    return splitProxy(proxy).address;
  } catch {
    return redactText(proxy);
  }
}

/** The address with a login written back in, for the gate, which reads it from memory only. */
export function withLogin(address: string, login: ProxyLogin | undefined): string {
  if (!login) return address;
  const url = new URL(address);
  url.username = encodeURIComponent(login.user);
  url.password = encodeURIComponent(login.pass);
  return url.protocol + '//' + url.username + (login.pass || url.password ? ':' + url.password : '') + '@' + url.host;
}

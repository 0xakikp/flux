// Who may talk to the engine. It binds to loopback, but a browser can still reach loopback on a
// web page's behalf: a cross-site request carries that page's Origin, and a DNS-rebinding page
// carries its own domain in Host. Both are refused here. Local programs that send neither header
// (the CLI, the desktop shell) are unaffected.

const loopbackNames = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/** True when the Host header names this machine's loopback interface. */
export function loopbackHost(host: string | undefined): boolean {
  if (!host) return false;
  const name = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.replace(/:\d+$/, '');
  return loopbackNames.has(name.toLowerCase());
}

export const isLoopbackAddress = (address: string) => loopbackNames.has(address) || address === '::ffff:127.0.0.1';

// The desktop app's WebView (macOS/Linux, Windows). The Vite dev server (`npm run app:dev`) is not
// trusted by default: any local page on Vite's usual port could otherwise use the engine's public
// routes and ask to pair. Debug builds of the app name it in FLUX_ALLOWED_ORIGINS
// (desktop/src-tauri/src/dev_profile.rs), and a hand-started engine needs it set the same way.
const appOrigins = new Set(['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost']);

/** FLUX_ALLOWED_ORIGINS: extra exact origins, comma separated (for example another dev server port). */
export function extraOrigins(value = process.env.FLUX_ALLOWED_ORIGINS): Set<string> {
  return new Set((value || '').split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean));
}

/** True for the app, the dev server, configured extras and browser extensions. */
export function trustedOrigin(origin: string, extra: Set<string>): boolean {
  if (appOrigins.has(origin) || extra.has(origin)) return true;
  // Unpacked extensions have path-derived ids, so the id cannot be pinned yet (see SECURITY_REVIEW F-16).
  return /^(chrome|moz)-extension:\/\/[a-z0-9-]+$/i.test(origin);
}

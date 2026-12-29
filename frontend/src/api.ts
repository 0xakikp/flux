import { demo, demoRequest } from './demo';
import { refusal } from './refusal';
// Resolves where the FLUX Engine API lives.
// Inside the Tauri app, the Rust side starts the backend sidecar, checks that it is ours, and
// reports its URL and token. Outside Tauri (`npm run dev` for UI work) both come from
// VITE_FLUX_API and VITE_FLUX_TOKEN; start that engine with the same FLUX_TOKEN.
let base = import.meta.env.VITE_FLUX_API || import.meta.env.VITE_KELEX_API || 'http://127.0.0.1:3001';
let token: string = import.meta.env.VITE_FLUX_TOKEN || '';
// <video>, <img> and WebSocket cannot send headers, so their URLs carry a short-lived ticket.
let ticket = '';
let ticketTimer: ReturnType<typeof setTimeout> | undefined;

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export const isMacDesktop = isTauri && navigator.platform.startsWith('Mac');

export async function initApi(): Promise<void> {
  if (demo !== null) return;
  if (isTauri) {
    const { invoke } = await import('@tauri-apps/api/core');
    ({ url: base, token } = await invoke<{ url: string; token: string }>('engine_connection'));
  }
  await refreshTicket();
}

async function refreshTicket() {
  clearTimeout(ticketTimer);
  const res = await fetch(base + '/api/v1/auth/ticket', { headers: authHeaders() });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'The engine refused this window. Restart FLUX.');
  ticket = data.ticket;
  // Renew well before expiry; URLs already on screen keep working until then.
  ticketTimer = setTimeout(() => void refreshTicket().catch(() => {}), Math.max(60_000, (data.expiresAt - Date.now()) / 2));
}

export const authHeaders = (): Record<string, string> => (token ? { Authorization: 'Bearer ' + token } : {});

export const apiUrl = (path: string) => `${base}${path}`;
/** For URLs the engine opens with a ticket: file streams, thumbnails and Media Studio frames. */
export const mediaUrl = (path: string) => `${base}${path}${path.includes('?') ? '&' : '?'}t=${encodeURIComponent(ticket)}`;
export const wsUrl = (path: string) => `${base.replace(/^http/, 'ws')}${path}?t=${encodeURIComponent(ticket)}`;

/** Reads either error envelope ({ error } or Fastify's { message }), and bodies that are not JSON. */
async function readResponse<T>(res: Response, fallback: string): Promise<T> {
  const text = await res.text();
  let data: { error?: string; message?: string; statusCode?: number } | undefined;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    /* an HTML error page or an empty body */
  }
  if (!res.ok) throw new Error(refusal(data) || res.statusText || fallback);
  if (data === undefined) throw new Error(fallback);
  return data as T;
}

// A request that hangs must not leave its controls disabled. Slow operations get longer.
function deadline(path: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(/^\/(downloads\/inspect|system\/extractor|convert|torrents\/import)/.test(path) ? 120_000 : 15_000);
  return signal && 'any' in AbortSignal ? AbortSignal.any([signal, timeout]) : (signal ?? timeout);
}

/** `useTor: false` is a confirmed direct choice for this torrent (New download asks for it while Tor is on). */
export async function importTorrent(file: File, useTor?: false): Promise<{ duplicate: boolean; download: {id:string} }> {
  const query = 'filename=' + encodeURIComponent(file.name) + (useTor === false ? '&useTor=false' : '');
  const response = await fetch(apiUrl('/api/v1/torrents/import?' + query), {
    method: 'POST', headers: { ...authHeaders(), 'Content-Type': 'application/x-bittorrent' }, body: file,
    signal: deadline('/torrents/import'),
  });
  return readResponse(response, 'Could not import this torrent.');
}

/** `/downloads/<id>[/<sub>]` with the id encoded. */
export const jobPath = (id: string, sub?: string) =>
  '/downloads/' + encodeURIComponent(id) + (sub ? '/' + sub : '');

export async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  if (demo !== null) return demoRequest<T>(path, method, body);
  let res: Response;
  try {
    res = await fetch(apiUrl('/api/v1' + path), {
      method,
      signal: deadline(path, signal),
      headers: body === undefined ? authHeaders() : { ...authHeaders(), 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    if ((err as Error).name === 'TimeoutError') throw new Error('The engine did not answer in time. Try again.');
    throw err;
  }
  return readResponse<T>(res, 'The engine could not complete this request.');
}

export async function reveal(path?: string) {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('reveal_download', { path: path || null });
}

/** Opens FLUX's repository in the browser (About › Source on GitHub). The macOS app only. */
export async function openRepository() {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('open_repository');
}

/** Opens a finished file with its default app. The shell refuses programs and scripts. */
export async function openFile(path: string) {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('open_download', { path });
}

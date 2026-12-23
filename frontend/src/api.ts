import { demo, demoRequest } from './demo';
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

export async function importTorrent(file: File): Promise<{ duplicate: boolean; download: {id:string} }> {
  const response = await fetch(apiUrl('/api/v1/torrents/import?filename=' + encodeURIComponent(file.name)), {
    method: 'POST', headers: { ...authHeaders(), 'Content-Type': 'application/x-bittorrent' }, body: file,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || data.message || 'Could not import this torrent.');
  return data;
}

export async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  if (demo !== null) return demoRequest<T>(path, method, body);
  const res = await fetch(apiUrl('/api/v1' + path), {
    method, signal,
    headers: body === undefined ? authHeaders() : { ...authHeaders(), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok)
    throw new Error(data.message || data.error || 'The engine could not complete this request.');
  return data as T;
}

export async function reveal(path?: string) {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('reveal_download', { path: path || null });
}

import { demo, demoRequest } from './demo';
// Resolves where the FLUX Engine API lives.
// Inside the Tauri app, the Rust side starts the backend sidecar and reports its URL.
// Outside Tauri (e.g. `npm run dev` for UI work) it falls back to the default local port.
let base = import.meta.env.VITE_FLUX_API || import.meta.env.VITE_KELEX_API || 'http://127.0.0.1:3001';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export const isMacDesktop = isTauri && navigator.platform.startsWith('Mac');

export async function initApi(): Promise<void> {
  if (!isTauri || demo !== null) return;
  const { invoke } = await import('@tauri-apps/api/core');
  base = await invoke<string>('backend_url');
}

export const apiUrl = (path: string) => `${base}${path}`;
export const wsUrl = (path: string) => `${base.replace(/^http/, 'ws')}${path}`;

export async function importTorrent(file: File): Promise<{ duplicate: boolean; download: {id:string} }> {
  const response = await fetch(apiUrl('/api/v1/torrents/import?filename=' + encodeURIComponent(file.name)), {
    method: 'POST', headers: { 'Content-Type': 'application/x-bittorrent' }, body: file,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || data.message || 'Could not import this torrent.');
  return data;
}

export async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  if (demo !== null) return demoRequest<T>(path, method, body);
  const res = await fetch(apiUrl('/api/v1' + path), {
    method, signal,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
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

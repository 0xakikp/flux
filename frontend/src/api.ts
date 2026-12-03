// Resolves where the Kelex backend API lives.
// Inside the Tauri app, the Rust side starts the backend sidecar and reports its URL.
// Outside Tauri (e.g. `npm run dev` for UI work) it falls back to the default local port.
let base = import.meta.env.VITE_KELEX_API || 'http://127.0.0.1:3001';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export async function initApi(): Promise<void> {
  if (!isTauri) return;
  const { invoke } = await import('@tauri-apps/api/core');
  base = await invoke<string>('backend_url');
}

export const apiUrl = (path: string) => `${base}${path}`;
export const wsUrl = (path: string) => `${base.replace(/^http/, 'ws')}${path}`;

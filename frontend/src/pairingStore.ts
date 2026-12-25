// What the engine last said about pairing (waiting requests, connected browsers), shared by
// "Connect a browser?", the extension's setup dialog and Settings › Browser (Pairing.tsx).
import { useEffect, useSyncExternalStore } from 'react';
import { request } from './api';
import { demo } from './demo';

export interface PairingRequest {
  id: string;
  name: string;
  origin: string;
  code: string;
  expiresAt: number;
}

export interface ConnectedClient {
  id: string;
  name: string;
  origin?: string;
  createdAt: string;
  lastSeen?: string;
}

export const pairingEvent = 'flux:pair-request';

interface PairingState {
  pending: PairingRequest[];
  clients: ConnectedClient[] | null;
  /** The engine answered the last GET /clients (null: not asked yet). */
  reachable: boolean | null;
  error: string;
  /** Places answering requests in place (the setup dialog); the prompt stays closed meanwhile. */
  inline: number;
}
let state: PairingState = { pending: [], clients: null, reachable: null, error: '', inline: 0 };
const listeners = new Set<() => void>();
function set(patch: Partial<PairingState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}
let started = false;
function start() {
  if (started) return;
  started = true;
  if (demo !== null) return set({ clients: [], reachable: true });
  window.addEventListener(pairingEvent, (event) => {
    const next = (event as CustomEvent<PairingRequest>).detail;
    set({ pending: [...state.pending.filter((p) => p.id !== next.id), next], reachable: true });
  });
  void refreshPairing();
}
/** Asks the engine for connected browsers and waiting requests. */
export async function refreshPairing() {
  if (demo !== null) return;
  try {
    const data = await request<{ clients: ConnectedClient[]; pending: PairingRequest[] }>('/clients');
    // Requests already shown stay until they are answered or dismissed, so an expired one can say so.
    const known = state.pending.filter((p) => !data.pending.some((q) => q.id === p.id) && p.expiresAt <= Date.now());
    set({ clients: data.clients, pending: [...data.pending, ...known], reachable: true, error: '' });
  } catch (err) {
    set({ reachable: false, error: (err as Error).message });
  }
}
/** Takes a request off the list: answered, or expired and dismissed. */
export const dismiss = (id: string) => set({ pending: state.pending.filter((p) => p.id !== id) });

export function usePairing() {
  return useSyncExternalStore(
    (listener) => {
      start();
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}
/** While mounted, requests are answered where it shows them, and the prompt stays closed. */
export function useInlinePairing() {
  useEffect(() => {
    set({ inline: state.inline + 1 });
    return () => set({ inline: state.inline - 1 });
  }, []);
}


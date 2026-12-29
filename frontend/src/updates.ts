// FLUX updates from GitHub Releases. The shell does the work (desktop/src-tauri/src/updates.rs):
// it installs only a package signed with FLUX's release key for the version it announces.
//
// - Only a build that carries the release key takes updates. Elsewhere `updatesSupported()` is
//   false and the app shows no update controls at all.
// - A check goes out when the person presses Check for updates, or once a day at launch after
//   they turned on automatic checks (off by default).
// - With "Use Tor for new downloads" on, the check and the download go through the engine's Tor
//   proxy. Without a proxy address, or before the engine's settings are known, nothing is sent:
//   a check is never made directly in their place.
import type { Config } from './downloads';

/** What a check found (updates.rs `Found`). */
export type FoundUpdate = { version: string; current: string; notes: string | null; date: string | null };

export type UpdateState =
  | { phase: 'idle' }
  | { phase: 'checking' }
  | { phase: 'current' }
  | { phase: 'found'; update: FoundUpdate }
  | { phase: 'installing'; update: FoundUpdate }
  | { phase: 'failed'; reason: string };

export type RouteConfig = Pick<Config, 'torDefault' | 'torProxy' | 'torProxyRequiresAuth'>;

export type UpdateRoute = { proxy: string | null } | { refused: string };

/** The route a check takes: the engine's Tor proxy under the Tor default, else direct. */
export function updateRoute(config: RouteConfig | null): UpdateRoute {
  if (typeof config?.torDefault !== 'boolean') return { refused: 'FLUX has not read its network settings yet, so it did not check for updates.' };
  if (!config.torDefault) return { proxy: null };
  if (config.torProxyRequiresAuth !== false)
    return { refused: 'FLUX could not establish an update route through Tor without its proxy login.' };
  if (!config.torProxy?.trim())
    return { refused: 'Use Tor for new downloads is on, and FLUX has no Tor proxy address, so it did not check for updates.' };
  return { proxy: config.torProxy };
}

/** One line for the state, as About shows it and a screen reader hears it. */
export function updateStatus(state: UpdateState, version: string): string {
  switch (state.phase) {
    case 'idle':
      return '';
    case 'checking':
      return 'Checking for updates…';
    case 'current':
      return `FLUX ${version} is the latest version.`;
    case 'found':
      return `FLUX ${state.update.version} is available.`;
    case 'installing':
      return `Downloading and checking FLUX ${state.update.version}…`;
    case 'failed':
      return state.reason;
  }
}

const AUTOMATIC = 'flux.updates.automatic';
const CHECKED = 'flux.updates.checked';
const DAY = 24 * 60 * 60 * 1000;
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Whether the person turned on automatic checks. Off unless they did. */
export const automaticChecks = (store: Store): boolean => store.getItem(AUTOMATIC) === '1';

export function setAutomaticChecks(store: Store, on: boolean) {
  if (on) store.setItem(AUTOMATIC, '1');
  else store.removeItem(AUTOMATIC);
}

/** Whether an automatic check is due: automatic checks are on, and none ran in the last day. */
export function checkDue(store: Store, now: number): boolean {
  if (!automaticChecks(store)) return false;
  const last = Number(store.getItem(CHECKED));
  // A missing, damaged or future time counts as never.
  return !(last > 0) || last > now || now - last >= DAY;
}

export const noteChecked = (store: Store, now: number) => store.setItem(CHECKED, String(now));

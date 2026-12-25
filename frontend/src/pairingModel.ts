// Pairing a browser extension, apart from React: the time a request has left and where the
// extension's setup stands. The engine decides everything here (code, expiry, approval; see
// backend/src/utils/auth.ts); these only say it. Pure, so the Node tests load it.

/** "1:42" until a request expires, from the engine's `expiresAt`; "0:00" once it has. */
export function countdown(expiresAt: number, now: number) {
  const left = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  return Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
}

export type StepState = 'done' | 'current' | 'waiting';

export interface SetupFacts {
  /** The engine answered GET /clients. */
  reachable: boolean;
  /** A connection request is waiting for an answer. */
  pending: boolean;
  /** Browsers already connected. */
  connected: number;
  /** A request was allowed while the dialog was open. */
  allowed: boolean;
}

/**
 * The three setup steps: the browser's extensions page, Load unpacked, connect. FLUX cannot see
 * the first two; a request from the extension, or a connected browser, shows they were done.
 */
export function setupSteps({ pending, connected, allowed }: SetupFacts): [StepState, StepState, StepState] {
  if (allowed) return ['done', 'done', 'done'];
  if (pending) return ['done', 'done', 'current'];
  if (connected > 0) return ['done', 'done', 'waiting'];
  return ['current', 'waiting', 'waiting'];
}

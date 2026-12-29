// When a transfer waits for the network to come back (docs/design/NETWORK_RECOVERY.md): when its
// next check is due and when the wait is over, on the awake clock (utils/clock.ts). Time the Mac
// spends asleep does not count, so a transfer that was waiting when the lid closed still waits
// after it opens, and its first check comes a few seconds after the Mac wakes instead of at the
// end of a long backoff. Nothing here touches files or the network.
import type { AwakeClock } from '../utils/clock.js';

/** Seconds between checks: 5, 10, 20, 40, then every 60. */
export const NETWORK_BACKOFF_S = [5, 10, 20, 40, 60];
/** After the Mac wakes, the next check comes this soon: Wi-Fi usually rejoins within seconds. */
export const WAKE_CHECK_MS = 5000;

export interface WaitPlan {
  /** When the next check is due, on the awake clock. */
  at: number;
  /** When the wait began, when it ends and when the next check is due, on the wall clock (ISO). */
  since: string;
  until: string;
  next: string;
}

const iso = (ms: number) => new Date(ms).toISOString();

export class NetworkWaits {
  private waits = new Map<string, { since: number; checks: number }>();

  constructor(readonly clock: AwakeClock) {}

  /**
   * The next check of a transfer whose network is gone. A new wait begins unless `continuing`.
   * Returns undefined once the wait has lasted `limitMs` of time awake (or `limitMs` is 0).
   */
  plan(id: string, limitMs: number, continuing: boolean): WaitPlan | undefined {
    const now = this.clock.now();
    const wait = (continuing && this.waits.get(id)) || { since: now, checks: 0 };
    const until = wait.since + limitMs;
    if (!(limitMs > 0) || now >= until) return undefined;
    this.waits.set(id, wait);
    // The last check comes when the wait ends, so it never fails early or runs long.
    const at = Math.min(now + NETWORK_BACKOFF_S[Math.min(wait.checks, NETWORK_BACKOFF_S.length - 1)] * 1000, until);
    wait.checks++;
    const wall = this.clock.wall();
    const since = wall - Math.round(now - wait.since);
    return { at, since: iso(since), until: iso(since + limitMs), next: iso(wall + Math.round(at - now)) };
  }

  /** How long the transfer has waited, in time awake; 0 if it is not waiting. */
  waited(id: string): number {
    const wait = this.waits.get(id);
    return wait ? this.clock.now() - wait.since : 0;
  }

  clear(id: string): void {
    this.waits.delete(id);
  }

  /**
   * The Mac woke: every wait's checks start again from the shortest interval. Returns when the
   * first check should come, on the awake clock.
   */
  woke(): number {
    for (const wait of this.waits.values()) wait.checks = 0;
    return this.clock.now() + WAKE_CHECK_MS;
  }
}

// FLUX Pulse readings. Every number is the engine's own: the sum of the speeds aria2,
// curl and yt-dlp report, sampled once a second while the window is visible.
import { useEffect, useEffectEvent, useMemo, useSyncExternalStore } from 'react';
import { networkReading, type Job } from './downloads';
import { dayBounds, pulseCounts, pulseHistory } from './queueModel';

export const SAMPLES = 90;

export interface PulseReading {
  /** Total download rate now, MB/s. */
  down: number;
  /** Total torrent upload rate now, MB/s; null when the engine does not report one. */
  up: number | null;
  /** Download rate readings, oldest first, one per second. */
  history: readonly number[];
  active: number;
  queued: number;
  paused: number;
  failed: number;
  finishedToday: number;
  /** Something has moved within the sampled window. */
  live: boolean;
}

// One history for the whole window: it survives a layout change (the Pulse moves between the status
// bar, the sidebar and the strip) and a second Pulse on screen does not sample twice.
let shared: readonly number[] = [];
let sampledAt = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const snapshot = () => shared;
function record(value: number) {
  const now = performance.now();
  if (now - sampledAt < 900) return;
  // After a pause in sampling (hidden window, another workspace, the Pulse off screen) the old
  // readings are not joined to the new ones: the chart starts again, so "the last N seconds" stays true.
  const gap = sampledAt > 0 && now - sampledAt > 2500;
  sampledAt = now;
  const next = pulseHistory(shared, value, gap, SAMPLES);
  if (next === shared) return;
  shared = next;
  for (const listener of listeners) listener();
}
function forget() {
  if (!shared.length) return;
  shared = [];
  for (const listener of listeners) listener();
}

export function usePulse(jobs: Job[], online: boolean): PulseReading {
  // Once per change of the queue, not again each second as the history moves.
  const net = useMemo(() => networkReading(jobs), [jobs]);
  const [dayStart, dayEnd] = dayBounds();
  const { active, queued, paused, failed, finishedToday } = useMemo(
    () => pulseCounts(jobs, [dayStart, dayEnd]),
    [jobs, dayStart, dayEnd],
  );
  const reading = useEffectEvent(() => net.down);
  const history = useSyncExternalStore(subscribe, snapshot);
  useEffect(() => {
    if (!online) {
      forget();
      return;
    }
    let timer: ReturnType<typeof setInterval> | undefined;
    const sample = () => record(reading());
    const run = () => {
      clearInterval(timer);
      timer = document.hidden ? undefined : setInterval(sample, 1000);
    };
    run();
    document.addEventListener('visibilitychange', run);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, [online]);
  // Offline, the jobs are the last ones the engine sent: no rate is shown for them.
  return {
    down: online ? net.down : 0,
    up: online ? net.up : null,
    history,
    active,
    queued,
    paused,
    failed,
    finishedToday,
    live: online && (active > 0 || history.some((v) => v > 0)),
  };
}

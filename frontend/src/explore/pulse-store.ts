// FLUX Pulse readings (design review). Every number is the engine's own: the sum of the speeds aria2,
// curl and yt-dlp report, sampled once a second while the window is visible.
import { useEffect, useEffectEvent, useSyncExternalStore } from 'react';
import { isActive, networkReading, type Job } from '../downloads';

export const SAMPLES = 90;

export interface PulseReading {
  /** Total download rate now, MB/s. */
  down: number;
  /** Total torrent upload rate now, MB/s; null when the engine does not report one. */
  up: number | null;
  /** Download rate readings, oldest first, one per second. */
  history: number[];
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
let shared: number[] = [];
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
  shared = gap ? [value] : [...shared.slice(1 - SAMPLES), value];
  for (const listener of listeners) listener();
}
function forget() {
  if (!shared.length) return;
  shared = [];
  for (const listener of listeners) listener();
}

export function usePulse(jobs: Job[], online: boolean): PulseReading {
  const reading = useEffectEvent(() => networkReading(jobs).down);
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
  const net = networkReading(jobs);
  const today = new Date().toDateString();
  let active = 0,
    queued = 0,
    paused = 0,
    failed = 0,
    finishedToday = 0;
  for (const job of jobs) {
    if (isActive(job)) active++;
    else if (job.status === 'queued') queued++;
    else if (job.status === 'paused') paused++;
    else if (job.status === 'error') failed++;
    else if (job.status === 'completed' && job.completedAt && new Date(job.completedAt).toDateString() === today)
      finishedToday++;
  }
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

// What the queue's controls derive from the transfers, apart from React: the row menu that is
// still open, the transfer the menu bar, ⌘O and FLUX Command act on, and the counts the sidebar,
// the type picker, the status bar and FLUX Pulse show. Kept free of browser code so it can be
// tested (test/queueModel.test.ts).
import type { Job } from './downloads';
import { isActive, isStoppedExport, matchesView, views } from './transferStatus.ts';

/**
 * The row menu, while its transfer is still listed. A transfer removed while its menu is open (by
 * another window, the CLI or a bulk action) closes the menu, so the queue's keys work again.
 */
export function openMenuFor<M extends { id: string }>(menu: M | null, jobs: readonly Pick<Job, 'id'>[]): M | null {
  return menu && jobs.some((job) => job.id === menu.id) ? menu : null;
}

/**
 * The transfer the menu bar's Open and Show in Finder, ⌘O and FLUX Command's Selection act on: one
 * of the selected transfers (the one shown, else the first); else the one picked in the list or
 * shown in the open inspector. With nothing chosen it is none: the inspector's fallback (the
 * followed or first active transfer) is current only while the inspector shows it.
 */
export function currentTransfer<T extends { id: string }>(state: {
  /** The selected transfers the list shows, while selecting. */
  selected: readonly T[] | null;
  /** The transfer the inspector shows, or would show when opened. */
  shown?: T;
  /** The id picked in the list (a click or the arrow keys), or ''. */
  picked: string;
  inspecting: boolean;
}): T | undefined {
  const { selected, shown, picked, inspecting } = state;
  if (selected?.length) return selected.find((job) => job.id === shown?.id) ?? selected[0];
  return shown && (inspecting || (picked !== '' && shown.id === picked)) ? shown : undefined;
}

/** A transfer's file type (downloads.ts `kind`), remembered per transfer object. */
export type KindOf = (job: Job) => string;

/**
 * `kind` for each transfer object, worked out once. The engine sends a new object for each change,
 * so a remembered answer can never be stale, and the 10,000 finished transfers of a long history
 * are not matched against the file-type patterns again on every progress message.
 */
export function cachedKind(kind: KindOf): KindOf {
  const known = new WeakMap<Job, string>();
  return (job) => {
    let value = known.get(job);
    if (value === undefined) {
      value = kind(job);
      known.set(job, value);
    }
    return value;
  };
}

export interface QueueCounts {
  /** Transfers per view, among those of the chosen file type (the sidebar and the view picker). */
  views: Record<string, number>;
  /** Transfers per view over the whole queue (FLUX Command). */
  allViews: Record<string, number>;
  /** Transfers per file type over the whole queue (the sidebar and the type picker). */
  types: Map<string, number>;
  /** Transfers sending web downloads through Tor now (the status bar). */
  torRequests: number;
}

// The views each transfer object is in, worked out once per object (see cachedKind).
const inViews = new WeakMap<Job, readonly string[]>();
const viewsOf = (job: Job) => {
  let list = inViews.get(job);
  if (!list) {
    list = views.filter((view) => matchesView(job, view));
    inViews.set(job, list);
  }
  return list;
};

/** Every count the queue's chrome shows, in one pass over the transfers. */
export function queueCounts(jobs: readonly Job[], fileType: string, kindOf: KindOf): QueueCounts {
  const counted = (names: readonly string[]) => Object.fromEntries(names.map((name) => [name, 0])) as Record<string, number>;
  const typed = counted(views);
  const all = counted(views);
  const types = new Map<string, number>();
  let torRequests = 0;
  for (const job of jobs) {
    const type = kindOf(job);
    types.set(type, (types.get(type) || 0) + 1);
    const ofType = fileType === 'all' || type === fileType;
    for (const view of viewsOf(job)) {
      all[view]++;
      if (ofType) typed[view]++;
    }
    if (job.status === 'downloading' && job.useTor && (job.type === 'http' || job.type === 'youtube')) torRequests++;
  }
  return { views: typed, allViews: all, types, torRequests };
}

/** The local day `now` is in, as [its first millisecond, the next day's first millisecond). */
export function dayBounds(now = new Date()): readonly [number, number] {
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
  return [new Date(y, m, d).getTime(), new Date(y, m, d + 1).getTime()];
}

// When each finished transfer finished, read once per transfer object (as cachedKind does).
const finishedAt = new WeakMap<Job, number>();
const finishTime = (job: Job) => {
  let at = finishedAt.get(job);
  if (at === undefined) {
    at = Date.parse(job.completedAt ?? '');
    finishedAt.set(job, at);
  }
  return at;
};

export interface PulseCounts {
  active: number;
  queued: number;
  paused: number;
  /** Failed transfers; an export the person stopped is not one. */
  failed: number;
  finishedToday: number;
}

/** FLUX Pulse's counts, in one pass; `day` is today's dayBounds(). */
export function pulseCounts(jobs: readonly Job[], day: readonly [number, number]): PulseCounts {
  const counts = { active: 0, queued: 0, paused: 0, failed: 0, finishedToday: 0 };
  for (const job of jobs) {
    if (isActive(job)) counts.active++;
    else if (job.status === 'queued') counts.queued++;
    else if (job.status === 'paused') counts.paused++;
    else if (job.status === 'error') {
      if (!isStoppedExport(job)) counts.failed++;
    } else if (job.status === 'completed' && job.completedAt) {
      const at = finishTime(job);
      if (at >= day[0] && at < day[1]) counts.finishedToday++;
    }
  }
  return counts;
}

/**
 * The Pulse history after a reading: the last `samples` readings, or just this one after a gap in
 * sampling. A full window of nothing moving stays the same array with another 0, so the strip,
 * folded away while the queue is idle, is not drawn again each second.
 */
export function pulseHistory(history: readonly number[], value: number, gap: boolean, samples: number): readonly number[] {
  if (gap) return [value];
  if (value === 0 && history.length >= samples && history.every((v) => v === 0)) return history;
  return [...history.slice(1 - samples), value];
}

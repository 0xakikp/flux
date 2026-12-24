// Queue order. The filter menu and the table's column headers set the same value, so the
// order holds in every view and presentation. Kept free of imports so Node can test it directly
// (frontend/test/sort-model.test.ts).

export type SortKey = 'added' | 'name' | 'size' | 'progress' | 'status' | 'speed' | 'eta';
export type Sort = { key: SortKey; descending: boolean };

/** What a sort needs from a transfer: a subset of Job. */
export type Sortable = {
  filename: string;
  status: string;
  size: number;
  downloaded: number;
  progress: number;
  speed: number;
  eta: string;
  createdAt: string;
  /** 'network' while the transfer waits for its network; the engine flips its status during each check. */
  waiting?: string;
};

export const defaultSort: Sort = { key: 'added', descending: true };

/** The direction a column sorts in on its first click: the order people look for first. */
const natural: Record<SortKey, boolean> = {
  added: true,
  name: false,
  size: true,
  progress: true,
  status: false,
  speed: true,
  eta: false,
};

/** Table column → sort key. Columns not listed here do not sort. */
export const columnSort: Record<string, SortKey> = {
  name: 'name',
  received: 'size',
  progress: 'progress',
  status: 'status',
  speed: 'speed',
  eta: 'eta',
};

/** A header click: the same column flips its direction, another starts in its natural one. */
export function nextSort(current: Sort, key: SortKey): Sort {
  return current.key === key ? { key, descending: !current.descending } : { key, descending: natural[key] };
}

export const sameSort = (a: Sort, b: Sort) => a.key === b.key && a.descending === b.descending;

// Status in lifecycle order: what moves, then what waits, then what needs a hand, then what is done.
// A transfer waiting for its network has a place of its own, between queued and paused: its status
// turns to downloading during each check, but it is waiting all the same and keeps its place.
const statusRank: Record<string, number> = {
  downloading: 0,
  converting: 1,
  seeding: 2,
  queued: 3,
  waiting: 3.5,
  paused: 4,
  error: 5,
  completed: 6,
};
const waiting = (job: Pick<Sortable, 'waiting'>) => job.waiting === 'network';

/** Seconds left, from the engine's aria2 ("7m46s") or yt-dlp ("466s") estimate; null when unknown. */
export function etaSeconds(job: Pick<Sortable, 'status' | 'eta' | 'waiting'>): number | null {
  if ((job.status !== 'downloading' && job.status !== 'converting') || waiting(job)) return null;
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(job.eta || '');
  if (!parts || !parts[0]) return null;
  const total = +(parts[1] || 0) * 3600 + +(parts[2] || 0) * 60 + +(parts[3] || 0);
  return total || null;
}

/** The value a key sorts by; null sorts last in both directions (an unknown size or time left). */
function value(job: Sortable, key: SortKey): number | string | null {
  switch (key) {
    case 'added':
      return job.createdAt;
    case 'name':
      return job.filename;
    case 'size':
      return job.size || null;
    case 'progress':
      return job.progress || 0;
    case 'status':
      return waiting(job) ? statusRank.waiting : (statusRank[job.status] ?? 9);
    case 'speed':
      return (job.status === 'downloading' || job.status === 'seeding') && !waiting(job) ? job.speed || 0 : null;
    case 'eta':
      return etaSeconds(job);
  }
}

/** A comparator for the sort. Ties fall back to newest first, so the order never jumps. */
export function comparator<T extends Sortable>(sort: Sort): (a: T, b: T) => number {
  const sign = sort.descending ? -1 : 1;
  return (a, b) => {
    const x = value(a, sort.key);
    const y = value(b, sort.key);
    if (x !== y) {
      if (x === null) return 1;
      if (y === null) return -1;
      const order =
        typeof x === 'string' && typeof y === 'string'
          ? sort.key === 'name'
            ? x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' })
            : x < y
              ? -1
              : 1
          : (x as number) - (y as number);
      if (order) return sign * order;
    }
    return a.createdAt === b.createdAt ? 0 : a.createdAt < b.createdAt ? 1 : -1;
  };
}

const keyNames: Record<SortKey, [string, string]> = {
  added: ['Oldest first', 'Newest first'],
  name: ['File name, A to Z', 'File name, Z to A'],
  size: ['Smallest first', 'Largest first'],
  progress: ['Least progress first', 'Most progress first'],
  status: ['Status', 'Status, reversed'],
  speed: ['Slowest first', 'Fastest first'],
  eta: ['Finishing soonest', 'Finishing last'],
};
export const sortName = (sort: Sort) => keyNames[sort.key][sort.descending ? 1 : 0];

/** The filter menu's choices; a header sort that is not one of them is added while it is in use. */
export const menuSorts: Sort[] = [
  { key: 'added', descending: true },
  { key: 'added', descending: false },
  { key: 'name', descending: false },
  { key: 'size', descending: true },
];
export const sortValue = (sort: Sort) => sort.key + (sort.descending ? ':desc' : ':asc');
export function parseSort(text: string): Sort {
  const [key, way] = text.split(':');
  return Object.prototype.hasOwnProperty.call(natural, key) && (way === 'asc' || way === 'desc') ? { key: key as SortKey, descending: way === 'desc' } : defaultSort;
}

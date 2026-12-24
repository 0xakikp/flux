// Workspace layout model: defaults, validation and versioned migration.
// Kept free of imports so Node can test it directly (frontend/test/layout-model.test.ts).

export const chartNames = {
  network: 'Network activity',
  overview: 'Transfer overview',
  history: 'Download history',
  storage: 'Download storage',
};
export const columnNames = {
  name: 'Name',
  received: 'Size',
  progress: 'Progress',
  status: 'Status',
  speed: 'Speed',
  eta: 'Time left',
};
export type Chart = keyof typeof chartNames;
export type Column = keyof typeof columnNames;
export const charts = Object.keys(chartNames) as Chart[];
export const columns = Object.keys(columnNames) as Column[];
export const columnTracks: (Column | 'actions')[] = [...columns, 'actions'];
export const chartMinimum = { network: 225, overview: 184, history: 174, storage: 156 };
export const columnMinimum = {
  name: 170,
  received: 92,
  progress: 112,
  status: 92,
  speed: 80,
  eta: 66,
  actions: 60,
};

export const densities = {
  compact: { rowHeight: 30, listFont: 12.5 },
  balanced: { rowHeight: 38, listFont: 13 },
  relaxed: { rowHeight: 46, listFont: 13.5 },
};
export type Density = keyof typeof densities;
export const rowHeightRange = [26, 74] as const;
export const listFontRange = [11, 17] as const;

export const defaults = {
  version: 2,
  charts,
  columns,
  hiddenCharts: [] as Chart[],
  hiddenColumns: [] as Column[],
  chartWeights: { network: 0.38, overview: 0.23, history: 0.21, storage: 0.18 },
  columnWeights: {
    name: 0.46,
    received: 0.12,
    progress: 0.14,
    status: 0.11,
    speed: 0.1,
    eta: 0.07,
    actions: 0,
  },
  chartHeight: 120,
  graphsOpen: false,
  rowHeight: densities.balanced.rowHeight,
  listFont: densities.balanced.listFont,
  thumbnails: false,
  stackMetrics: true,
  fullWidth: false,
  padding: 0,
  paneHeight: 0,
  speedWidth: 29,
  studioShare: 0.65,
  paneOpen: true,
  showTor: true,
  showFolder: true,
  showDisk: true,
};
export type Layout = typeof defaults;
export type ChangeLayout = (patch: Partial<Layout>) => void;

export const storageKey = 'flux.workspace.v2';
// Development builds before the FLUX rename stored the same v2 layout under this key.
export const renamedStorageKey = 'kelex.workspace.v2';
export const legacyStorageKey = 'kelex.workspace.v1';

// Values the v1 release shipped as defaults. A v1 value equal to these was never customized,
// so it moves to the new default; any other value is the user's choice and is kept.
export const v1Defaults = {
  rowHeight: 45,
  listFont: 12.5,
  thumbnails: true,
  chartHeight: 114,
  columns: ['name', 'status', 'received', 'progress', 'speed'],
  columnWeights: { name: 0.35, status: 0.16, received: 0.17, progress: 0.17, speed: 0.15, actions: 0 },
};

export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * Moves a column next to `target` (before it, or after it with `after`). Hidden columns keep
 * their places in the order, so showing one again puts it back where it was.
 */
export function moveColumn(order: Column[], key: Column, target: Column, after: boolean): Column[] {
  if (key === target || !order.includes(key) || !order.includes(target)) return order;
  const rest = order.filter((k) => k !== key);
  const at = rest.indexOf(target) + (after ? 1 : 0);
  return [...rest.slice(0, at), key, ...rest.slice(at)];
}

export function densityOf(layout: Pick<Layout, 'rowHeight' | 'listFont'>): Density | 'custom' {
  for (const [name, preset] of Object.entries(densities) as [Density, (typeof densities)[Density]][])
    if (preset.rowHeight === layout.rowHeight && preset.listFont === layout.listFont) return name;
  return 'custom';
}

function validList<T extends string>(input: unknown, options: T[]): T[] {
  return Array.isArray(input) ? [...new Set(input.filter((k): k is T => options.includes(k)))] : [];
}
function ordered<T extends string>(input: unknown, options: T[]) {
  const list = validList(input, options);
  return [...list, ...options.filter((k) => !list.includes(k))];
}
function numeric(value: unknown, fallback: number, min: number, max: number) {
  return typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : fallback;
}
function weights<K extends string>(keys: K[], input: unknown, fallback: Record<K, number>) {
  const values = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const result = { ...fallback };
  for (const k of keys) result[k] = numeric(values[k], fallback[k], 0, 1);
  return keys.some((k) => result[k] > 0) ? result : fallback;
}
const sameList = (a: unknown, b: string[]) =>
  Array.isArray(a) && a.length === b.length && a.every((v, i) => v === b[i]);
function sameWeights(a: unknown, b: Record<string, number>) {
  if (!a || typeof a !== 'object') return false;
  const values = a as Record<string, unknown>;
  return Object.keys(b).every(
    (k) => typeof values[k] === 'number' && Math.abs((values[k] as number) - b[k]) < 1e-6,
  );
}

// v1 → v2: drop only values that still equal v1's shipped defaults.
export function migrateV1(v1: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...v1, version: 2 };
  for (const key of ['rowHeight', 'listFont', 'thumbnails', 'chartHeight'] as const)
    if (next[key] === v1Defaults[key]) delete next[key];
  if (sameList(next.columns, v1Defaults.columns)) delete next.columns;
  if (sameWeights(next.columnWeights, v1Defaults.columnWeights)) delete next.columnWeights;
  return next;
}

function fromStored(v: Record<string, unknown>): Layout {
  const next = { ...defaults };
  for (const k of [
    'graphsOpen',
    'fullWidth',
    'stackMetrics',
    'thumbnails',
    'paneOpen',
    'showTor',
    'showFolder',
    'showDisk',
  ] as const)
    if (typeof v[k] === 'boolean') next[k] = v[k];
  const hiddenCharts = validList(v.hiddenCharts, charts);
  const savedCharts = validList(v.charts, charts);
  // A dashboard deliberately hidden in an earlier release should stay hidden after an upgrade.
  if (savedCharts.length && savedCharts.every((k) => hiddenCharts.includes(k))) {
    for (const k of charts)
      if (!savedCharts.includes(k) && !hiddenCharts.includes(k)) hiddenCharts.push(k);
  }
  return {
    ...next,
    version: 2,
    charts: ordered(v.charts, charts),
    columns: ordered(v.columns, columns),
    hiddenCharts,
    hiddenColumns: validList(v.hiddenColumns, columns).filter((k) => k !== 'name'),
    chartWeights: weights(charts, v.chartWeights, defaults.chartWeights),
    columnWeights: weights(columnTracks, v.columnWeights, defaults.columnWeights),
    chartHeight: numeric(v.chartHeight, defaults.chartHeight, 108, 240),
    padding: numeric(v.padding, 0, 0, 72),
    rowHeight: numeric(v.rowHeight, defaults.rowHeight, ...rowHeightRange),
    listFont: numeric(v.listFont, defaults.listFont, ...listFontRange),
    paneHeight: numeric(v.paneHeight, 0, 0, 1200),
    studioShare: numeric(v.studioShare, 0.65, 0, 1),
    speedWidth: numeric(v.speedWidth, 29, 18, 72),
  };
}

function parse(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

// Reads the newest stored layout, migrating older releases. Never throws.
export function loadLayout(read: (key: string) => string | null): Layout {
  try {
    const current = parse(read(storageKey)) ?? parse(read(renamedStorageKey));
    if (current) return fromStored(current);
    const legacy = parse(read(legacyStorageKey));
    if (legacy) return fromStored(migrateV1(legacy));
    // Releases before v1 kept two separate keys.
    const paneOpen = read('kelex.activityPane') !== 'collapsed';
    const shares = parse('{"s":' + (read('kelex.queue.columns.v1') || 'null') + '}')?.s;
    const old =
      Array.isArray(shares) && shares.length === v1Defaults.columns.length
        ? Object.fromEntries(v1Defaults.columns.map((k, i) => [k, shares[i]]))
        : null;
    return {
      ...defaults,
      paneOpen,
      columnWeights: old
        ? weights(columnTracks, { ...defaults.columnWeights, ...old }, defaults.columnWeights)
        : defaults.columnWeights,
    };
  } catch {
    return { ...defaults };
  }
}

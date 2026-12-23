import { useEffect, useLayoutEffect, useRef, useState } from 'react';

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

export const defaults = {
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
  rowHeight: 32,
  listFont: 12.5,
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
const storage = 'kelex.workspace.v2';
// v1 stored the tall two-line queue. Its density, column order and column widths are not
// carried over; chart, footer and pane choices are.
const legacyStorage = 'kelex.workspace.v1';
const legacyDensity = ['rowHeight', 'listFont', 'thumbnails', 'columns', 'columnWeights', 'padding'];
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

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
function load(): Layout {
  try {
    let raw = localStorage.getItem(storage);
    if (!raw && localStorage.getItem(legacyStorage)) {
      const legacy = JSON.parse(localStorage.getItem(legacyStorage) || 'null');
      if (legacy && typeof legacy === 'object')
        raw = JSON.stringify(
          Object.fromEntries(Object.entries(legacy).filter(([k]) => !legacyDensity.includes(k))),
        );
    }
    if (!raw) {
      const paneOpen = localStorage.getItem('kelex.activityPane') !== 'collapsed';
      let shares;
      try {
        shares = JSON.parse(localStorage.getItem('kelex.queue.columns.v1') || 'null');
      } catch {
        /* use defaults */
      }
      const old =
        Array.isArray(shares) && shares.length === columns.length
          ? Object.fromEntries(columns.map((k, i) => [k, shares[i]]))
          : null;
      return {
        ...defaults,
        paneOpen,
        columnWeights: weights(columnTracks, old, defaults.columnWeights),
      };
    }
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object') return defaults;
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
      charts: ordered(v.charts, charts),
      columns: ordered(v.columns, columns),
      hiddenCharts,
      hiddenColumns: validList(v.hiddenColumns, columns).filter((k) => k !== 'name'),
      chartWeights: weights(charts, v.chartWeights, defaults.chartWeights),
      columnWeights: weights(columnTracks, v.columnWeights, defaults.columnWeights),
      chartHeight: numeric(v.chartHeight, defaults.chartHeight, 108, 240),
      padding: numeric(v.padding, 0, 0, 72),
      rowHeight: numeric(v.rowHeight, defaults.rowHeight, 26, 64),
      listFont: numeric(v.listFont, defaults.listFont, 11, 16),
      paneHeight: numeric(v.paneHeight, 0, 0, 1200),
      studioShare: numeric(v.studioShare, 0.65, 0, 1),
      speedWidth: numeric(v.speedWidth, 29, 18, 72),
    };
  } catch {
    return defaults;
  }
}
export function useWorkspaceLayout() {
  const [layout, setLayout] = useState(load);
  useEffect(() => {
    const write = () => {
      try {
        localStorage.setItem(storage, JSON.stringify(layout));
      } catch {
        /* session only */
      }
    };
    // Coalesce pointer moves but flush the last position when the window closes.
    const timer = setTimeout(write, 100);
    window.addEventListener('pagehide', write);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', write);
    };
  }, [layout]);
  function change(patch: Partial<Layout>) {
    setLayout((previous) => ({ ...previous, ...patch }));
  }
  return { layout, change, reset: () => setLayout({ ...defaults }) };
}
export function useViewport() {
  const read = () => ({ width: window.innerWidth, height: window.innerHeight });
  const [viewport, setViewport] = useState(read);
  useEffect(() => {
    const update = () => setViewport(read());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return viewport;
}

// Distribute only the width left after each visible column has its usable minimum.
export function useTracks<K extends string>(
  keys: K[],
  minimum: Record<K, number>,
  weight: Record<K, number>,
) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, gap: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const css = getComputedStyle(el);
      const width = el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      const gap = parseFloat(css.columnGap) || 0;
      setBox((prev) => (prev.width === width && prev.gap === gap ? prev : { width, gap }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const free = Math.max(
    0,
    box.width - box.gap * Math.max(0, keys.length - 1) - keys.reduce((s, k) => s + minimum[k], 0),
  );
  const sum = keys.reduce((s, k) => s + weight[k], 0);
  const effective = { ...weight };
  if (!sum) for (const k of keys) effective[k] = 1 / keys.length;
  const total = sum || 1;
  const widths = keys.map((k) => minimum[k] + (free * effective[k]) / total);
  function bounds(i: number) {
    return {
      min: minimum[keys[i]],
      max: widths[i] + widths[i + 1] - minimum[keys[i + 1]],
      value: widths[i],
    };
  }
  function resize(i: number, value: number) {
    if (!free || i + 1 >= keys.length) return weight;
    const { min, max } = bounds(i);
    const shift = ((clamp(value, min, max) - widths[i]) * total) / free;
    const next: Record<K, number> = {
      ...effective,
      [keys[i]]: Math.max(0, effective[keys[i]] + shift),
      [keys[i + 1]]: Math.max(0, effective[keys[i + 1]] - shift),
    };
    const allKeys = Object.keys(next) as K[];
    const allWeight = allKeys.reduce((s, k) => s + next[k], 0);
    for (const k of allKeys) next[k] /= allWeight;
    return next;
  }
  const tracks = widths.map((w) => w + 'px').join(' ');
  const fits =
    !box.width ||
    box.width >= keys.reduce((sum, k) => sum + minimum[k], 0) + box.gap * Math.max(0, keys.length - 1);
  return { ref, tracks, bounds, resize, fits };
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clamp, defaults, loadLayout, storageKey, type Layout } from './layout-model';

export * from './layout-model';

function load(): Layout {
  try {
    return loadLayout((key) => localStorage.getItem(key));
  } catch {
    return { ...defaults };
  }
}
export function useWorkspaceLayout() {
  const [layout, setLayout] = useState(load);
  useEffect(() => {
    const write = () => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(layout));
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

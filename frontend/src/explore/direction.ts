// Design review: four alternative directions for the FLUX interface, shown on the real app with
// real engine data. Nothing here changes the shipped design. Review builds only (the dev server,
// or a build with VITE_FLUX_REVIEW=1); everywhere else the current design is fixed.
// The choice lives under its own storage key and never touches workspace layout preferences.
import { createContext, useContext, useEffect, useState } from 'react';
import { densityOf, type Layout } from '../layout-model';

export type Direction = 'baseline' | 'a' | 'b' | 'c' | 'd';
export const directions: Direction[] = ['baseline', 'a', 'b', 'c', 'd'];
export const directionNames: Record<Direction, string> = {
  baseline: 'Current',
  a: 'A · Refined Precision',
  b: 'B · Adaptive Workspace',
  c: 'C · FLUX Flow',
  d: 'D · Adaptive Flow',
};

export const reviewEnabled = import.meta.env.DEV || import.meta.env.VITE_FLUX_REVIEW === '1';
const storageKey = 'flux.review.direction';
const params = new URLSearchParams(location.search);
/** `?shots`: screenshots and recordings hide the review switcher. */
export const shooting = params.has('shots');

const isDirection = (value: unknown): value is Direction => (directions as unknown[]).includes(value);

/**
 * A review build's starting direction and D presentation, for a packaged review app that has to
 * open on a direction without anyone pressing the switcher. Ignored in release builds.
 */
const built = import.meta.env.VITE_FLUX_REVIEW_DIRECTION;
export const builtPresentation: 'flow' | 'table' =
  import.meta.env.VITE_FLUX_REVIEW_PRESENTATION === 'table' ? 'table' : 'flow';

function initial(): Direction {
  if (!reviewEnabled) return 'baseline';
  const asked = params.get('direction');
  if (isDirection(asked)) return asked;
  try {
    const saved = localStorage.getItem(storageKey);
    if (isDirection(saved)) return saved;
  } catch {
    /* private window */
  }
  return isDirection(built) ? built : 'baseline';
}

/**
 * The direction on screen, for components that App.tsx does not branch on itself (Settings and
 * the dialogs). Provided once in App.tsx; outside it, and in every release build, 'baseline'.
 */
export const DirectionContext = createContext<Direction>('baseline');
/** The direction on screen (see DirectionContext). */
export const useShownDirection = () => useContext(DirectionContext);

export function useDirection(): [Direction, (next: Direction) => void] {
  const [direction, setDirection] = useState<Direction>(initial);
  useEffect(() => {
    const root = document.documentElement;
    if (direction === 'baseline') delete root.dataset.direction;
    else root.dataset.direction = direction;
    if (!reviewEnabled || params.has('direction')) return;
    try {
      localStorage.setItem(storageKey, direction);
    } catch {
      /* session only */
    }
  }, [direction]);
  return [direction, setDirection];
}

/** Review-only state (dock position, sidebar width) per direction, apart from the real layout. */
export function useReviewSetting<T>(direction: Direction, name: string, fallback: T): [T, (next: T) => void] {
  const key = storageKey + '.' + direction + '.' + name;
  const read = () => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  };
  const [value, setValue] = useState<T>(read);
  const [shown, setShown] = useState(key);
  if (shown !== key) {
    setShown(key);
    setValue(read());
  }
  return [
    value,
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* session only */
      }
    },
  ];
}

/**
 * Row height in a direction. The person's density choice stays theirs: each direction maps
 * compact, balanced and relaxed onto its own proportions, and a custom height keeps its offset.
 */
export function rowHeightFor(direction: Direction, layout: Pick<Layout, 'rowHeight' | 'listFont'>): number {
  if (direction === 'baseline' || direction === 'c') return layout.rowHeight;
  const preset = densityOf(layout);
  const table =
    direction === 'a'
      ? { compact: 34, balanced: 44, relaxed: 52 }
      : direction === 'b'
        ? { compact: 36, balanced: 48, relaxed: 54 }
        : { compact: 36, balanced: 46, relaxed: 56 };
  if (preset !== 'custom') return table[preset];
  return layout.rowHeight + (direction === 'a' ? 6 : direction === 'b' ? 10 : 8);
}

// Progress fills (Table, Flow lanes, Inspector) glide between engine readings, about one a second.
// The fill is as wide as its track and slides in from the start with a transform, so the glide runs
// on the compositor instead of laying the page out on every frame. Tracks glide only while they are
// on screen: rows kept in the DOM above and below the viewport step to their new value instead.
// Measured in docs/PERFORMANCE_REPORT.md.
import type { CSSProperties } from 'react';

/** Inline style for a fill at `pct` (0–100); the track clips the part slid out of view. */
export const progressFill = (pct: number): CSSProperties => ({ transform: `translateX(${pct - 100}%)` });

let observer: IntersectionObserver | undefined;

/** Ref callback for a track: marks it `data-glide` while any of it is on screen. */
export function glideWhenVisible(track: HTMLElement | null) {
  if (!track || typeof IntersectionObserver !== 'function') return;
  observer ??= new IntersectionObserver((entries) => {
    for (const e of entries) e.target.toggleAttribute('data-glide', e.isIntersecting);
  });
  const watching = observer;
  watching.observe(track);
  return () => watching.unobserve(track);
}

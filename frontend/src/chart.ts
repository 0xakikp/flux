// The geometry of FLUX's live charts (the Pulse line and a transfer's speed in the inspector).
// Only the engine's readings are drawn: one point per reading, newest at the right edge. The curve
// between two readings is a monotone cubic, so it never rises above or dips below the readings on
// either side of it. Kept free of browser code so it can be tested on its own.

export interface ChartBox {
  width: number;
  height: number;
  /** How many readings the full width holds; fewer readings fill it from the right. */
  slots: number;
  /** Room kept inside the edges, so the line and the newest-reading dot are never clipped. */
  inset?: { top: number; right: number; bottom: number; left: number };
}
export interface Point {
  x: number;
  y: number;
  value: number;
}

const steps = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/**
 * The top of the scale: the next round number above the highest reading, with a little headroom
 * so a steady rate reads as a line below the top. Round numbers keep the scale still while the
 * readings move; `floor` keeps a trickle from filling the chart.
 */
export function chartCeiling(peak: number, floor: number): number {
  const target = Math.max(floor, peak * 1.15);
  if (!(target > 0) || !Number.isFinite(target)) return floor > 0 ? floor : 1;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const step = steps.find((s) => s * magnitude >= target - 1e-12) ?? 10;
  return step * magnitude;
}

/** One point per reading, oldest first; nothing is added, padded or resampled. */
export function chartPoints(values: readonly number[], ceiling: number, box: ChartBox): Point[] {
  const inset = box.inset ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const span = Math.max(0, box.width - inset.left - inset.right);
  const rise = Math.max(0, box.height - inset.top - inset.bottom);
  const step = span / Math.max(1, box.slots - 1);
  const right = box.width - inset.right;
  const base = box.height - inset.bottom;
  const shown = values.slice(-box.slots);
  return shown.map((value, i) => {
    const v = Math.max(0, Number.isFinite(value) ? value : 0);
    return {
      x: right - step * (shown.length - 1 - i),
      y: base - (rise * Math.min(v, ceiling)) / (ceiling || 1),
      value,
    };
  });
}

/** Cubic segments [c1x, c1y, c2x, c2y, x, y] from each point to the next (Fritsch–Carlson). */
export function monotoneSegments(points: readonly Point[]): number[][] {
  const n = points.length;
  if (n < 2) return [];
  const d: number[] = [];
  for (let k = 0; k < n - 1; k++) {
    const h = points[k + 1].x - points[k].x;
    d.push(h ? (points[k + 1].y - points[k].y) / h : 0);
  }
  const m = new Array<number>(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let k = 1; k < n - 1; k++) m[k] = d[k - 1] * d[k] <= 0 ? 0 : (d[k - 1] + d[k]) / 2;
  for (let k = 0; k < n - 1; k++) {
    if (d[k] === 0) {
      m[k] = 0;
      m[k + 1] = 0;
      continue;
    }
    const a = m[k] / d[k];
    const b = m[k + 1] / d[k];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[k] = t * a * d[k];
      m[k + 1] = t * b * d[k];
    }
  }
  const segments: number[][] = [];
  for (let k = 0; k < n - 1; k++) {
    const p = points[k];
    const q = points[k + 1];
    const h = (q.x - p.x) / 3;
    segments.push([p.x + h, p.y + m[k] * h, q.x - h, q.y - m[k + 1] * h, q.x, q.y]);
  }
  return segments;
}

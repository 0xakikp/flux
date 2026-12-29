// A live chart on a canvas at the display's pixel density: the Pulse line, and a transfer's speed in
// the inspector. It draws only the readings it is given (chart.ts); between two readings the line
// is a monotone curve. Colours come from the theme tokens (see .live-chart in Pulse.css).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { chartCeiling, chartPoints, monotoneSegments, type ChartBox } from './chart';
import { speed, type Job } from './downloads';

export interface Series {
  values: readonly number[];
  tone: 'down' | 'up';
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const inset = { top: 4, right: 3, bottom: 1.5, left: 1 };

/** The canvas's colour for a token, with its alpha, so a gradient can fade it to nothing. */
function rgba(ctx: CanvasRenderingContext2D, color: string, alpha = 1) {
  // Reset first: an empty or unreadable token leaves the reset value, which draws nothing.
  ctx.fillStyle = 'transparent';
  if (color) ctx.fillStyle = color;
  const value = String(ctx.fillStyle);
  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(value);
  const parts = hex
    ? [parseInt(hex[1], 16), parseInt(hex[2], 16), parseInt(hex[3], 16), 1]
    : (/rgba?\(([^)]+)\)/.exec(value)?.[1].split(/[\s,/]+/).filter(Boolean).map(Number) ?? [0, 0, 0, 0]);
  const [r, g, b, a = 1] = parts;
  return `rgba(${r}, ${g}, ${b}, ${a * alpha})`;
}

export function LiveChart({
  series,
  slots,
  floor,
  label,
  className = '',
  grid = false,
  dim = false,
}: {
  series: Series[];
  /** How many readings the width holds (one a second for the Pulse). */
  slots: number;
  /** The smallest top of the scale, in the readings' unit. */
  floor: number;
  label: string;
  className?: string;
  /** Faint lines at the top, middle and base of the scale. */
  grid?: boolean;
  /** The engine is offline: the last readings stay, quieter. */
  dim?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0, ratio: 1 });
  const [theme, setTheme] = useState(0);
  // The scale eases to a new top instead of jumping, unless motion is reduced.
  const scale = useRef({ from: 0, to: 0, start: 0, frame: 0 });
  // The colour tokens, read again only when the theme changes (reading them costs a style pass).
  const palette = useRef<{ theme: number; colors: Record<'down' | 'up' | 'fill' | 'grid' | 'wait', string> } | null>(null);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      setBox((b) => (b.width === r.width && b.height === r.height && b.ratio === ratio ? b : { width: r.width, height: r.height, ratio }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // Moving the window to a display of another density.
    let density = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    const moved = () => {
      density.removeEventListener('change', moved);
      density = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      density.addEventListener('change', moved);
      measure();
    };
    density.addEventListener('change', moved);
    // A theme change redraws at once rather than at the next reading.
    const themed = new MutationObserver(() => setTheme((n) => n + 1));
    themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
    return () => {
      observer.disconnect();
      density.removeEventListener('change', moved);
      themed.disconnect();
      cancelAnimationFrame(scale.current.frame);
    };
  }, []);

  useLayoutEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx || box.width < 2 || box.height < 2) return;
    const pixelsWide = Math.round(box.width * box.ratio);
    const pixelsHigh = Math.round(box.height * box.ratio);
    if (el.width !== pixelsWide) el.width = pixelsWide;
    if (el.height !== pixelsHigh) el.height = pixelsHigh;
    if (palette.current?.theme !== theme) {
      const style = getComputedStyle(el);
      const token = (name: string) => style.getPropertyValue(name).trim();
      palette.current = {
        theme,
        colors: {
          down: token('--chart-down'),
          up: token('--chart-up'),
          fill: token('--chart-fill'),
          grid: token('--chart-grid'),
          wait: token('--chart-wait'),
        },
      };
    }
    const { colors } = palette.current;
    const peak = Math.max(0, ...series.flatMap((s) => s.values.slice(-slots)));
    const target = chartCeiling(peak, floor);
    const s = scale.current;
    if (target !== s.to) {
      const now = performance.now();
      const shown = s.to ? s.from + (s.to - s.from) * ease(Math.min(1, (now - s.start) / 260)) : target;
      scale.current = { from: shown, to: target, start: now, frame: s.frame };
    }
    const geometry: ChartBox = { width: box.width, height: box.height, slots, inset };
    const base = box.height - inset.bottom;
    const draw = () => {
      const t = scale.current;
      const progress = reducedMotion() ? 1 : Math.min(1, (performance.now() - t.start) / 260);
      const ceiling = t.from + (t.to - t.from) * ease(progress);
      ctx.setTransform(box.ratio, 0, 0, box.ratio, 0, 0);
      ctx.clearRect(0, 0, box.width, box.height);
      ctx.globalAlpha = dim ? 0.45 : 1;
      if (grid) {
        ctx.save();
        ctx.setLineDash([2, 4]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = colors.grid;
        const rise = base - inset.top;
        for (const y of [inset.top, inset.top + rise / 2, base]) {
          const crisp = Math.round(y * box.ratio) / box.ratio + 0.5 / box.ratio;
          ctx.beginPath();
          ctx.moveTo(inset.left, crisp);
          ctx.lineTo(box.width - inset.right, crisp);
          ctx.stroke();
        }
        ctx.restore();
      }
      let drawn = 0;
      for (const line of series) {
        const points = chartPoints(line.values, ceiling, geometry);
        if (!points.length) continue;
        drawn += points.length;
        const color = line.tone === 'up' ? colors.up : colors.down;
        const last = points[points.length - 1];
        if (points.length > 1) {
          const segments = monotoneSegments(points);
          const trace = () => {
            ctx.moveTo(points[0].x, points[0].y);
            for (const [a, b, c, d, x, y] of segments) ctx.bezierCurveTo(a, b, c, d, x, y);
          };
          if (line.tone === 'down') {
            const fade = ctx.createLinearGradient(0, inset.top, 0, base);
            fade.addColorStop(0, rgba(ctx, colors.fill));
            fade.addColorStop(1, rgba(ctx, colors.fill, 0));
            ctx.beginPath();
            trace();
            ctx.lineTo(last.x, base);
            ctx.lineTo(points[0].x, base);
            ctx.closePath();
            ctx.fillStyle = fade;
            ctx.fill();
          }
          ctx.beginPath();
          trace();
          ctx.lineWidth = line.tone === 'up' ? 1.25 : 1.5;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.strokeStyle = color;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(last.x, last.y, 2.25, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }
      if (!drawn) {
        // Waiting for the first reading: a quiet baseline, no line.
        ctx.setLineDash([2, 4]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = colors.wait;
        const crisp = Math.round(base * box.ratio) / box.ratio - 0.5 / box.ratio;
        ctx.beginPath();
        ctx.moveTo(inset.left, crisp);
        ctx.lineTo(box.width - inset.right, crisp);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.globalAlpha = 1;
      if (progress < 1) scale.current.frame = requestAnimationFrame(draw);
    };
    cancelAnimationFrame(scale.current.frame);
    draw();
  }, [series, slots, floor, box, theme, grid, dim]);

  return <canvas ref={canvas} className={'live-chart ' + className} role="img" aria-label={label} />;
}

const ease = (t: number) => 1 - (1 - t) ** 3;

/**
 * A transfer's speed in the inspector: the readings the engine sent for it (the last 60), download
 * in ink and torrent upload in green, with the peak and how many readings are shown.
 */
export function TransferSpeed({ job, online }: { job: Job; online: boolean }) {
  // The same readings keep the same series, so the chart draws again only when a reading arrives,
  // not each time the window renders (a scroll, another transfer's progress).
  const { speedHistory, uploadHistory } = job;
  const { down, up, series } = useMemo(() => {
    const down = speedHistory?.slice(-60) ?? [];
    const up = uploadHistory?.slice(-60) ?? [];
    const series: Series[] = [{ values: down, tone: 'down' }];
    if (up.length) series.push({ values: up, tone: 'up' });
    return { down, up, series };
  }, [speedHistory, uploadHistory]);
  const readings = Math.max(down.length, up.length);
  const peak = Math.max(0, ...down, ...up);
  const moving = job.status === 'downloading' || job.status === 'converting' || job.status === 'seeding';
  let note: string;
  if (!online) note = readings ? 'Engine offline · the last ' + readings + ' readings' : 'Engine offline · no readings';
  else if (!readings) note = moving ? 'Waiting for the first reading from the engine' : 'No speed readings recorded';
  else note = 'Peak ' + speed(peak) + ' · last ' + readings + (readings === 1 ? ' reading' : ' readings');
  return (
    <section className="speed-history" aria-label="Transfer speed history">
      <LiveChart
        className="transfer-speed"
        series={series}
        slots={60}
        floor={0.05}
        grid
        dim={!online}
        label={
          readings
            ? 'Speed readings from the engine: ' + readings + ', peak ' + speed(peak) + (up.length ? ', with torrent upload' : '')
            : note
        }
      />
      <small className="num">
        {note}
        {up.length > 0 && online && (
          <span className="speed-legend">
            <i className="down" aria-hidden="true" />
            Download
            <i className="up" aria-hidden="true" />
            Upload
          </span>
        )}
      </small>
    </section>
  );
}

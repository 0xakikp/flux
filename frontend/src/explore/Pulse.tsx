// FLUX Pulse: the live state of the queue in a strip above it. Every number is the engine's own
// reading (the sum of the speeds aria2, curl and yt-dlp report), sampled once a second while the
// window is visible. It folds away when nothing moves.
import { useId } from 'react';
import { Activity } from 'lucide-react';
import { speed, type Job } from '../downloads';
import { SAMPLES, usePulse, type PulseReading } from './pulse-store';

/** An area chart of the readings; the newest is at the right edge. */
export function PulseLine({ history, width, height, label }: { history: number[]; width: number; height: number; label: string }) {
  const fade = useId();
  const values = history.length ? history : [0];
  // A floor keeps a trickle from filling the chart; the scale follows the visible peak.
  // Headroom above the peak keeps a steady rate a line, not a filled block.
  const peak = Math.max(0.05, ...values) * 1.3;
  const step = width / Math.max(1, SAMPLES - 1);
  const offset = width - step * (values.length - 1);
  const y = (v: number) => height - 1 - ((height - 3) * v) / peak;
  const line = values.map((v, i) => (i ? 'L' : 'M') + (offset + i * step).toFixed(1) + ' ' + y(v).toFixed(1)).join(' ');
  const area = line + ` L${width} ${height} L${offset.toFixed(1)} ${height} Z`;
  return (
    <svg className="pulse-line" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
      <defs>
        {/* The fill fades toward the baseline, so a steady rate reads as a line, not a block. */}
        <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="pulse-fade-top" />
          <stop offset="1" className="pulse-fade-bottom" />
        </linearGradient>
      </defs>
      <path className="pulse-area" d={area} fill={`url(#${fade})`} />
      <path className="pulse-stroke" d={line} />
      <circle className="pulse-now" cx={width - 1.5} cy={y(values[values.length - 1])} r="2" />
    </svg>
  );
}

const chartLabel = (p: PulseReading) =>
  'Total download speed over the last ' + p.history.length + ' seconds, now ' + speed(p.down);

/**
 * A strip above the queue while anything moves; gone when the queue is idle. Its Monitor button
 * opens the activity charts under it.
 */
export function PulseStrip({
  jobs,
  online,
  expanded,
  expand,
}: {
  jobs: Job[];
  online: boolean;
  expanded: boolean;
  expand: () => void;
}) {
  const pulse = usePulse(jobs, online);
  return (
    <section
      className={'pulse-strip xd-pulse' + (pulse.live ? ' live' : '')}
      aria-label="FLUX Pulse"
      aria-hidden={!pulse.live}
    >
      <div className="pulse-strip-inner">
        <div className="pulse-figure">
          <span className="pulse-label">Live transfer</span>
          <strong className="pulse-rate">{speed(pulse.down)}</strong>
          {pulse.up !== null && pulse.up > 0 && <span className="pulse-up">↑ {speed(pulse.up)}</span>}
        </div>
        <PulseLine history={pulse.history} width={360} height={30} label={chartLabel(pulse)} />
        <div className="pulse-counts">
          <span>
            <strong>{pulse.active}</strong> active
          </span>
          <span>
            <strong>{pulse.queued}</strong> waiting
          </span>
          {pulse.failed > 0 && (
            <span className="pulse-failed">
              <strong>{pulse.failed}</strong> need attention
            </span>
          )}
        </div>
        <button className="pulse-expand" aria-expanded={expanded} onClick={expand} tabIndex={pulse.live ? 0 : -1}>
          <Activity size={13} strokeWidth={1.8} aria-hidden="true" />
          <span className="pulse-expand-label">{expanded ? 'Hide monitor' : 'Monitor'}</span>
        </button>
      </div>
    </section>
  );
}

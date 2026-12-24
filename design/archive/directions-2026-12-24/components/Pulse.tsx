// FLUX Pulse (design review): the live state of the queue in a small space. Every number is the
// engine's own reading (the sum of the speeds aria2, curl and yt-dlp report), sampled once a
// second while the window is visible. Nothing is drawn when nothing moves.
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

/** Direction A: a reading in the status bar. */
export function PulseInline({ jobs, online }: { jobs: Job[]; online: boolean }) {
  const pulse = usePulse(jobs, online);
  if (!pulse.live) return null;
  return (
    <span className="pulse-inline" title={chartLabel(pulse)}>
      <PulseLine history={pulse.history} width={72} height={14} label={chartLabel(pulse)} />
    </span>
  );
}

/** Direction B: the sidebar's footer. */
export function PulseMeter({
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
  const action = expanded ? 'Hide graphs' : 'Show graphs';
  return (
    <button
      className={'pulse-meter' + (pulse.live ? ' live' : '')}
      onClick={expand}
      title={action}
      aria-expanded={expanded}
      aria-label={action + ': ' + (online ? (pulse.live ? speed(pulse.down) + ', ' : '') + pulse.active + ' active' : 'engine offline')}
    >
      <span className="pulse-meter-head">
        <i className={'engine-dot' + (online ? ' on' : '')} aria-hidden="true" />
        <span>{online ? (pulse.live ? 'Transferring' : 'Engine idle') : 'Engine offline'}</span>
        {pulse.live && <strong className="pulse-rate">{speed(pulse.down)}</strong>}
      </span>
      {pulse.live && <PulseLine history={pulse.history} width={180} height={26} label={chartLabel(pulse)} />}
      <span className="pulse-meter-foot">
        {pulse.active} active · {pulse.queued} queued{pulse.failed ? ' · ' + pulse.failed + ' failed' : ''}
      </span>
    </button>
  );
}

/**
 * Directions C and D: a strip under the title bar while anything moves; gone when the queue is
 * idle. In D its button opens the monitoring view (the activity charts).
 */
export function PulseStrip({
  jobs,
  online,
  expanded,
  expand,
  variant = 'c',
}: {
  jobs: Job[];
  online: boolean;
  expanded: boolean;
  expand: () => void;
  variant?: 'c' | 'd';
}) {
  const pulse = usePulse(jobs, online);
  const d = variant === 'd';
  return (
    <section
      className={'pulse-strip' + (pulse.live ? ' live' : '') + (d ? ' xd-pulse' : '')}
      aria-label="FLUX Pulse"
      aria-hidden={!pulse.live}
    >
      <div className="pulse-strip-inner">
        <div className="pulse-figure">
          <span className="pulse-label">{d ? 'Live transfer' : 'Moving'}</span>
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
          {d && <Activity size={13} strokeWidth={1.8} aria-hidden="true" />}
          {d ? (
            <span className="pulse-expand-label">{expanded ? 'Hide monitor' : 'Monitor'}</span>
          ) : expanded ? (
            'Hide graphs'
          ) : (
            'Graphs'
          )}
        </button>
      </div>
    </section>
  );
}

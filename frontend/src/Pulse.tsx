// FLUX Pulse: the live state of the queue in a strip above it. Every number is the engine's own
// reading (the sum of the speeds aria2, curl and yt-dlp report), sampled once a second while the
// window is visible. It folds away when nothing moves.
import { useMemo } from 'react';
import { Activity } from 'lucide-react';
import { speed, type Job } from './downloads';
import { LiveChart } from './LiveChart';
import { SAMPLES, usePulse, type PulseReading } from './pulseStore';

const chartLabel = (p: PulseReading) =>
  p.history.length
    ? 'Total download speed over the last ' + p.history.length + (p.history.length === 1 ? ' second' : ' seconds') + ', now ' + speed(p.down)
    : 'Waiting for the first reading of the total download speed';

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
  const series = useMemo(() => [{ values: pulse.history, tone: 'down' as const }], [pulse.history]);
  return (
    <section
      className={'pulse-strip' + (pulse.live ? ' live' : '')}
      aria-label="FLUX Pulse"
      aria-hidden={!pulse.live}
    >
      <div className="pulse-strip-inner">
        <div className="pulse-figure">
          <span className="pulse-label">Live transfer</span>
          <strong className="pulse-rate num">{speed(pulse.down)}</strong>
          {pulse.up !== null && pulse.up > 0 && <span className="pulse-up">↑ {speed(pulse.up)}</span>}
        </div>
        <LiveChart className="pulse-line" series={series} slots={SAMPLES} floor={0.05} label={chartLabel(pulse)} />
        <div className="pulse-counts num">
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
          <Activity size={14} aria-hidden="true" />
          <span className="pulse-expand-label">{expanded ? 'Hide monitor' : 'Monitor'}</span>
        </button>
      </div>
    </section>
  );
}

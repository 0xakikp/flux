// A transfer's activity, as the inspector shows it: the speed readings the engine sent, and the
// engine's log for it, polled while the transfer runs.
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ArrowDown } from 'lucide-react';
import { jobPath, request } from './api';
import { host, size, speed, type Job } from './downloads';

export function SpeedHistory({ job }: { job: Job }) {
  const down = job.speedHistory?.slice(-60) || [];
  const up = job.uploadHistory?.slice(-60) || [];
  const peak = Math.max(0, ...down, ...up);
  const length = Math.max(2, down.length, up.length);
  function points(samples: number[]) {
    return samples
      .map((v, i) => {
        const x = 2 + (296 * (length - samples.length + i)) / (length - 1);
        return x + ',' + (45 - (41 * v) / (peak || 1));
      })
      .join(' ');
  }
  if (!down.length && !up.length) {
    const progress = Math.min(100, Math.max(0, job.progress || 0));
    return (
      <section className="pane-received" aria-label="Transfer progress">
        <h3>Received</h3>
        <strong>
          {size(job.downloaded)}
          {job.size > 0 && <small> of {size(job.size)}</small>}
        </strong>
        {job.size > 0 && <progress max={100} value={progress} aria-label="Transfer progress" />}
        <span>{job.importedTorrent ? 'Imported torrent' : host(job.url)}</span>
      </section>
    );
  }
  return (
    <section className="speed-history" aria-label="Transfer speed history">
      <h3>Transfer speed</h3>
      <div className="rate-legend">
        <span>
          <ArrowDown size={12} />
          {speed(job.speed)}
        </span>
        {job.uploadSpeed !== undefined && (
          <span>
            <ArrowUp size={12} />
            {speed(job.uploadSpeed)}
          </span>
        )}
      </div>
      {peak > 0 || (down.length > 0 && job.downloaded > 0) || up.length > 0 ? (
        <>
          <svg
            viewBox="0 0 300 50"
            preserveAspectRatio="none"
            role="img"
            aria-label={'Recent speed readings, peak ' + speed(peak)}
          >
            <path
              d="M2 4H298 M2 25H298 M2 45H298"
              fill="none"
              stroke="var(--line)"
              strokeDasharray="2 4"
            />
            {[down, up].map(
              (samples, i) =>
                samples.length > 0 && (
                  <g key={i} fill={i ? 'var(--green)' : 'var(--accent)'}>
                    <polyline
                      points={points(samples)}
                      fill="none"
                      stroke={i ? 'var(--green)' : 'var(--accent)'}
                      strokeWidth="1.6"
                      vectorEffect="non-scaling-stroke"
                    />
                    <circle cx="298" cy={45 - (41 * samples[samples.length - 1]) / (peak || 1)} r="2" />
                  </g>
                ),
            )}
          </svg>
          <small>
            Peak {speed(peak)} · Last {Math.max(down.length, up.length)} readings
          </small>
        </>
      ) : (
        <p className="pane-note">No speed samples recorded.</p>
      )}
    </section>
  );
}

export function EngineLog({ job, online }: { job: Job; online: boolean }) {
  const [lines, setLines] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const output = useRef<HTMLPreElement>(null);
  const follow = useRef(true);
  const running = ['downloading', 'converting', 'seeding', 'queued'].includes(job.status);
  useEffect(() => {
    if (!online) return;
    let disposed = false;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      let retry = false;
      try {
        const data = await request<{ logs: string[] }>(
          jobPath(job.id, 'logs'),
          'GET',
          undefined,
          controller.signal,
        );
        if (!disposed) {
          setLines(data.logs);
          setError('');
        }
      } catch (err) {
        retry = true;
        if (!disposed) setError((err as Error).message);
      } finally {
        if (!disposed && (running || retry)) timer = setTimeout(poll, retry ? 5000 : 1500);
      }
    }
    void poll();
    return () => {
      disposed = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [job.id, job.status, running, online]);
  const text = (lines || []).join('\n') || job.error;
  const completed = job.status==='completed' && job.completedAt ? new Date(job.completedAt) : null;
  const finishedAt = completed && Number.isFinite(completed.getTime()) ? completed.toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}) : null;
  useEffect(() => {
    if (follow.current && output.current) output.current.scrollTop = output.current.scrollHeight;
  }, [text]);
  return (
    <section className="engine-output">
      <h3>Engine log</h3>
      {online && error && (
        <p className="pane-error" role="status">
          {error}
        </p>
      )}
      {text ? <pre
        className="log"
        ref={output}
        aria-label="Engine output"
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 8;
        }}
      >
        {text}
      </pre> : <p className="log-empty" aria-live="polite">
        {!online
            ? 'Waiting for the engine to reconnect…'
            : lines
              ? finishedAt ? 'Completed '+finishedAt+' · No session log.' : 'No engine output recorded in this session.'
              : 'Loading engine output…'}
      </p>}
    </section>
  );
}

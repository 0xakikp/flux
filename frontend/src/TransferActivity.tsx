// A transfer's engine log, as the inspector shows it, polled while the transfer runs. Its speed
// readings are drawn by TransferSpeed in LiveChart.tsx.
import { useEffect, useRef, useState } from 'react';
import { jobPath, request } from './api';
import type { Job } from './downloads';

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

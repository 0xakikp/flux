import { useEffect, useId, useRef, useState, useLayoutEffect } from 'react';
import { TabList } from './Tabs';
import { tabPanel } from './tabModel';
import { ArrowDownToLine, ArrowUp, ArrowDown, FolderOpen, SquareArrowOutUpRight, Trash2, ChevronDown } from 'lucide-react';
import { isTauri, jobPath, openFile, request, reveal } from './api';
import { canOpen } from './openable';
import { diagnosis, downloadAgain as repeatDownload, host, kind, labels, size, speed, type Job } from './downloads';
import FilePreview, { FileIcon } from './FilePreview';
import { defaults, type Layout, type ChangeLayout } from './layout';
import { ResizeHandle } from './ResizeHandle';

type History = Pick<Job, 'speedHistory' | 'uploadHistory'>;

/** The transfer with its speed history. Lists leave histories out and progress messages bring them
 *  only while a transfer moves, so for any other transfer the record is read once. */
function useHistory(job: Job, online: boolean): Job {
  const [loaded, setLoaded] = useState<{ id: string } & History>();
  const missing = !job.speedHistory && !job.uploadHistory;
  useEffect(() => {
    if (!missing || !online) return;
    let current = true;
    request<Job>(jobPath(job.id))
      .then((full) => {
        if (current) setLoaded({ id: job.id, speedHistory: full.speedHistory, uploadHistory: full.uploadHistory });
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [job.id, missing, online]);
  if (!missing || loaded?.id !== job.id) return job;
  return { ...job, speedHistory: loaded.speedHistory, uploadHistory: loaded.uploadHistory };
}

function SpeedHistory({ job }: { job: Job }) {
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

function EngineLog({ job, online }: { job: Job; online: boolean }) {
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

export function TransferPane({
  job,
  online,
  layout,
  change,
  paneHeight,
  maxPane,
  compact,
  close,
  remove,
  tab,
  setTab,
  added,
}: {
  job: Job;
  online: boolean;
  layout: Layout;
  change: ChangeLayout;
  paneHeight: number;
  maxPane: number;
  compact: boolean;
  close: () => void;
  remove: () => void;
  tab: 'Activity' | 'Details';
  setTab: (tab: 'Activity' | 'Details') => void;
  added: (id: string) => void;
}) {
  const tabs = useId();
  const charted = useHistory(job, online);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const activity = useRef<HTMLDivElement>(null);
  const [splitSize, setSplitSize] = useState(0);
  useLayoutEffect(() => {
    const el = activity.current;
    if (!el) return;
    const measure = () => {
      const css = getComputedStyle(el);
      setSplitSize(
        Math.max(
          0,
          compact
            ? el.clientHeight -
                parseFloat(css.paddingTop) -
                parseFloat(css.paddingBottom) -
                parseFloat(css.rowGap)
            : el.clientWidth -
                parseFloat(css.paddingLeft) -
                parseFloat(css.paddingRight) -
                parseFloat(css.columnGap),
        ),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [compact, tab]);
  const isTorrent = job.type === 'magnet' || job.type === 'torrent';
  async function downloadAgain() {
    if (busy) return;
    setBusy(true);
    try {
      const id = await repeatDownload(job);
      if (id !== job.id) added(id);
      setTab('Activity');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="transfer-pane"
      id="transfer-inspector"
      tabIndex={-1}
      aria-label="Transfer details"
    >
      <ResizeHandle
        className="pane-top"
        axis="horizontal"
        reverse
        label="Resize activity pane"
        min={108}
        max={maxPane}
        value={paneHeight}
        change={(v) => change({ paneHeight: Math.round(v) })}
        reset={() => change({ paneHeight: 0 })}
      />
      <div className="pane-inner">
        <header className="pane-head">
          <FileIcon job={job} />
          <h2 title={job.filename}>{job.filename}</h2>
          <span className={'status ' + job.status}>
            <i />
            {labels[job.status]}
          </span>
          <TabList
            id={tabs}
            className="pane-views"
            label="Transfer information"
            tabs={['Activity', 'Details'] as const}
            selected={tab}
            select={setTab}
          />
          <button
            className="icon-btn"
            aria-label="Collapse activity pane"
            aria-expanded={true}
            title="Collapse activity pane (Esc)"
            onClick={close}
          >
            <ChevronDown size={16} />
          </button>
        </header>
        {tab === 'Activity' ? (
          <div
            {...tabPanel(tabs, 'Activity')}
            className="pane-activity"
            ref={activity}
            style={
              compact
                ? { gridTemplateRows: 100 - layout.speedWidth + 'fr ' + layout.speedWidth + 'fr' }
                : { gridTemplateColumns: layout.speedWidth + 'fr ' + (100 - layout.speedWidth) + 'fr' }
            }
          >
            <div className="pane-transfer">
              {splitSize > 0 && (
                <ResizeHandle
                  className="log-divider"
                  label="Resize transfer speed and engine log"
                  axis={compact ? 'horizontal' : 'vertical'}
                  reverse={compact}
                  min={splitSize * 0.18}
                  max={splitSize * 0.72}
                  value={(splitSize * layout.speedWidth) / 100}
                  change={(px) => change({ speedWidth: Math.round((px / splitSize) * 1000) / 10 })}
                  reset={() => change({ speedWidth: defaults.speedWidth })}
                />
              )}
              <div className="pane-readings">
                <SpeedHistory job={charted} />
                {(!!charted.speedHistory?.length || !!charted.uploadHistory?.length) && (
                  <p className="pane-bytes">
                    {size(job.downloaded)}
                    {job.size > 0 && ' / ' + size(job.size)} · {Math.round(job.progress || 0)}%
                  </p>
                )}
              </div>
            </div>
            <EngineLog job={job} online={online} />
          </div>
        ) : (
          <div {...tabPanel(tabs, 'Details')} className="pane-details">
            {job.error && <p className="pane-error">{diagnosis(job.error)}</p>}
            {job.status === 'completed' && ['Videos', 'Images'].includes(kind(job)) && (
              <div className="pane-preview">
                <FilePreview job={job} large />
              </div>
            )}
            <dl className="details-grid">
              {Object.entries({
                Source: job.importedTorrent ? 'Imported torrent' : host(job.url),
                Type: kind(job),
                ...(job.sourceFormat ? { 'Selected stream': job.sourceFormat } : {}),
                ...(job.format ? { 'Output format': job.format.toUpperCase() } : {}),
                Transferred: size(job.downloaded) + (job.size ? ' / ' + size(job.size) : ''),
                Speed: speed(job.speed),
                ETA: job.eta,
                Connections: job.connections,
                Route: job.useTor ? 'Tor proxy' : job.proxy ? 'Proxy' : 'Direct',
                ...(isTorrent && ['downloading','seeding'].includes(job.status) && job.seeds !== undefined ? { 'Connected seeds': job.seeds } : {}),
                ...(isTorrent ? {'Download limit':job.torrentDownloadLimit===undefined?'Engine default':job.torrentDownloadLimit ? size(job.torrentDownloadLimit)+'/s':'Unlimited',
                  'Upload limit':job.torrentUploadLimit===undefined?'Engine default':job.torrentUploadLimit ? size(job.torrentUploadLimit)+'/s':'Unlimited'}:{}),
                ...(isTorrent && ['downloading','seeding'].includes(job.status) ? {
                  'Connected peers / servers': job.peers ?? '—', 'Estimated leechers': job.leechers ?? '—',
                  'Upload speed': job.uploadSpeed === undefined ? '—' : speed(job.uploadSpeed),
                } : {}),
              }).map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{value ?? '—'}</dd>
                </div>
              ))}
            </dl>
            <label>
              {job.importedTorrent ? 'Magnet link' : 'Source URL'}
              <input readOnly value={job.url} />
            </label>
            {job.outputPath && (
              <label>
                Save location
                <input readOnly value={job.outputPath} />
              </label>
            )}
            <div className="pane-actions">
              <button
                className="btn small danger-text"
                onClick={remove}
                disabled={busy || job.status === 'converting'}
              >
                <Trash2 size={13} />
                Remove
              </button>
              {job.status === 'completed' && job.type !== 'convert' && (
                <button className="btn small" disabled={busy} onClick={downloadAgain}>
                  <ArrowDownToLine size={13} />
                  Download again
                </button>
              )}
              {isTauri && canOpen(job) && (
                <button
                  className="btn small"
                  onClick={() => openFile(job.outputPath!).catch((err) => setError(String(err)))}
                >
                  <SquareArrowOutUpRight size={13} />
                  Open
                </button>
              )}
              {isTauri && job.status === 'completed' && (
                <button
                  className="btn small"
                  onClick={() => reveal(job.outputPath).catch((err) => setError(String(err)))}
                >
                  <FolderOpen size={13} />
                  Show in folder
                </button>
              )}
            </div>
            {error && (
              <p className="pane-error" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

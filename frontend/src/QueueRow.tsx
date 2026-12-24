// One queue row. Memoized: a progress update re-renders only the row whose transfer changed.
import { Fragment, memo, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { ArrowUp, FolderOpen, MoreHorizontal, Pause, Play, RotateCw } from 'lucide-react';
import { isTauri } from './api';
import { diagnosis, host, isActive, isWaiting, remaining, size, speed, statusLabel, waitingDetail, waitingNote, type Job } from './downloads';
import { useNow } from './useNow';
import { count } from './diagnosis';
import FilePreview, { FileIcon } from './FilePreview';
import type { Column } from './layout';
import { transferAction } from './queueSelection';

/** Stable callbacks, so rows do not re-render when the parent does. */
export interface RowEvents {
  pick(job: Job, event: ReactMouseEvent): boolean;
  inspect(id: string, button: HTMLButtonElement, keyboard: boolean): void;
  show(id: string): void;
  menu(job: Job, x: number, y: number): void;
  action(id: string, verb: string): void;
  reveal(job: Job): void;
  open(job: Job): void;
  toggle(id: string, checked: boolean, shift: boolean): void;
}

const isTorrent = (job: Job) => job.type === 'torrent' || job.type === 'magnet';
// "22.3 / 572.2 MB" when both sides share a unit, otherwise "512 KB / 1.2 GB".
function sizePair(done: number, total: number) {
  const [a, unitA] = size(done).split(' ');
  const whole = size(total);
  return unitA === whole.split(' ')[1] ? a + ' / ' + whole : size(done) + ' / ' + whole;
}
const finishedAt = (iso?: string) => {
  const date = iso ? new Date(iso) : null;
  if (!date || !Number.isFinite(date.getTime())) return '';
  return new Date().toDateString() === date.toDateString()
    ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};
/** Design review (contextual rows): the quieter second line under the file name. */
function rowSubline(job: Job, now: number) {
  if (job.status === 'error') return diagnosis(job.error).split('. ')[0];
  // Waiting for the network, with data or without: when the next check runs.
  if (isWaiting(job)) return waitingNote(job, now);
  // A torrent or Metalink file saved instead of started (a route it must not bypass): say so.
  if (job.note) return job.note.split('. ')[0];
  const source = job.importedTorrent ? 'Imported torrent' : host(job.url);
  if (isTorrent(job) && isActive(job))
    return count(job.seeds, 'seed') + ' · ' + count(job.peers, 'peer') + ' · ' + source;
  if (job.type === 'convert') return 'Media Studio';
  return source;
}
function rowNote(job: Job, now: number) {
  if (job.status === 'error' && job.error) return diagnosis(job.error).split('. ')[0];
  if (isWaiting(job)) return waitingNote(job, now);
  if (job.note) return job.note.split('. ')[0];
  if (isTorrent(job) && isActive(job))
    return (
      count(job.seeds, 'seed') + ' · ' + count(job.leechers, 'est. leecher') + ' · ' +
      count(job.peers, 'connection')
    );
  if (job.type === 'convert') return 'Media Studio';
  return '';
}

export const QueueRow = memo(function QueueRow({
  job,
  columns,
  thumbnails,
  contextual = false,
  hidden,
  selecting,
  selected,
  current,
  inspecting,
  expanded,
  menuOpen,
  pendingRow,
  batchBusy,
  events,
  index,
  tabbable,
}: {
  job: Job;
  columns: Column[];
  thumbnails: boolean;
  /** Design review: cells show only what matters in the transfer's state. */
  contextual?: boolean;
  hidden: Column[];
  selecting: boolean;
  selected: boolean;
  current: boolean;
  inspecting: boolean;
  expanded: boolean;
  menuOpen: boolean;
  pendingRow: boolean;
  batchBusy: boolean;
  events: RowEvents;
  /** Position in the whole list, for aria-rowindex while rows are windowed. */
  index: number;
  /** The list's one tab stop (roving focus); other rows are reached with the arrow keys. */
  tabbable: boolean;
}) {
  const tab = tabbable ? 0 : -1;
  const pct = Math.min(100, Math.max(0, job.progress || 0));
  const verb = transferAction(job);
  const Control = verb === 'pause' ? Pause : verb === 'retry' ? RotateCw : Play;
  // A transfer waiting for its network counts down to its next try.
  const now = useNow(isWaiting(job));
  const note = rowNote(job, now);
  const left = remaining(job);
  const total = job.size > 0 && job.status !== 'completed';
  const cells: Record<Column, ReactNode> = {
    name: (
      <div className="selectable-file" role="gridcell">
        {selecting && (
          <label className="row-check">
            <input
              type="checkbox"
              tabIndex={tab}
              aria-label={'Select ' + job.filename}
              disabled={batchBusy}
              checked={selected}
              onChange={(e) =>
                events.toggle(
                  job.id,
                  e.currentTarget.checked,
                  (e.nativeEvent as MouseEvent).shiftKey,
                )
              }
            />
          </label>
        )}
        <button
          className="file-cell"
          tabIndex={tab}
          aria-controls={inspecting ? 'transfer-inspector' : undefined}
          aria-expanded={expanded}
          onClick={(e) => {
            if (!events.pick(job, e)) events.inspect(job.id, e.currentTarget, e.detail === 0);
          }}
        >
          {thumbnails ? <FilePreview job={job} /> : <FileIcon job={job} />}
          <span className="file-info">
            <span className="file-line">
              <strong title={job.filename + '\n' + (job.importedTorrent ? 'Imported torrent' : host(job.url))}>
                {job.filename}
              </strong>
              {!contextual && note && (
                <small
                  className={job.status === 'error' ? 'note-error' : undefined}
                  title={job.error ? diagnosis(job.error) : note}
                >
                  {note}
                </small>
              )}
            </span>
            {contextual && (
              <small className={'file-sub' + (job.status === 'error' ? ' note-error' : '')} title={job.error ? diagnosis(job.error) : undefined}>
                {rowSubline(job, now)}
              </small>
            )}
            <span className="row-compact-stats">
              {[
                !hidden.includes('received') &&
                  (total ? sizePair(job.downloaded, job.size) : size(job.downloaded)),
                !hidden.includes('progress') && Math.round(pct) + '%',
                !hidden.includes('speed') &&
                  job.status === 'downloading' &&
                  '↓ ' + speed(job.speed),
                !hidden.includes('speed') &&
                  isActive(job) &&
                  job.uploadSpeed !== undefined &&
                  '↑ ' + speed(job.uploadSpeed),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
        </button>
      </div>
    ),
    status: (
      <span
        role="gridcell"
        className={'status ' + job.status + (isWaiting(job) ? ' waiting' : '')}
        title={isWaiting(job) ? waitingDetail(job) : job.error ? diagnosis(job.error) : job.eta}
      >
        <i aria-hidden="true" />
        {statusLabel(job)}
      </span>
    ),
    received: (
      <span
        role="gridcell"
        className="cell-num"
        title={
          (job.type === 'convert' ? 'Encoded ' : 'Downloaded ') +
          size(job.downloaded) +
          (job.size ? ' of ' + size(job.size) : '')
        }
      >
        {total
          ? sizePair(job.downloaded, job.size)
          : contextual && !job.downloaded && !job.size
            ? null
            : size(job.downloaded || job.size)}
      </span>
    ),
    progress: contextual && (job.status === 'completed' || job.status === 'error' || job.status === 'seeding' || (job.status === 'queued' && !pct)) ? (
      <div role="gridcell" className={'progress-context ' + job.status}>
        {job.status === 'completed' && <span>Finished {finishedAt(job.completedAt)}</span>}
        {job.status === 'seeding' && <span>Complete · sharing</span>}
        {job.status === 'queued' && (
          <span>{isWaiting(job) ? waitingNote(job, now) : job.eta === 'Retrying' ? 'Retrying shortly' : 'Waiting for a slot'}</span>
        )}
        {job.status === 'error' && verb === 'retry' && (
          <button className="context-retry" tabIndex={tab} disabled={pendingRow || batchBusy} onClick={() => events.action(job.id, 'retry')}>
            <RotateCw size={12} aria-hidden="true" />
            Retry
          </button>
        )}
      </div>
    ) : (
      <div role="gridcell" className={'progress ' + job.status} title={pct.toFixed(1) + '%'}>
        <div className="bar" aria-hidden="true">
          <i style={{ width: pct + '%' }} />
        </div>
        <span>{Math.round(pct)}%</span>
      </div>
    ),
    speed: (
      <span role="gridcell" className="cell-num queue-speed">
        {isTorrent(job) && isActive(job) ? (
          <span title="Download and upload rates">
            {job.status === 'seeding' ? '' : speed(job.speed)}
            {job.uploadSpeed !== undefined && (
              <small>
                <ArrowUp size={10} aria-label="upload" />
                {speed(job.uploadSpeed)}
              </small>
            )}
          </span>
        ) : job.status === 'downloading' || job.status === 'converting' ? (
          speed(job.speed)
        ) : contextual ? null : (
          <span className="cell-empty">—</span>
        )}
      </span>
    ),
    eta: (
      <span role="gridcell" className="cell-num">
        {left || (contextual ? null : <span className="cell-empty">—</span>)}
      </span>
    ),
  };
  return (
    <div
      className={
        'row job-row' +
        (selected ? ' selected' : '') +
        (current ? ' inspected' : '')
      }
      key={job.id}
      role="row"
      aria-rowindex={index + 2}
      aria-selected={selecting ? selected : undefined}
      data-job={job.id}
      onClick={(e) => {
        if ((e.target as Element).closest('button,input,label')) return;
        if (events.pick(job, e)) return;
        if (!selecting) events.show(job.id);
      }}
      onDoubleClick={(e) => {
        if ((e.target as Element).closest('.row-actions,input,label')) return;
        if (job.status === 'completed' && isTauri)
          events.reveal(job);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        const box = e.currentTarget.getBoundingClientRect();
        events.menu(job, e.clientX || box.left + 32, e.clientY || box.top + 18);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault();
          const box = e.currentTarget.getBoundingClientRect();
          events.menu(job, box.left + 32, box.top + 18);
        }
      }}
    >
      {columns.map((k) => (
        <Fragment key={k}>{cells[k]}</Fragment>
      ))}
      <div className="row-actions" role="gridcell">
        {/* A contextual row already offers Retry in its progress cell; one button is enough. */}
        {verb && !(contextual && verb === 'retry' && columns.includes('progress')) && (
          <button
            className="icon-btn"
            tabIndex={tab}
            title={verb[0].toUpperCase() + verb.slice(1)}
            aria-label={verb + ' ' + job.filename}
            disabled={pendingRow || batchBusy}
            onClick={() => events.action(job.id, verb)}
          >
            <Control size={14} />
          </button>
        )}
        {job.status === 'completed' && isTauri && (
          <button
            className="icon-btn"
            tabIndex={tab}
            title="Show in folder"
            aria-label={'Show ' + job.filename + ' in folder'}
            onClick={() => events.reveal(job)}
          >
            <FolderOpen size={14} />
          </button>
        )}
        <button
          className="icon-btn"
          tabIndex={tab}
          title="More actions"
          aria-label={'Actions for ' + job.filename}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            events.menu(job, box.right, box.bottom);
          }}
        >
          <MoreHorizontal size={16} />
        </button>
      </div>
    </div>
  );
});

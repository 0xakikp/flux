// Flow, one of the queue's two presentations: the queue grouped by what each transfer needs from you.
// In motion first, then what needs attention, what is waiting, and what is finished. Each row
// shows only what matters in its state. Rows are placed at computed positions, so a transfer
// that changes state glides to its new group, and long queues render only the visible rows.
import { memo, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
import { ChevronDown, FolderOpen, MoreHorizontal, Pause, Play, RotateCw, SquareArrowOutUpRight } from 'lucide-react';
import { isTauri } from './api';
import { canOpen } from './openable';
import { diagnosis, host, isWaiting, remaining, size, speed, waitingDetail, waitingNote, type Job } from './downloads';
import { useNow } from './useNow';
import { count } from './diagnosis';
import FilePreview from './FilePreview';
import type { RowEvents } from './QueueRow';
import { groupNames, groupOf, type Group } from './flowGroups';
import { transferAction } from './queueSelection';

const heights = {
  compact: { head: 34, motion: 56, attention: 48, next: 38, finished: 38 },
  balanced: { head: 40, motion: 66, attention: 56, next: 46, finished: 46 },
  relaxed: { head: 44, motion: 74, attention: 62, next: 52, finished: 52 },
};
export type FlowDensity = keyof typeof heights;

const isTorrent = (job: Job) => job.type === 'torrent' || job.type === 'magnet';
const clock = (iso?: string) => {
  const date = iso ? new Date(iso) : null;
  if (!date || !Number.isFinite(date.getTime())) return '';
  return new Date().toDateString() === date.toDateString()
    ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

const FlowRow = memo(function FlowRow({
  job,
  group,
  top,
  height,
  selecting,
  selected,
  current,
  menuOpen,
  pendingRow,
  batchBusy,
  tabbable,
  index,
  fresh,
  events,
}: {
  job: Job;
  group: Group;
  top: number;
  height: number;
  selecting: boolean;
  selected: boolean;
  current: boolean;
  menuOpen: boolean;
  pendingRow: boolean;
  batchBusy: boolean;
  tabbable: boolean;
  index: number;
  fresh: boolean;
  events: RowEvents;
}) {
  const tab = tabbable ? 0 : -1;
  const pct = Math.min(100, Math.max(0, job.progress || 0));
  const verb = transferAction(job);
  const Control = verb === 'pause' ? Pause : verb === 'retry' ? RotateCw : Play;
  const left = remaining(job);
  const source = job.importedTorrent ? 'Imported torrent' : host(job.url);
  const waiting = isWaiting(job);
  const now = useNow(waiting);
  let sub = '';
  if (group === 'motion')
    sub =
      job.status === 'seeding'
        ? 'Seeding · ' + size(job.size || job.downloaded) + ' · ' + count(job.peers, 'peer')
        : Math.floor(pct) + '% · ' + size(job.downloaded) + (job.size ? ' of ' + size(job.size) : '') + ' · ' + source;
  else if (group === 'attention') sub = diagnosis(job.error).split('. ')[0];
  else if (waiting) sub = waitingNote(job, now) + (job.downloaded > 0 ? ' · ' + Math.floor(pct) + '% received' : '');
  else if (group === 'next')
    sub =
      (job.status === 'paused' ? 'Paused' : job.eta === 'Retrying' ? 'Retrying shortly' : 'Waiting') +
      (job.downloaded > 0 ? ' at ' + Math.floor(pct) + '% · ' + size(job.downloaded) + (job.size ? ' of ' + size(job.size) : '') : ' · ' + source);
  else sub = job.note ? job.note.split('. ')[0] : size(job.size || job.downloaded) + ' · ' + source;

  return (
    <div
      className={'flow-row flow-' + group + (selected ? ' selected' : '') + (current ? ' inspected' : '') + (fresh ? ' fresh' : '')}
      style={{ transform: `translateY(${top}px)`, height }}
      role="row"
      aria-rowindex={index + 1}
      aria-selected={selecting ? selected : undefined}
      data-job={job.id}
      onClick={(e) => {
        if ((e.target as Element).closest('button,input,label')) return;
        if (events.pick(job, e)) return;
        if (!selecting) events.show(job.id);
      }}
      onDoubleClick={(e) => {
        if ((e.target as Element).closest('.row-actions,input,label')) return;
        if (job.status === 'completed' && isTauri) events.reveal(job);
      }}
      onContextMenu={(e: ReactMouseEvent) => {
        e.preventDefault();
        const box = e.currentTarget.getBoundingClientRect();
        events.menu(job, e.clientX || box.left + 32, e.clientY || box.top + 18);
      }}
    >
      {selecting && (
        <label className="row-check" role="gridcell">
          <input
            type="checkbox"
            tabIndex={tab}
            aria-label={'Select ' + job.filename}
            disabled={batchBusy}
            checked={selected}
            onChange={(e) => events.toggle(job.id, e.currentTarget.checked, (e.nativeEvent as MouseEvent).shiftKey)}
          />
        </label>
      )}
      <button
        className="file-cell"
        role="gridcell"
        tabIndex={tab}
        aria-controls={current ? 'transfer-inspector' : undefined}
        aria-expanded={current}
        onClick={(e) => {
          if (!events.pick(job, e)) events.inspect(job.id, e.currentTarget, e.detail === 0);
        }}
      >
        <FilePreview job={job} />
        <span className="flow-text">
          <strong title={job.filename}>{job.filename}</strong>
          <small className={group === 'attention' ? 'note-error' : undefined} title={waiting ? waitingDetail(job) : job.note}>
            {sub}
          </small>
          {group === 'motion' && job.status !== 'seeding' && (
            <span className="flow-lane" aria-hidden="true">
              <i style={{ width: pct + '%' }} />
            </span>
          )}
        </span>
      </button>
      <span className="flow-metrics" role="gridcell">
        {group === 'motion' && (
          <>
            {job.status !== 'seeding' && <strong>{speed(job.speed)}</strong>}
            {isTorrent(job) && job.uploadSpeed !== undefined && <span>↑ {speed(job.uploadSpeed)}</span>}
            {left && <span>{left}</span>}
          </>
        )}
        {group === 'finished' && <span>{clock(job.completedAt)}</span>}
      </span>
      <div className="row-actions" role="gridcell">
        {group === 'attention' && verb === 'retry' && (
          <button className="flow-retry" tabIndex={tab} disabled={pendingRow || batchBusy} onClick={() => events.action(job.id, 'retry')}>
            <RotateCw size={13} />
            Retry
          </button>
        )}
        {group !== 'attention' && verb && (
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
        {group === 'finished' && isTauri && canOpen(job) && (
          <button className="icon-btn" tabIndex={tab} title="Open" aria-label={'Open ' + job.filename} onClick={() => events.open(job)}>
            <SquareArrowOutUpRight size={14} />
          </button>
        )}
        {group === 'finished' && isTauri && (
          <button className="icon-btn" tabIndex={tab} title="Show in folder" aria-label={'Show ' + job.filename + ' in folder'} onClick={() => events.reveal(job)}>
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

type Entry = { kind: 'head'; group: Group; count: number; top: number; height: number } | { kind: 'row'; job: Job; group: Group; index: number; top: number; height: number };

export function Flow({
  items,
  density,
  scrollRef,
  revealRef,
  events,
  currentId,
  tabStop,
  selecting,
  selectedIds,
  pending,
  batchBusy,
  menuId,
  folded,
  fold,
  retryAll,
}: {
  /** Already in group order (byGroup). */
  items: Job[];
  density: FlowDensity;
  scrollRef: RefObject<HTMLDivElement | null>;
  /** Filled in here: scrolls the list so item `index` is visible. */
  revealRef: RefObject<((index: number) => void) | null>;
  events: RowEvents;
  currentId?: string;
  tabStop?: string;
  selecting: boolean;
  selectedIds: ReadonlySet<string> | null;
  pending: ReadonlySet<string>;
  batchBusy: boolean;
  menuId?: string;
  folded: Group[];
  fold: (group: Group) => void;
  retryAll: (jobs: Job[]) => void;
}) {
  const h = heights[density];
  // Lay out headers and rows. Folded groups keep their header.
  const entries: Entry[] = [];
  const rowTops = new Array<number>(items.length);
  let y = 0;
  let last: Group | undefined;
  const counts = new Map<Group, number>();
  for (const job of items) counts.set(groupOf(job), (counts.get(groupOf(job)) || 0) + 1);
  items.forEach((job, index) => {
    const group = groupOf(job);
    if (group !== last) {
      entries.push({ kind: 'head', group, count: counts.get(group) || 0, top: y, height: h.head });
      y += h.head;
      last = group;
    }
    rowTops[index] = y;
    if (folded.includes(group)) return;
    entries.push({ kind: 'row', job, group, index, top: y, height: h[group] });
    y += h[group];
  });
  const total = y;

  // Window: only entries near the viewport are rendered.
  const [view, setView] = useState({ top: 0, height: 900 });
  // A passive effect: when Flow and its scroll container mount together (a switch from Table),
  // the container's ref is attached only after Flow's layout effects have run.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setView((v) => (v.top === el.scrollTop && v.height === el.clientHeight ? v : { top: el.scrollTop, height: el.clientHeight }));
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, [scrollRef]);
  useEffect(() => {
    revealRef.current = (index: number) => {
      const el = scrollRef.current;
      const top = rowTops[index];
      if (!el || top === undefined) return;
      if (top < el.scrollTop) el.scrollTop = top - h.head;
      else if (top + 70 > el.scrollTop + el.clientHeight) el.scrollTop = top + 70 - el.clientHeight;
    };
  });
  const margin = 600;
  const shown = entries.filter((e) => e.top + e.height >= view.top - margin && e.top <= view.top + view.height + margin);

  // A transfer that has just finished is marked for a moment as it moves to Finished. Each mark
  // has its own timer, so the next progress message does not cancel it.
  const statuses = useRef(new Map<string, Job['status']>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending) clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    const done: string[] = [];
    for (const job of items) {
      const before = statuses.current.get(job.id);
      if (before && before !== 'completed' && job.status === 'completed') done.push(job.id);
      statuses.current.set(job.id, job.status);
    }
    if (!done.length) return;
    setFresh((f) => new Set([...f, ...done]));
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setFresh((f) => new Set([...f].filter((id) => !done.includes(id))));
    }, 1600);
    timers.current.add(timer);
  }, [items]);

  // The tab stop is the inspected row; if it is folded away or outside the rendered window,
  // the first rendered row takes it so the list stays reachable by Tab.
  const shownRows = shown.filter((e): e is Extract<Entry, { kind: 'row' }> => e.kind === 'row');
  const stop = shownRows.some((e) => e.job.id === tabStop) ? tabStop : shownRows[0]?.job.id;

  return (
    <div className="flow-canvas" style={{ height: total }}>
      {shown.map((entry) =>
        entry.kind === 'head' ? (
          <div key={'head-' + entry.group} className={'flow-head flow-head-' + entry.group} style={{ transform: `translateY(${entry.top}px)`, height: entry.height }} role="row">
            <span role="rowheader" className="flow-head-title">
              <button aria-expanded={!folded.includes(entry.group)} onClick={() => fold(entry.group)}>
                <ChevronDown size={13} aria-hidden="true" />
                {groupNames[entry.group]}
                <span className="flow-count">{entry.count}</span>
              </button>
            </span>
            {entry.group === 'attention' && entry.count > 1 && (
              <span role="gridcell" className="flow-head-cell">
                <button className="flow-head-action" disabled={batchBusy} onClick={() => retryAll(items.filter((j) => groupOf(j) === 'attention'))}>
                  <RotateCw size={12} />
                  Retry all
                </button>
              </span>
            )}
          </div>
        ) : (
          <FlowRow
            key={entry.job.id}
            job={entry.job}
            group={entry.group}
            top={entry.top}
            height={entry.height}
            index={entry.index}
            selecting={selecting}
            selected={!!selectedIds?.has(entry.job.id)}
            current={currentId === entry.job.id}
            menuOpen={menuId === entry.job.id}
            pendingRow={pending.has(entry.job.id)}
            batchBusy={batchBusy}
            tabbable={stop === entry.job.id}
            fresh={fresh.has(entry.job.id)}
            events={events}
          />
        ),
      )}
    </div>
  );
}

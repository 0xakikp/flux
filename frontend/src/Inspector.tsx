// The inspector. What it shows follows the transfer: a finished file leads with the file and what
// to do with it, a moving transfer with its progress, a failed one with the reason and how to
// recover. Its activity (speed readings and the engine log) and every detail of the transfer
// (route, stream, limits, the full source and save paths) are one click away. It docks on the
// right or at the bottom, where it can be resized, or collapses to a single line.
import { useState, type ReactNode } from 'react';
import { ChevronRight, Minimize2, X, PanelBottom, PanelRight } from 'lucide-react';
import { openFile, reveal } from './api';
import { actionEnabled, actionGroup, actionLabel, actionTitle, type ActionId } from './actionModel';
import { actionIcons, jobActions, platform } from './transferActions';
import { diagnosis, downloadAgain, host, isActive, isStoppedExport, isWaiting, kind, remaining, routeLabel, size, speed, statusLabel, waitingDetail, waitingNote, type Job } from './downloads';
import { useNow } from './useNow';
import FilePreview from './FilePreview';
import { EngineLog } from './TransferActivity';
import { TransferSpeed } from './LiveChart';
import { useHistory } from './useHistory';
import { ResizeHandle } from './ResizeHandle';
import type { InspectorDock } from './layout-model';
import { progressFill } from './progressGlide';

export type Dock = InspectorDock;
/** The inspector's two folded sections; the menu's Show activity and Show details open them. */
export type InspectorSection = 'Activity' | 'Details';

const isTorrent = (job: Job) => job.type === 'torrent' || job.type === 'magnet';
const when = (iso?: string) => {
  const date = iso ? new Date(iso) : null;
  if (!date || !Number.isFinite(date.getTime())) return '';
  const today = new Date().toDateString() === date.toDateString();
  return today
    ? 'Today, ' + date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};
const folderOf = (path?: string) => (path ? path.replace(/[\\/][^\\/]+$/, '') : '');

function Fact({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="inspector-fact">
      <dt>{label}</dt>
      <dd className={mono ? 'mono' : undefined}>{children}</dd>
    </div>
  );
}

const limit = (bytes?: number) => (bytes === undefined ? 'Engine default' : bytes ? size(bytes) + '/s' : 'Unlimited');

/** Everything the engine reports about a transfer, including what the state-led body leaves out. */
function Details({ job }: { job: Job }) {
  const torrent = isTorrent(job);
  const live = job.status === 'downloading' || job.status === 'seeding';
  const facts: [string, ReactNode][] = [
    ['Type', kind(job)],
    ...(job.sourceFormat ? [['Selected stream', job.sourceFormat] as [string, ReactNode]] : []),
    ...(job.format ? [['Output format', job.format.toUpperCase()] as [string, ReactNode]] : []),
    ['Transferred', size(job.downloaded) + (job.size ? ' of ' + size(job.size) : '')],
    ['Speed', speed(job.speed)],
    ['Time left', job.eta || '—'],
    ['Connections', job.connections],
    ['Route', routeLabel(job)],
  ];
  if (torrent) {
    if (live && job.seeds !== undefined) facts.push(['Connected seeds', job.seeds]);
    if (live)
      facts.push(
        ['Peers and servers', job.peers ?? '—'],
        ['Estimated leechers', job.leechers ?? '—'],
        ['Upload speed', job.uploadSpeed === undefined ? '—' : speed(job.uploadSpeed)],
      );
    facts.push(['Download limit', limit(job.torrentDownloadLimit)], ['Upload limit', limit(job.torrentUploadLimit)]);
  }
  return (
    <div className="inspector-details">
      <dl className="inspector-facts">
        {facts.map(([label, value]) => (
          <Fact key={label} label={label}>
            {value ?? '—'}
          </Fact>
        ))}
      </dl>
      <label className="inspector-path">
        <span>{job.importedTorrent ? 'Magnet link' : 'Source URL'}</span>
        <input readOnly value={job.url} />
      </label>
      {job.outputPath && (
        <label className="inspector-path">
          <span>Save location</span>
          <input readOnly value={job.outputPath} />
        </label>
      )}
    </div>
  );
}

export function Inspector({
  job,
  online,
  dock,
  setDock,
  close,
  pending = false,
  act,
  remove,
  studio,
  added,
  notify,
  narrow = false,
  section,
  setSection,
  height,
}: {
  job: Job;
  online: boolean;
  dock: Dock;
  /** Too narrow for a panel beside the list: the right dock is shown below instead. */
  narrow?: boolean;
  setDock: (dock: Dock) => void;
  /** The folded section that is open, if any. */
  section: InspectorSection | null;
  setSection: (section: InspectorSection | null) => void;
  /** Docked at the bottom: its height, and how a drag on its top edge changes it. */
  height: { value: number; max: number; change: (px: number) => void; reset: () => void };
  close: () => void;
  /** A request for this transfer, or a bulk action, is still running: Pause, Resume and Retry wait. */
  pending?: boolean;
  act: (verb: 'pause' | 'resume' | 'retry') => void;
  remove: () => void;
  studio: (job: Job) => void;
  added: (id: string) => void;
  notify: (message: string) => void;
}) {
  const charted = useHistory(job, online);
  const [busy, setBusy] = useState(false);
  const waiting = isWaiting(job);
  const now = useNow(waiting);
  const pct = Math.min(100, Math.max(0, job.progress || 0));
  const source = job.importedTorrent ? 'Imported torrent' : host(job.url);
  const fail = (err: unknown) => notify(String((err as Error)?.message ?? err));
  async function again() {
    if (busy) return;
    setBusy(true);
    try {
      const id = await downloadAgain(job);
      if (id !== job.id) added(id);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }
  const copy = () =>
    navigator.clipboard.writeText(job.url).then(
      () => notify('Link copied.'),
      () => notify('Could not copy the link.'),
    );

  const fold = (name: InspectorSection) => (
    <button
      aria-expanded={section === name}
      aria-controls={'inspector-' + name.toLowerCase()}
      onClick={() => {
        setSection(section === name ? null : name);
        // An opened section is brought into view, also when the body has scrolled away from it.
        if (section !== name)
          requestAnimationFrame(() =>
            document.getElementById('inspector-' + name.toLowerCase())?.scrollIntoView({ block: 'nearest' }),
          );
      }}
    >
      <ChevronRight size={12} aria-hidden="true" />
      {name}
    </button>
  );
  // At the bottom the folds sit in the head, so a short dock never hides them below its content.
  const folds = (
    <div className="inspector-folds" role="group" aria-label="Inspector sections">
      {fold('Activity')}
      {fold('Details')}
    </div>
  );
  const head = (
    <header className="inspector-head">
      <span className={'inspector-state status ' + job.status + (isWaiting(job) ? ' waiting' : '')}>
        <i aria-hidden="true" />
        {statusLabel(job)}
      </span>
      {dock === 'bottom' && folds}
      {dock === 'collapsed' && (
        <span className="inspector-mini" title={job.filename}>
          <strong>{job.filename}</strong>
          {isActive(job) && <span className="mono">{Math.round(pct)}% · {speed(job.speed)}</span>}
        </span>
      )}
      <span className="inspector-tools" role="group" aria-label="Inspector position">
        <button
          aria-label="Dock on the right"
          aria-pressed={dock === 'right'}
          disabled={narrow}
          title={narrow ? 'Dock on the right (needs a wider window)' : 'Dock on the right'}
          onClick={() => setDock('right')}
        >
          <PanelRight size={14} />
        </button>
        <button aria-label="Dock at the bottom" aria-pressed={dock === 'bottom'} title="Dock at the bottom" onClick={() => setDock('bottom')}>
          <PanelBottom size={14} />
        </button>
        <button aria-label="Collapse to one line" aria-pressed={dock === 'collapsed'} title="Collapse to one line" onClick={() => setDock('collapsed')}>
          <Minimize2 size={14} />
        </button>
        <button aria-label="Close inspector" title="Close (Esc)" onClick={close}>
          <X size={14} />
        </button>
      </span>
    </header>
  );

  // The transfer's actions (actionModel.ts): the first line holds what you do with it, the first of
  // them in ink; the quieter line holds the rest, Remove last. Rows and the menu use the same list.
  const actions = jobActions(job);
  const runAction = (id: ActionId) => {
    if (id === 'pause' || id === 'resume' || id === 'retry') act(id);
    else if (id === 'open') openFile(job.outputPath!).catch(fail);
    else if (id === 'reveal') reveal(job.outputPath).catch(fail);
    else if (id === 'copy-link') void copy();
    else if (id === 'again') void again();
    else if (id === 'studio') studio(job);
    else remove();
  };
  const button = (id: ActionId, primary = false) => {
    const Icon = actionIcons[id];
    return (
      <button
        key={id}
        className={primary ? 'inspector-primary' : id === 'remove' ? 'danger-text' : undefined}
        title={actionTitle(id, platform)}
        disabled={!actionEnabled(id, job, pending) || (id === 'again' && busy)}
        onClick={() => runAction(id)}
      >
        <Icon size={14} aria-hidden="true" />
        {actionLabel(id, platform)}
      </button>
    );
  };
  const first = actions.filter((id) => actionGroup[id] === 'primary');
  const rest = actions.filter((id) => actionGroup[id] !== 'primary');
  const primaryRow = first.length > 0 && <div className="inspector-actions">{first.map((id, i) => button(id, i === 0))}</div>;
  const secondaryRow = rest.length > 0 && <div className="inspector-secondary">{rest.map((id) => button(id))}</div>;
  // Docked below, both rows move to the lead column under the name, so a short window shows every action.
  const below = dock === 'bottom';
  const actionRows = below ? null : primaryRow;
  const laterRow = below ? null : secondaryRow;

  let body: ReactNode;
  if (job.status === 'completed') {
    body = (
      <>
        {actionRows}
        <dl className="inspector-facts">
          <Fact label="Size">{size(job.size || job.downloaded)}</Fact>
          {when(job.completedAt) && <Fact label="Finished">{when(job.completedAt)}</Fact>}
          <Fact label="Source">{source}</Fact>
          {job.outputPath && (
            <Fact label="Saved in" mono>
              <span title={job.outputPath}>{folderOf(job.outputPath)}</span>
            </Fact>
          )}
          {job.format && <Fact label="Format">{job.format.toUpperCase()}</Fact>}
        </dl>
        {laterRow}
      </>
    );
  } else if (job.status === 'error') {
    // An export the person stopped is not a failure, so it is not worded as one.
    const stopped = isStoppedExport(job);
    body = (
      <>
        <div className={'inspector-diagnosis' + (stopped ? ' notice' : '')} role="note">
          <strong>{stopped ? 'Export stopped' : 'Couldn’t finish this download'}</strong>
          <p>{stopped ? 'It was stopped before it finished, and the partial file was removed.' : diagnosis(job.error)}</p>
        </div>
        {actionRows}
        {laterRow}
        <dl className="inspector-facts">
          <Fact label="Source">{source}</Fact>
          {job.downloaded > 0 && <Fact label="Received">{size(job.downloaded)}{job.size ? ' of ' + size(job.size) : ''}</Fact>}
          {!!job.retries && <Fact label="Attempts">{job.retries + 1}</Fact>}
        </dl>
        {job.error && (
          <details className="inspector-raw">
            <summary>Message from the engine</summary>
            <pre>{job.error}</pre>
          </details>
        )}
      </>
    );
  } else {
    const moving = !waiting && (job.status === 'downloading' || job.status === 'converting' || job.status === 'seeding');
    const left = remaining(job);
    body = (
      <>
        <div className="inspector-hero">
          <span className="inspector-percent">
            {job.status === 'seeding' ? 'Seeding' : Math.floor(pct)}
            {job.status !== 'seeding' && <small>%</small>}
          </span>
          <span className="inspector-rate">
            {moving && job.status !== 'seeding' && <strong>{speed(job.speed)}</strong>}
            {left && <span>{left} left</span>}
            {!moving &&
              (waiting
                ? waitingNote(job, now).replace('Waiting for network · ', '')
                : job.status === 'paused'
                  ? 'Paused'
                  : job.eta === 'Retrying'
                    ? 'Retrying shortly'
                    : 'Waiting for a free slot')}
          </span>
        </div>
        {job.status !== 'seeding' && (
          <div className="inspector-bar" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
            <i style={progressFill(pct)} />
          </div>
        )}
        {waiting && (
          <div className="inspector-diagnosis waiting" role="note">
            <strong>Waiting for the network</strong>
            <p>{waitingDetail(job)}</p>
          </div>
        )}
        <dl className="inspector-facts">
          <Fact label={job.type === 'convert' ? 'Encoded' : 'Received'}>
            {size(job.downloaded)}
            {job.size > 0 && ' of ' + size(job.size)}
          </Fact>
          {isTorrent(job) && moving ? (
            <>
              <Fact label="Seeds">{job.seeds ?? '—'}</Fact>
              <Fact label="Peers">{job.peers ?? '—'}</Fact>
              {job.uploadSpeed !== undefined && <Fact label="Upload">{speed(job.uploadSpeed)}</Fact>}
            </>
          ) : (
            moving && job.connections > 0 && <Fact label="Connections">{job.connections}</Fact>
          )}
          <Fact label="Source">{source}</Fact>
        </dl>
        {moving && <TransferSpeed job={charted} online={online} />}
        {actionRows}
        {laterRow}
      </>
    );
  }

  // Only a finished video or picture earns the large preview; anything else keeps the compact tile.
  // Docked below, height is scarce, so the tile stays compact and the actions stay in view.
  const visual = dock !== 'bottom' && job.status === 'completed' && (kind(job) === 'Videos' || kind(job) === 'Images');
  // A moving transfer draws its speed in the body; any other keeps its readings under Activity.
  const movingNow = !waiting && (job.status === 'downloading' || job.status === 'converting' || job.status === 'seeding');
  const readings = !movingNow && (!!charted.speedHistory?.length || !!charted.uploadHistory?.length);
  const identity = (
    <div className={'inspector-identity' + (visual ? ' finished' : '')}>
      <FilePreview job={job} large={visual} />
      <div>
        <h2 className="inspector-name" title={job.filename}>{job.filename}</h2>
        <p>
          {kind(job) === 'Files' ? 'File' : kind(job).replace(/s$/, '')} · {source}
        </p>
      </div>
    </div>
  );
  const notice = job.note && (
    <div className="inspector-diagnosis notice" role="note">
      <strong>Saved, not started</strong>
      <p>{job.note}</p>
    </div>
  );
  return (
    <aside className={'inspector inspector-' + dock} id="transfer-inspector" tabIndex={-1} aria-label={'Inspector: ' + job.filename}>
      {dock === 'bottom' && (
        <ResizeHandle
          className="inspector-resize"
          axis="horizontal"
          reverse
          label="Resize inspector"
          min={108}
          max={height.max}
          value={height.value}
          change={height.change}
          reset={height.reset}
        />
      )}
      {head}
      {dock !== 'collapsed' && (
        <div className="inspector-body">
          {below ? (
            <>
              <div className="inspector-lead">
                {identity}
                {primaryRow}
                {secondaryRow}
              </div>
              <div className="inspector-main">
                {notice}
                {body}
              </div>
            </>
          ) : (
            <>
              {identity}
              {notice}
              {body}
            </>
          )}
          <div className="inspector-log">
            {dock !== 'bottom' && folds}
            {section === 'Activity' && (
              <div id="inspector-activity" className="inspector-activity">
                {readings && <TransferSpeed job={charted} online={online} />}
                <EngineLog job={job} online={online} />
              </div>
            )}
            {section === 'Details' && (
              <div id="inspector-details">
                <Details job={job} />
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}

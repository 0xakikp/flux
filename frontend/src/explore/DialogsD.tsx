// Direction D (design review): its layouts of Remove, Torrent limits and About. Each takes the
// state and actions of the dialog it lays out (Dialogs.tsx, About.tsx), so there is one state
// whichever design is on screen, and the frame (Modal) keeps focus, Escape and outside clicks.
import { useState } from 'react';
import { Info, SlidersHorizontal, Trash2 } from 'lucide-react';
import { size, statusLabel, type Job } from '../downloads';
import { FluxMark, FluxWordmark } from '../brand';
import { Modal } from '../Modal';
import { limitMeaning, limitTiming, versionsText } from './dialogModel';

/** A transfer as Remove lists it: its state, and its size or how far it got. */
function removalNote(job: Job) {
  if (job.status === 'completed') return 'Completed' + (job.size ? ' · ' + size(job.size) : '');
  const progress = Number.isFinite(job.progress) && job.progress > 0 ? ' at ' + Math.floor(job.progress) + '%' : '';
  return statusLabel(job) + progress;
}

export function RemoveTransfersD({
  jobs,
  files,
  busy,
  close,
  deleteFiles,
  setDeleteFiles,
  error,
  remove,
}: {
  jobs: Job[];
  /** Finished transfers with a file on disk. */
  files: Job[];
  busy: boolean;
  close: () => void;
  deleteFiles: boolean;
  setDeleteFiles: (on: boolean) => void;
  error: string;
  remove: () => void;
}) {
  const plural = jobs.length === 1 ? 'transfer' : 'transfers';
  const active = jobs.filter((j) => ['queued', 'downloading', 'seeding'].includes(j.status)).length;
  const shown = jobs.slice(0, 5);
  const fileWord = files.length === 1 ? 'file' : files.length + ' files';
  return (
    <Modal
      title={'Remove ' + jobs.length + ' ' + plural + '?'}
      icon={<Trash2 size={18} />}
      onClose={close}
      className="xd-dialog xd-remove"
      subtitle={
        (jobs.length === 1 ? 'It leaves' : 'They leave') + ' the queue. Files on disk are kept unless you choose otherwise.'
      }
    >
      <ul className="xr-list" aria-label={'Transfers to remove'}>
        {shown.map((job) => (
          <li key={job.id}>
            <span className="xr-name">{job.filename}</span>
            <span className="xr-note">{removalNote(job)}</span>
          </li>
        ))}
        {jobs.length > shown.length && <li className="xr-more">{jobs.length - shown.length} more</li>}
      </ul>
      {active > 0 && (
        <p className="xr-stop">
          <i aria-hidden="true" />
          {active === 1 ? 'One of them is active and will stop.' : active + ' of them are active and will stop.'}
        </p>
      )}
      {files.length > 0 && (
        <fieldset className="xr-files" disabled={busy}>
          <legend>Files on disk</legend>
          <label className={!deleteFiles ? 'chosen' : undefined}>
            <input type="radio" name="xr-files" checked={!deleteFiles} onChange={() => setDeleteFiles(false)} />
            <span>
              <strong>Keep {files.length === 1 ? 'the file' : 'the files'}</strong>
              <small>{files.length === 1 ? 'It stays' : 'They stay'} in the download folder.</small>
            </span>
          </label>
          <label className={deleteFiles ? 'chosen danger' : undefined}>
            <input type="radio" name="xr-files" checked={deleteFiles} onChange={() => setDeleteFiles(true)} />
            <span>
              <strong>Delete {fileWord} permanently</strong>
              <small>From disk, not to the Trash. This cannot be undone.</small>
            </span>
          </label>
        </fieldset>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <footer>
        <button className="btn" autoFocus data-autofocus disabled={busy} onClick={close}>
          Cancel
        </button>
        <button className={'btn ' + (deleteFiles ? 'destructive' : 'primary')} disabled={busy} onClick={remove}>
          {busy ? 'Removing…' : deleteFiles ? 'Remove and delete ' + fileWord : 'Remove from queue'}
        </button>
      </footer>
    </Modal>
  );
}

function LimitField({
  label,
  value,
  set,
  id,
}: {
  label: string;
  value: string;
  set: (value: string) => void;
  id: string;
}) {
  const meaning = limitMeaning(value);
  return (
    <div className="xt-limit">
      <label className="xt-label" htmlFor={id}>
        {label}
      </label>
      <div className="xt-field">
        <span className="xt-input">
          <input
            id={id}
            type="number"
            min="0"
            step="any"
            placeholder="Engine default"
            value={value}
            aria-describedby={id + '-meaning'}
            onChange={(e) => set(e.target.value)}
          />
          <span aria-hidden="true">KiB/s</span>
        </span>
        <span className="xt-presets">
          <button type="button" aria-pressed={value.trim() === ''} onClick={() => set('')}>
            Engine default
          </button>
          <button type="button" aria-pressed={value.trim() !== '' && Number(value) === 0} onClick={() => set('0')}>
            Unlimited
          </button>
        </span>
      </div>
      <p className={'xt-meaning' + (meaning === null ? ' invalid' : '')} id={id + '-meaning'}>
        {meaning ?? 'Enter a number of KiB/s, 0 for unlimited, or leave it empty.'}
      </p>
    </div>
  );
}

export function TorrentLimitsD({
  job,
  close,
  down,
  setDown,
  up,
  setUp,
  error,
  busy,
  save,
}: {
  job: Job;
  close: () => void;
  down: string;
  setDown: (value: string) => void;
  up: string;
  setUp: (value: string) => void;
  error: string;
  busy: boolean;
  save: (e: React.FormEvent) => void;
}) {
  return (
    <Modal
      title="Torrent limits"
      icon={<SlidersHorizontal size={18} />}
      onClose={close}
      className="xd-dialog xd-limits"
      subtitle={job.filename}
    >
      <form onSubmit={save}>
        <LimitField label="Download" id={job.id + '-down'} value={down} set={setDown} />
        <LimitField label="Upload" id={job.id + '-up'} value={up} set={setUp} />
        <p className="xt-when">
          These limits are for this torrent only. {limitTiming(job.status)}
        </p>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <footer>
          <button type="button" className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy}>
            Save limits
          </button>
        </footer>
      </form>
    </Modal>
  );
}

export function AboutD({
  close,
  rows,
  loaded,
  error,
}: {
  close: () => void;
  rows: [string, string | null | undefined][];
  loaded: boolean;
  error: string;
}) {
  const [copied, setCopied] = useState('');
  return (
    <Modal title="About FLUX" icon={<Info size={18} />} onClose={close} dismissable className="xd-dialog xd-about">
      <div className="xa-lockup">
        <FluxMark size={40} />
        <div>
          <FluxWordmark height={18} />
          <p>Control the flow.</p>
        </div>
        <span className="xa-version">
          <small>Version</small>
          {__FLUX_VERSION__}
        </span>
      </div>
      <h3 className="xa-label">Components</h3>
      {error ? (
        <p className="xa-unavailable">Engine details are unavailable: {error}</p>
      ) : (
        <dl className="xa-components">
          {rows.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd className={loaded && !value ? 'missing' : undefined}>{loaded ? value || 'Not installed' : '…'}</dd>
            </div>
          ))}
        </dl>
      )}
      <footer>
        <span className="xa-links">
          <a href="https://github.com/0xakikp/flux" target="_blank" rel="noreferrer">
            Source on GitHub
          </a>
          <span aria-hidden="true">·</span>
          <span>Formerly Kelex</span>
        </span>
        <span className="xa-copied" role="status">
          {copied}
        </span>
        {loaded && !error && (
          <button
            className="btn"
            type="button"
            onClick={() =>
              navigator.clipboard.writeText(versionsText(__FLUX_VERSION__, rows)).then(
                () => setCopied('Copied'),
                (err: Error) => setCopied('Could not copy: ' + err.message),
              )
            }
          >
            Copy versions
          </button>
        )}
        <button className="btn primary" type="button" data-autofocus onClick={close}>
          Done
        </button>
      </footer>
    </Modal>
  );
}

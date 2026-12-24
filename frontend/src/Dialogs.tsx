import { useState } from 'react';
import { FolderOpen, Puzzle, SlidersHorizontal, Trash2 } from 'lucide-react';
import { isTauri, jobPath, request } from './api';
import { size, statusLabel, type Job } from './downloads';
import { limitMeaning, limitTiming } from './dialogModel';
import { NewDownload } from './NewDownload';
import { Modal } from './Modal';
import { ConnectedBrowsers } from './Pairing';
import { useAddDownload, type AddDownloadProps } from './useAddDownload';

export { Modal };

type DialogProps = { close: () => void; notify: (message: string) => void };
/** New download: links, what the engine found, then the options (NewDownload.tsx), on useAddDownload's state. */
export function AddDownload(props: AddDownloadProps) {
  const state = useAddDownload(props);
  return <NewDownload {...props} state={state} />;
}

/** A transfer as Remove lists it: its state, and its size or how far it got. */
function removalNote(job: Job) {
  if (job.status === 'completed') return 'Completed' + (job.size ? ' · ' + size(job.size) : '');
  const progress = Number.isFinite(job.progress) && job.progress > 0 ? ' at ' + Math.floor(job.progress) + '%' : '';
  return statusLabel(job) + progress;
}

/** Remove: the transfers it acts on, each with its state, and what happens to their files. */
export function RemoveTransfers({
  jobs,
  busy,
  close,
  confirm,
}: {
  jobs: Job[];
  busy: boolean;
  close: () => void;
  confirm: (fileIds: string[]) => Promise<string | undefined>;
}) {
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [error, setError] = useState('');
  // Finished transfers with a file on disk.
  const files = jobs.filter((j) => j.status === 'completed' && j.outputPath);
  const remove = async () => {
    setError('');
    setError((await confirm(deleteFiles ? files.map((j) => j.id) : [])) || '');
  };
  const plural = jobs.length === 1 ? 'transfer' : 'transfers';
  const active = jobs.filter((j) => ['queued', 'downloading', 'seeding'].includes(j.status)).length;
  const shown = jobs.slice(0, 5);
  const fileWord = files.length === 1 ? 'file' : files.length + ' files';
  return (
    <Modal
      title={'Remove ' + jobs.length + ' ' + plural + '?'}
      icon={<Trash2 size={20} />}
      onClose={close}
      className="dialog-remove"
      subtitle={
        (jobs.length === 1 ? 'It leaves' : 'They leave') + ' the queue. Files on disk are kept unless you choose otherwise.'
      }
    >
      <ul className="remove-list" aria-label={'Transfers to remove'}>
        {shown.map((job) => (
          <li key={job.id}>
            <span className="remove-name">{job.filename}</span>
            <span className="remove-note">{removalNote(job)}</span>
          </li>
        ))}
        {jobs.length > shown.length && <li className="remove-more">{jobs.length - shown.length} more</li>}
      </ul>
      {active > 0 && (
        <p className="remove-stop">
          <i aria-hidden="true" />
          {active === 1 ? 'One of them is active and will stop.' : active + ' of them are active and will stop.'}
        </p>
      )}
      {files.length > 0 && (
        <fieldset className="remove-files" disabled={busy}>
          <legend>Files on disk</legend>
          <label className={!deleteFiles ? 'chosen' : undefined}>
            <input type="radio" name="remove-files" checked={!deleteFiles} onChange={() => setDeleteFiles(false)} />
            <span>
              <strong>Keep {files.length === 1 ? 'the file' : 'the files'}</strong>
              <small>{files.length === 1 ? 'It stays' : 'They stay'} in the download folder.</small>
            </span>
          </label>
          <label className={deleteFiles ? 'chosen danger' : undefined}>
            <input type="radio" name="remove-files" checked={deleteFiles} onChange={() => setDeleteFiles(true)} />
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
        <button className={'btn ' + (deleteFiles ? 'destructive' : 'primary')} disabled={busy} onClick={() => void remove()}>
          {busy ? 'Removing…' : deleteFiles ? 'Remove and delete ' + fileWord : 'Remove from queue'}
        </button>
      </footer>
    </Modal>
  );
}

export function Integration({ close }: { close: () => void }) {
  const [error, setError] = useState('');
  return (
    <Modal title="Browser extension" icon={<Puzzle size={20} />} onClose={close} dismissable>
      <p className="dialog-intro">Send files and videos from Brave, Chrome or Edge to this queue.</p>
      <ol className="install-steps">
        <li>
          Open your browser’s Extensions page and turn on <b>Developer mode</b>.
        </li>
        <li>
          Choose <b>Load unpacked</b> and select the FLUX <b>extension</b> folder.
        </li>
        <li>
          Open the extension and choose <b>Connect to FLUX</b>. Allow the request here when its code matches.
        </li>
        <li>
          Hover over a playing video and click <b>Download with FLUX</b>, or open the extension to choose a detected source. In extension settings, enable <b>Capture file links</b> to send file clicks to the desktop queue.
        </li>
      </ol>
      <ConnectedBrowsers />
      {error && <p className="form-error">{error}</p>}
      <footer>
        {isTauri && (
          <button
            className="btn"
            onClick={async () => {
              try {
                const { invoke } = await import('@tauri-apps/api/core');
                await invoke('show_extension');
              } catch (err) {
                setError(String(err));
              }
            }}
          >
            <FolderOpen size={16} />
            Show extension folder
          </button>
        )}
        <button className="btn primary" onClick={close}>
          Done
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
    <div className="limit-limit">
      <label className="limit-label" htmlFor={id}>
        {label}
      </label>
      <div className="limit-field">
        <span className="limit-input">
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
        <span className="limit-presets">
          <button type="button" aria-pressed={value.trim() === ''} onClick={() => set('')}>
            Engine default
          </button>
          <button type="button" aria-pressed={value.trim() !== '' && Number(value) === 0} onClick={() => set('0')}>
            Unlimited
          </button>
        </span>
      </div>
      <p className={'limit-meaning' + (meaning === null ? ' invalid' : '')} id={id + '-meaning'}>
        {meaning ?? 'Enter a number of KiB/s, 0 for unlimited, or leave it empty.'}
      </p>
    </div>
  );
}

/** Torrent limits: each limit with its unit, quick choices and what the typed value means. */
export function TorrentLimits({ job, close, notify }: DialogProps & { job: Job }) {
  const [down, setDown] = useState(job.torrentDownloadLimit === undefined ? '' : String(job.torrentDownloadLimit / 1024));
  const [up, setUp] = useState(job.torrentUploadLimit === undefined ? '' : String(job.torrentUploadLimit / 1024));
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const bytes = (s: string) => (s.trim() === '' ? null : Math.round(Number(s) * 1024));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await request(jobPath(job.id, 'limits'), 'PATCH', { download: bytes(down), upload: bytes(up) });
      notify('Torrent limits saved. They apply on the next start or resume.');
      close();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Torrent limits"
      icon={<SlidersHorizontal size={20} />}
      onClose={close}
      className="dialog-limits"
      subtitle={job.filename}
    >
      <form onSubmit={(e) => void save(e)}>
        <LimitField label="Download" id={job.id + '-down'} value={down} set={setDown} />
        <LimitField label="Upload" id={job.id + '-up'} value={up} set={setUp} />
        <p className="limit-when">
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


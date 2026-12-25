import { useEffect, useRef, useState } from 'react';
import { Check, FolderOpen, Puzzle, SlidersHorizontal, Trash2 } from 'lucide-react';
import { isTauri, jobPath, request } from './api';
import { size, statusLabel, type Job } from './downloads';
import { limitMeaning, limitTiming } from './dialogModel';
import { NewDownload } from './NewDownload';
import { Modal } from './Modal';
import { ConnectedBrowsers, PairingDecision } from './Pairing';
import { refreshPairing, useInlinePairing, usePairing } from './pairingStore';
import { setupSteps } from './pairingModel';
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
      icon={<Trash2 size={18} />}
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

/**
 * Setting up FLUX Capture as a stepper: the browser's extensions page, Load unpacked, then
 * connect. The last step is live: it waits for the extension's request (GET /clients, and the
 * engine's pair.request message) and then shows the code to compare, with Allow and Deny.
 */
export function Integration({ close, notify }: { close: () => void; notify: (message: string) => void }) {
  const [error, setError] = useState('');
  const { pending, clients, reachable } = usePairing();
  useInlinePairing();
  const [allowed, setAllowed] = useState('');
  const known = useRef<Set<string> | null>(null);
  // The engine is asked again every few seconds while the dialog is open, so a browser connected
  // or a request answered elsewhere (flx clients) shows here too.
  useEffect(() => {
    void refreshPairing();
    const timer = setInterval(() => void refreshPairing(), 3000);
    return () => clearInterval(timer);
  }, []);
  // A browser that appears while the dialog is open was just allowed: the last step is done.
  useEffect(() => {
    if (!clients) return;
    if (known.current) {
      const added = clients.find((c) => !known.current!.has(c.id));
      if (added) setAllowed(added.name);
    }
    known.current = new Set(clients.map((c) => c.id));
  }, [clients]);
  const request = pending[0];
  const steps = setupSteps({ reachable: !!reachable, pending: !!request, connected: clients?.length ?? 0, allowed: !!allowed });
  const step = (n: 0 | 1 | 2) => ({ 'data-state': steps[n], 'aria-current': steps[n] === 'current' ? ('step' as const) : undefined });
  return (
    <Modal
      title="Browser extension"
      className="dialog-extension"
      subtitle="FLUX Capture sends links and videos from Brave, Chrome or Edge to this queue."
      icon={<Puzzle size={21} />}
      onClose={close}
      dismissable={!request}
    >
      <ol className="setup-steps">
        <li {...step(0)}>
          <span className="setup-mark" aria-hidden="true">
            {steps[0] === 'done' ? <Check size={13} strokeWidth={2.4} /> : 1}
          </span>
          <div className="setup-body">
            <h3>Open your browser’s extensions page</h3>
            <p>
              Go to <code>chrome://extensions</code>, <code>brave://extensions</code> or <code>edge://extensions</code>{' '}
              and turn on <b>Developer mode</b>.
            </p>
          </div>
        </li>
        <li {...step(1)}>
          <span className="setup-mark" aria-hidden="true">
            {steps[1] === 'done' ? <Check size={13} strokeWidth={2.4} /> : 2}
          </span>
          <div className="setup-body">
            <h3>Load unpacked</h3>
            <p>
              Choose <b>Load unpacked</b> and select FLUX’s <b>extension</b> folder.
            </p>
            {isTauri && (
              <button
                className="btn small"
                type="button"
                onClick={async () => {
                  setError('');
                  try {
                    const { invoke } = await import('@tauri-apps/api/core');
                    await invoke('show_extension');
                  } catch (err) {
                    setError(String(err));
                  }
                }}
              >
                <FolderOpen size={14} />
                Show extension folder
              </button>
            )}
            {error && <p className="form-error">{error}</p>}
          </div>
        </li>
        <li {...step(2)}>
          <span className="setup-mark" aria-hidden="true">
            {steps[2] === 'done' ? <Check size={13} strokeWidth={2.4} /> : 3}
          </span>
          <div className="setup-body">
            <h3>Connect</h3>
            {request ? (
              <>
                <p>
                  <b>{request.name}</b> asks to send links to FLUX
                  {pending.length > 1 ? ' (1 of ' + pending.length + ' requests)' : ''}.
                </p>
                <PairingDecision pairing={request} notify={notify} />
              </>
            ) : allowed ? (
              <p className="setup-live" data-state="done" role="status">
                {allowed} is connected. Hover over a playing video and choose <b>Download with FLUX</b>, or open the
                extension to send what the page found.
              </p>
            ) : reachable === false ? (
              <p className="setup-live" data-state="offline" role="status">
                FLUX’s engine is not answering, so the extension cannot connect yet.
              </p>
            ) : (
              <p className="setup-live" data-state="waiting" role="status">
                Open FLUX Capture and choose <b>Connect to FLUX</b>. Its request appears here with a code to compare.
              </p>
            )}
          </div>
        </li>
      </ol>
      <ConnectedBrowsers />
      <p className="hint setup-capture">
        To send ordinary clicks on file links to FLUX, turn on <b>Capture file links</b> in the extension’s settings.
      </p>
      <footer>
        <button className="btn primary" onClick={close} data-autofocus={!request || undefined}>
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
      icon={<SlidersHorizontal size={18} />}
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


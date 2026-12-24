import { useState } from 'react';
import {
  ArrowDownToLine,
  FolderOpen,
  Link2,
  Puzzle,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { isTauri, jobPath, request } from './api';
import { size, type Job } from './downloads';
import { useShownDirection } from './explore/direction';
import { RemoveTransfersD, TorrentLimitsD } from './explore/DialogsD';
import { NewDownloadD } from './explore/NewDownloadD';
import { Modal } from './Modal';
import { ConnectedBrowsers } from './Pairing';
import { useAddDownload, type AddDownloadProps, type AddDownloadState } from './useAddDownload';

export { Modal };

type DialogProps = { close: () => void; notify: (message: string) => void };
export function AddDownload(props: AddDownloadProps) {
  const direction = useShownDirection();
  const state = useAddDownload(props);
  // Direction D (design review) lays out the same state as links, the source, then the options.
  if (direction === 'd') return <NewDownloadD {...props} state={state} />;
  return <CurrentAddDownload {...props} state={state} />;
}

function CurrentAddDownload({
  tor,
  canImport,
  shortLink,
  close,
  state,
}: AddDownloadProps & { state: AddDownloadState }) {
  const {
    url,
    mode,
    remaining,
    leaving,
    setLeaving,
    dismiss,
    torrent,
    droppedFile,
    quality,
    format,
    setFormat,
    route,
    setRoute,
    busy,
    error,
    resolved,
    info,
    waiting,
    inspectable,
    torrentLink,
    single,
    submit,
    addRest,
  } = state;
  return (
    <Modal title={shortLink?'Download a Short or Reel':'New download'} icon={<Link2 size={21} />} onClose={dismiss}>
      <form onSubmit={submit}>
        {mode === 'local' ? (
          <label>
            Torrent file
            <input
              type="file"
              accept=".torrent,application/x-bittorrent"
              required={!torrent}
              onChange={(e) => state.chooseTorrent(e.target.files?.[0] || null)}
            />
            {droppedFile && torrent && <span className="hint">Dropped: {torrent.name}</span>}
          </label>
        ) : (
          <label>
            Download links
            <textarea
              autoFocus
              data-autofocus
              rows={3}
              placeholder={shortLink?'Paste a YouTube Short or Instagram Reel link':'Paste a file, video or magnet link'}
              value={url}
              onChange={(e) => state.changeUrl(e.target.value)}
              required
            />
          </label>
        )}
        {mode !== 'local' && (
          <p className="hint">
            Paste one link per line.
            {canImport && ' To open a .torrent file, change the download type below.'}
          </p>
        )}
        {mode !== 'local' && /\s/.test(single) && (
          <button
            className="text-action"
            type="button"
            onClick={state.reviewEach}
          >
            Review each link before adding
          </button>
        )}
        {remaining.length > 0 && (
          <p className="hint">{remaining.length} more to review after this link.</p>
        )}
        <label>
          Download type
          <select
            value={mode}
            onChange={(e) => state.changeMode(e.target.value)}
          >
            <option value="auto">Detect automatically</option>
            <option value="youtube">Video page or stream</option>
            <option value="http">Direct file</option>
            <option value="torrent">Torrent link</option>
            <option value="local" disabled={!canImport}>
              Torrent file from device
            </option>
          </select>
        </label>
        {waiting && (
          <p className="source-inspection" role="status">
            Reading the source name and available formats…
          </p>
        )}
        {inspectable && info && (
          <div className="source-inspection">
            <strong>{info.title}</strong>
            <small>
              {info.kind === 'video'
                ? 'Video' +
                  (info.duration
                    ? ' · ' +
                      Math.floor(info.duration / 60) +
                      ':' +
                      String(Math.floor(info.duration % 60)).padStart(2, '0')
                    : '')
                : 'Original file' + (info.size ? ' · ' + size(info.size) : '')}
            </small>
          </div>
        )}
        {resolved?.error && (
          <p className="hint" role="status">
            Preview unavailable. {resolved.error}{' '}
            <button type="button" className="text-action" onClick={state.checkAgain}>
              Check again
            </button>
          </p>
        )}
        {info?.kind === 'video' && (
          <div className="form-pair">
            <label>
              Video quality
              <select
                value={quality}
                onChange={(e) => state.changeQuality(e.target.value)}
              >
                <option value="best">Best available</option>
                {(info.qualities || []).map((q) => (
                  <option value={q.value} key={q.value}>
                    {q.label}
                  </option>
                ))}
                {info.hasAudio && <option value="audio">Audio only</option>}
              </select>
            </label>
            <label>
              Media output
              <select value={format} onChange={(e) => setFormat(e.target.value)}>
                {(quality === 'audio' ? ['mp3', 'm4a', 'flac', 'wav'] : ['', 'mp4', 'mkv', 'webm']).map(
                  (f) => (
                    <option key={f} value={f}>
                      {f.toUpperCase() || 'Original format'}
                    </option>
                  ),
                )}
              </select>
            </label>
          </div>
        )}
        {!torrentLink && (
          <label className="checkbox">
            <input type="checkbox" checked={route} onChange={(e) => setRoute(e.target.checked)} />
            Route through Tor{' '}
            <small>{tor === null ? 'Status unknown' : tor ? 'Available' : 'Tor offline'}</small>
          </label>
        )}
        {torrentLink && route && (
          <p className="hint">Torrents connect to peers directly. Tor is not used for them.</p>
        )}
        {!torrentLink && route && tor === false && (
          <p className="form-error">Start your Tor proxy to use this route.</p>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        {leaving ? (
          <div className="leave-review" role="alert">
            <p>
              {remaining.length === 1 ? '1 link has' : remaining.length + ' links have'} not been reviewed
              yet.
            </p>
            <footer>
              <button className="btn" type="button" autoFocus onClick={() => setLeaving(false)}>
                Keep reviewing
              </button>
              <button className="btn" type="button" onClick={close}>
                Discard {remaining.length === 1 ? 'it' : 'them'}
              </button>
              <button className="btn primary" type="button" disabled={busy} onClick={() => void addRest()}>
                {busy ? 'Adding…' : 'Add without review'}
              </button>
            </footer>
          </div>
        ) : (
          <footer>
            <button className="btn" type="button" onClick={dismiss}>
              Cancel
            </button>
            <button
              className="btn primary"
              disabled={state.blocked}
            >
              <ArrowDownToLine size={16} />
              {busy ? 'Adding…' : resolved?.error ? 'Add with automatic detection' : 'Add download'}
            </button>
          </footer>
        )}
      </form>
    </Modal>
  );
}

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
  const direction = useShownDirection();
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [error, setError] = useState('');
  const files = jobs.filter((j) => j.status === 'completed' && j.outputPath);
  const plural = jobs.length === 1 ? 'transfer' : 'transfers';
  const remove = async () => {
    setError('');
    setError((await confirm(deleteFiles ? files.map((j) => j.id) : [])) || '');
  };
  // Direction D (design review): the same choice, laid out as the list it acts on and two options.
  if (direction === 'd')
    return (
      <RemoveTransfersD
        jobs={jobs}
        files={files}
        busy={busy}
        close={close}
        deleteFiles={deleteFiles}
        setDeleteFiles={setDeleteFiles}
        error={error}
        remove={() => void remove()}
      />
    );
  return (
    <Modal
      title={'Remove ' + jobs.length + ' ' + plural + '?'}
      icon={<Trash2 size={20} />}
      onClose={close}
    >
      <p className="dialog-intro">
        {jobs.length === 1 ? <b>{jobs[0].filename}</b> : 'These ' + jobs.length + ' transfers'} will be
        removed from the queue.
        {jobs.some((j) => ['queued', 'downloading', 'seeding'].includes(j.status)) &&
          ' Active downloads will stop.'}{' '}
        Files on disk are kept by default.
      </p>
      {files.length > 0 && (
        <label className="checkbox delete-option">
          <input
            type="checkbox"
            checked={deleteFiles}
            disabled={busy}
            onChange={(e) => setDeleteFiles(e.target.checked)}
          />
          Also permanently delete {files.length} completed {files.length === 1 ? 'file' : 'files'} from
          disk
        </label>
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
        <button
          className={'btn ' + (deleteFiles ? 'destructive' : 'primary')}
          disabled={busy}
          onClick={remove}
        >
          {busy ? 'Removing…' : deleteFiles ? 'Remove and delete files' : 'Remove from queue'}
        </button>
      </footer>
    </Modal>
  );
}

export function Integration({ close }: { close: () => void }) {
  const [error, setError] = useState('');
  return (
    <Modal title="Browser extension" icon={<Puzzle size={21} />} onClose={close} dismissable>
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

export function TorrentLimits({job,close,notify}:DialogProps & {job:Job}) {
  const [down,setDown]=useState(job.torrentDownloadLimit===undefined?'':String(job.torrentDownloadLimit/1024));
  const [up,setUp]=useState(job.torrentUploadLimit===undefined?'':String(job.torrentUploadLimit/1024));
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  const direction=useShownDirection();
  const bytes=(s:string)=>s.trim()===''?null:Math.round(Number(s)*1024);
  const save=async (e:React.FormEvent)=>{e.preventDefault();setBusy(true);try {
      await request(jobPath(job.id, 'limits'),'PATCH',{download:bytes(down),upload:bytes(up)});
      notify('Torrent limits saved. They apply on the next start or resume.');close();
    }catch(err){setError((err as Error).message);}finally{setBusy(false);}};
  // Direction D (design review): each limit with its unit, quick choices and what it means.
  if (direction==='d')
    return <TorrentLimitsD job={job} close={close} down={down} setDown={setDown} up={up} setUp={setUp} error={error} busy={busy} save={(e)=>void save(e)}/>;
  return <Modal title="Torrent limits" icon={<SlidersHorizontal size={18}/>} onClose={close}>
    <form onSubmit={save}>
      <p className="hint">{job.filename}</p>
      <label>Download limit (KiB/s)<input type="number" min="0" step="any" placeholder="Engine default" value={down} onChange={e=>setDown(e.target.value)}/></label>
      <label>Upload limit (KiB/s)<input type="number" min="0" step="any" placeholder="Engine default" value={up} onChange={e=>setUp(e.target.value)}/></label>
      <p className="hint">Leave blank to use the engine default, or enter 0 for unlimited. Limits apply on the next start or resume.</p>
      {error && <p role="alert" className="form-error">{error}</p>}
      <footer><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={busy}>Save limits</button></footer>
    </form>
  </Modal>;
}

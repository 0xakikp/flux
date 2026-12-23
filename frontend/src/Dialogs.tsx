import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDownToLine,
  Check,
  FolderOpen,
  Link2,
  Puzzle,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { isTauri, jobPath, request, importTorrent } from './api';
import { size, type Config, type Job } from './downloads';
import { ConnectedBrowsers } from './Pairing';
import { formatRate, parseRate } from './rate';

export function Modal({
  title,
  icon,
  onClose,
  dismissable = false,
  children,
}: {
  title: string;
  icon: ReactNode;
  onClose: () => void;
  /** Close on a click outside the dialog. Only for dialogs with nothing to lose. */
  dismissable?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const pressedOutside = useRef(false);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const outside = (e: { target: EventTarget; clientX: number; clientY: number }) => {
    const el = ref.current;
    if (!el || e.target !== el) return false;
    const b = el.getBoundingClientRect();
    return e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom;
  };
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby={heading}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        pressedOutside.current = dismissable && outside(e);
      }}
      onClick={(e) => {
        // A drag that starts inside (selecting text in a field) and ends outside
        // must not close the dialog: both the press and the click have to be outside.
        if (pressedOutside.current && outside(e)) onClose();
        pressedOutside.current = false;
      }}
    >
      <header>
        <span className="dialog-icon">{icon}</span>
        <h2 id={heading}>{title}</h2>
        <button className="icon-btn close" onClick={onClose} aria-label="Close dialog">
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

type DialogProps = { close: () => void; notify: (message: string) => void };
interface SourceInfo {
  kind: 'video' | 'file';
  filename: string;
  title: string;
  size?: number;
  duration?: number;
  qualities?: { value: string; label: string }[];
  hasAudio?: boolean;
}
export function AddDownload({
  close,
  notify,
  tor,
  canImport,
  shortLink,
  canInspect,
  added,
  source,
}: DialogProps & {
  tor: boolean | null;
  shortLink?:boolean;
  canImport: boolean;
  canInspect: boolean;
  added: (id: string) => void;
  source?: Job | null;
}) {
  const [url, setUrl] = useState(source?.url || '');
  const [mode, setMode] = useState(shortLink || source?.type === 'youtube' ? 'youtube' : 'auto');
  const [remaining, setRemaining] = useState<string[]>([]);
  // Closing while links are still waiting for review asks first instead of dropping them.
  const [leaving, setLeaving] = useState(false);
  const dismiss = () => (remaining.length ? setLeaving(true) : close());
  const [torrent, setTorrent] = useState<File | null>(null);
  const [quality, setQuality] = useState('best');
  const [format, setFormat] = useState('');
  const [route, setRoute] = useState(!!source?.useTor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ key: string; info?: SourceInfo; error?: string }>();
  const [retry, setRetry] = useState(0);
  const single = url.trim();
  // aria2 cannot send peer traffic through Tor, so torrents never offer it.
  const torrentLink =
    mode === 'torrent' ||
    mode === 'local' ||
    /^magnet:/i.test(single) ||
    (URL.canParse(single) && /\.torrent$/i.test(new URL(single).pathname));
  const inspectable =
    canInspect &&
    ['auto', 'youtube', 'http'].includes(mode) &&
    /^https?:\/\//i.test(single) &&
    !/\s/.test(single) &&
    URL.canParse(single) &&
    !/\.torrent$/i.test(new URL(single).pathname) &&
    (!route || tor !== false);
  const key = JSON.stringify([single, mode, route, retry]);
  const resolved = result?.key === key ? result : undefined;
  const info = resolved?.info;
  const waiting = inspectable && !resolved;
  useEffect(() => {
    if (!inspectable) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const info = await request<SourceInfo>(
          '/downloads/inspect',
          'POST',
          { url: single, type: mode === 'auto' ? undefined : mode, useTor: route },
          controller.signal,
        );
        if (!controller.signal.aborted) setResult({ key, info });
      } catch (err) {
        if (!controller.signal.aborted) setResult({ key, error: (err as Error).message });
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, inspectable, single, mode, route]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || waiting) return;
    setError('');
    try {
      if (mode === 'local') {
        if (!torrent) return;
        if (torrent.size > 8 * 1024 * 1024) throw new Error('Choose a .torrent file up to 8 MB.');
        setBusy(true);
        const result = await importTorrent(torrent);
        added(result.download.id);
        notify(
          result.duplicate ? 'This torrent is already in your queue.' : 'Torrent added to the queue.',
        );
        close();
        return;
      }
      const links = url.trim().split(/\s+/);
      if (
        links.some((link) => {
          try {
            return !['http:', 'https:', 'magnet:'].includes(new URL(link).protocol);
          } catch {
            return true;
          }
        })
      )
        throw new Error('Enter a complete HTTP, HTTPS or magnet link on each line.');
      setBusy(true);
      const data = await request<{
        duplicate?: boolean;
        count?: number;
        skippedDuplicates?: number;
        id?: string;
        download?: { id: string };
        downloads?: { id: string }[];
      }>('/downloads', 'POST', {
        url,
        type: info?.kind === 'video' ? 'youtube' : mode !== 'auto' ? mode : undefined,
        filename: info?.filename,
        sourceFormat: info?.qualities?.some((q) => q.value === quality) ? quality : undefined,
        useTor: (route && !torrentLink) || undefined,
        quality:
          (mode === 'auto' || mode === 'youtube') &&
          (quality === 'audio' || (!info && quality !== 'best'))
            ? quality
            : undefined,
        format: (mode === 'auto' || mode === 'youtube') && format ? format : undefined,
      });
      const id = data.id || data.download?.id || data.downloads?.[0]?.id;
      if (id) added(id);
      notify(
        data.duplicate
          ? 'This download is already in your queue.'
          : data.count !== undefined
            ? data.count + ' added · ' + data.skippedDuplicates + ' already queued'
            : 'Download added to the queue.',
      );
      if (remaining.length) {
        setUrl(remaining[0]);
        setRemaining(remaining.slice(1));
        setMode('auto');
        setQuality('best');
        setFormat('');
      } else close();
    } catch (err) {
      setError(String((err as Error).message));
    } finally {
      setBusy(false);
    }
  }
  async function addRest() {
    setBusy(true);
    setError('');
    try {
      const data = await request<{ count?: number; skippedDuplicates?: number; id?: string }>(
        '/downloads',
        'POST',
        { url: remaining.join('\n') },
      );
      notify(
        data.count !== undefined
          ? data.count + ' added · ' + data.skippedDuplicates + ' already queued'
          : 'Download added to the queue.',
      );
      close();
    } catch (err) {
      setLeaving(false);
      setError(String((err as Error).message));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={shortLink?'Download a Short or Reel':'New download'} icon={<Link2 size={21} />} onClose={dismiss}>
      <form onSubmit={submit}>
        {mode === 'local' ? (
          <label>
            Torrent file
            <input
              type="file"
              accept=".torrent,application/x-bittorrent"
              required
              onChange={(e) => setTorrent(e.target.files?.[0] || null)}
            />
          </label>
        ) : (
          <label>
            Download links
            <textarea
              autoFocus
              rows={3}
              placeholder={shortLink?'Paste a YouTube Short or Instagram Reel link':'Paste a file, video or magnet link'}
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setQuality('best');
                setFormat('');
              }}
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
            onClick={() => {
              const [first, ...rest] = single.split(/\s+/);
              setUrl(first);
              setRemaining(rest);
              setQuality('best');
              setFormat('');
            }}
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
            onChange={(e) => {
              setMode(e.target.value);
              setQuality('best');
              setFormat('');
              setError('');
              setTorrent(null);
            }}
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
            <button type="button" className="text-action" onClick={() => setRetry(retry + 1)}>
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
                onChange={(e) => {
                  setQuality(e.target.value);
                  setFormat(e.target.value === 'audio' ? 'mp3' : '');
                }}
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
              disabled={
                busy || waiting || (mode === 'local' ? !torrent : !url.trim() || (route && !torrentLink && tor === false))
              }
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
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [error, setError] = useState('');
  const files = jobs.filter((j) => j.status === 'completed' && j.outputPath);
  const plural = jobs.length === 1 ? 'transfer' : 'transfers';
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
        <button className="btn" autoFocus disabled={busy} onClick={close}>
          Cancel
        </button>
        <button
          className={'btn ' + (deleteFiles ? 'destructive' : 'primary')}
          disabled={busy}
          onClick={async () => {
            setError('');
            setError((await confirm(deleteFiles ? files.map((j) => j.id) : [])) || '');
          }}
        >
          {busy ? 'Removing…' : deleteFiles ? 'Remove and delete files' : 'Remove from queue'}
        </button>
      </footer>
    </Modal>
  );
}

export function Settings({
  close,
  about,
  notify,
  config,
  tor,
  saved,
}: DialogProps & { about: () => void; config: Config | null; tor: boolean | null; saved: (limit: number,highThroughput?: boolean, uploadLimit?:string) => void }) {
  const [updating, setUpdating] = useState(false);
  const [fast,setFast] = useState(config?.highThroughput ?? true);
  const storedUpload = parseRate(config?.uploadLimit ?? '1K', '');
  const [uploadLimit, setUploadLimit] = useState(
    storedUpload === null ? config?.uploadLimit || '1K' : formatRate(storedUpload),
  );
  const [limit, setLimit] = useState(formatRate(config?.limitBps || 0));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Engine settings" icon={<SlidersHorizontal size={21} />} onClose={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          // A bare number means MB/s in both fields; the engine gets an explicit unit.
          const down = parseRate(limit || 'off', 'M');
          const up = config?.uploadLimit === undefined ? 0 : parseRate(uploadLimit || 'off', 'M');
          if (down === null || up === null) {
            setError('Use a limit such as 500K, 1.5M or off.');
            return;
          }
          setBusy(true);
          try {
            const result = await request<{ limitBps: number; highThroughput?:boolean; uploadLimit?:string }>('/system/speed-limit', 'POST', {
              uploadLimit: config?.uploadLimit === undefined ? undefined : formatRate(up),
              limit: formatRate(down),
              highThroughput: config?.highThroughput === undefined ? undefined : fast,
            });
            saved(result.limitBps,result.highThroughput,result.uploadLimit);
            notify('Transfer settings saved.');
            close();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Download folder
          <input readOnly value={config?.downloadDir || 'Unavailable'} />
        </label>
        <label>
          Speed limit per transfer
          <input value={limit} onChange={(e) => setLimit(e.target.value)} />
        </label>
        {config?.uploadLimit !== undefined && <label>Torrent upload limit per transfer
          <input value={uploadLimit} onChange={e=>setUploadLimit(e.target.value)} />
        </label>}
        <p className="hint">Use 500K, 1.5M, 2G or off; a number alone means MB/s. Applies when a transfer starts or resumes.</p>
        {config?.highThroughput !== undefined && <label>Bandwidth mode
          <select value={fast?'fast':'balanced'} onChange={e=>setFast(e.target.value==='fast')}>
            <option value="fast">Maximize throughput</option><option value="balanced">Balanced</option>
          </select>
          <small className="hint">Up to 16 file connections or 8 stream fragments in parallel. Applies when a transfer starts or resumes.</small>
        </label>}
        <div className="option-line">
          <span>Video extractor</span>
          <button type="button" className="btn small" disabled={updating} onClick={async () => {
            setUpdating(true); setError('');
            try {
              const result = await request<{ version: string }>('/system/extractor/update', 'POST');
              notify('Video extractor is up to date (' + result.version + ').');
            } catch (err) { setError((err as Error).message); }
            finally { setUpdating(false); }
          }}>{updating ? 'Checking…' : 'Check for updates'}</button>
        </div>
        <div className="option-line">
          <span>Tor proxy</span>
          <strong>{tor === null ? 'Unknown' : tor ? 'Available' : 'Offline'}</strong>
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button className="btn about-link" type="button" onClick={about}>
            About FLUX
          </button>
          <button className="btn" type="button" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy}>
            <Check size={16} />
            Save settings
          </button>
        </footer>
      </form>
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
  const bytes=(s:string)=>s.trim()===''?null:Math.round(Number(s)*1024);
  return <Modal title="Torrent limits" icon={<SlidersHorizontal size={18}/>} onClose={close}>
    <form onSubmit={async e=>{e.preventDefault();setBusy(true);try {
      await request(jobPath(job.id, 'limits'),'PATCH',{download:bytes(down),upload:bytes(up)});
      notify('Torrent limits saved. They apply on the next start or resume.');close();
    }catch(err){setError((err as Error).message);}finally{setBusy(false);}}}>
      <p className="hint">{job.filename}</p>
      <label>Download limit (KiB/s)<input type="number" min="0" step="any" placeholder="Engine default" value={down} onChange={e=>setDown(e.target.value)}/></label>
      <label>Upload limit (KiB/s)<input type="number" min="0" step="any" placeholder="Engine default" value={up} onChange={e=>setUp(e.target.value)}/></label>
      <p className="hint">Leave blank to use the engine default, or enter 0 for unlimited. Limits apply on the next start or resume.</p>
      {error && <p role="alert" className="form-error">{error}</p>}
      <footer><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={busy}>Save limits</button></footer>
    </form>
  </Modal>;
}

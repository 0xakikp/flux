import { useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { TabList } from './Tabs';
import { tabPanel } from './tabModel';
import {
  ArrowRight,
  AudioLines,
  Crop,
  FilePlus2,
  Film,
  FolderOpen,
  Link2,
  Scissors,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import { apiUrl, authHeaders, mediaUrl as ticketedUrl, request } from './api';
import { kind, type Job } from './downloads';
import { defaults, useTracks } from './layout';
import { ResizeHandle } from './ResizeHandle';
import './MediaStudio.css';

type Source = {
  id: string;
  name: string;
  duration: number;
  width: number;
  height: number;
  video: string | null;
  audio: string | null;
};
type Format = { id: string; type: 'video' | 'audio' };
type Tool = 'Convert' | 'Audio cutter' | 'Reframe';
const tools = [
  { name: 'Convert', icon: SlidersHorizontal },
  { name: 'Audio cutter', icon: Scissors },
  { name: 'Reframe', icon: Crop },
] as const;
const ratios = ['9:16', '4:5', '1:1', '16:9', '4:3', '3:2', '2:3'];
function time(seconds: number) {
  const whole = Math.floor(seconds);
  return [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60]
    .slice(whole >= 3600 ? 0 : 1)
    .map((v, i) => (i ? String(v).padStart(2, '0') : v))
    .join(':');
}
function release(id?: string) {
  if (id) void request('/convert/source/' + encodeURIComponent(id), 'DELETE').catch(() => {});
}
type Props = {
  jobs: Job[];
  share: number;
  resize: (fraction: number) => void;
  folder?: string;
  seed?: Job;
  shortLink: () => void;
  showJob: (id: string) => void;
  active: boolean;
};
export function MediaStudio({ jobs, folder, seed, shortLink, showJob, active, share, resize }: Props) {
  const tracks = useTracks(
    ['source', 'settings'] as const,
    { source: 305, settings: 245 },
    { source: share, settings: 1 - share },
  );
  const [tool, setTool] = useState<Tool>('Convert');
  const tabs = useId();
  const [source, setSource] = useState<Source>();
  const [mediaUrl, setMediaUrl] = useState('');
  const [formats, setFormats] = useState<Format[]>([]);
  const [format, setFormat] = useState('mp4');
  const [quality, setQuality] = useState('medium');
  const [ratio, setRatio] = useState('9:16'),
    [zoom, setZoom] = useState(1),
    [x, setX] = useState(0.5),
    [y, setY] = useState(0.5);
  const [at, setAt] = useState(0),
    [frameAt, setFrameAt] = useState(0);
  const [start, setStart] = useState('0'),
    [end, setEnd] = useState('0');
  const [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [catalogError, setCatalogError] = useState('');
  const [dragging, setDragging] = useState(false),
    [last, setLast] = useState(''),
    [playError, setPlayError] = useState(false);
  const picker = useRef<HTMLInputElement>(null),
    player = useRef<HTMLMediaElement | null>(null);
  const current = useRef<{ id?: string; blob?: string }>({});
  const ticket = useRef(0),
    abort = useRef<AbortController | undefined>(undefined);
  const drag = useRef<{ left: number; top: number; x: number; y: number } | null>(null);
  const latestJob = jobs.find((j) => j.id === last);
  const eligible = jobs.filter(
    (j) => j.status === 'completed' && j.outputPath && ['Audio', 'Videos'].includes(kind(j)),
  );

  useEffect(() => {
    if (!active) {
      player.current?.pause();
      return;
    }
    const ctl = new AbortController();
    request<{ formats: Format[] }>('/convert/formats', 'GET', undefined, ctl.signal)
      .then((r) => {
        if (!Array.isArray(r.formats))
          throw new Error(
            'This engine version has no Media Studio. Close the older engine and reopen FLUX.',
          );
        setFormats(r.formats);
        setCatalogError('');
      })
      .catch((err) => {
        if (!ctl.signal.aborted)
          setCatalogError(
            /route.*not found/i.test(err.message)
              ? 'This engine version has no Media Studio. Close the older engine and reopen FLUX.'
              : err.message,
          );
      });
    return () => ctl.abort();
  }, [active]);
  useEffect(
    () => () => {
      ticket.current++;
      abort.current?.abort();
      release(current.current.id);
      if (current.current.blob) URL.revokeObjectURL(current.current.blob);
    },
    [],
  );
  useEffect(() => {
    const timer = setTimeout(() => setFrameAt(at), 160);
    return () => clearTimeout(timer);
  }, [at]);

  async function open(input: File | Job) {
    const seq = ++ticket.current;
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy('Opening source…');
    setError('');
    setDragging(false);
    let blob: string | undefined;
    try {
      let data: Source,
        playback = '';
      if (input instanceof File) {
        const response = await fetch(
          apiUrl('/api/v1/convert/source?name=' + encodeURIComponent(input.name)),
          {
            method: 'POST',
            headers: { ...authHeaders(), 'Content-Type': 'application/octet-stream' },
            body: input,
            signal: ctl.signal,
          },
        );
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.message || result.error || 'Could not read the source.');
        data = result;
        blob = URL.createObjectURL(input);
        playback = blob;
      } else {
        data = await request<Source>('/convert/source/download', 'POST', { id: input.id }, ctl.signal);
        if (folder && input.outputPath?.startsWith(folder + '/'))
          playback = ticketedUrl(
            '/api/v1/files/stream/' +
              input.outputPath
                .slice(folder.length + 1)
                .split('/')
                .map(encodeURIComponent)
                .join('/'),
          );
      }
      if (seq !== ticket.current) {
        release(data.id);
        if (blob) URL.revokeObjectURL(blob);
        return;
      }
      release(current.current.id);
      if (current.current.blob) URL.revokeObjectURL(current.current.blob);
      current.current = { id: data.id, blob };
      setMediaUrl(playback);
      setPlayError(false);
      setSource(data);
      setStart('0');
      setEnd(String(data.duration));
      setAt(0);
      setFrameAt(0);
      setZoom(1);
      setX(0.5);
      setY(0.5);
      setLast('');
    } catch (e) {
      if (seq === ticket.current) setError((e as Error).message);
    } finally {
      if (seq === ticket.current) setBusy('');
    }
  }
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  useEffect(() => {
    if (seed) void openRef.current(seed);
  }, [seed]);

  const allowed = formats
    .filter((f) =>
      tool === 'Audio cutter' ? f.type === 'audio' : tool === 'Reframe' ? f.type === 'video' : true,
    )
    .filter((f) => !source || (f.type === 'video' ? source.video : source.audio));
  const selected = allowed.find((f) => f.id === format)?.id || allowed[0]?.id || '';
  const [p, q] = ratio.split(':').map(Number);
  const unit = source ? 2 * Math.floor(Math.min(source.width / p, source.height / q) / zoom / 2) : 0;
  const cw = p * unit,
    ch = q * unit,
    left = source ? 2 * Math.round(((source.width - cw) * x) / 2) : 0,
    top = source ? 2 * Math.round(((source.height - ch) * y) / 2) : 0;
  const clipOk =
    start.trim() !== '' &&
    end.trim() !== '' &&
    Number(start) >= 0 &&
    Number(end) > Number(start) &&
    Number(end) <= (source?.duration || 0) + 0.001;
  const valid =
    !!source &&
    !!selected &&
    (tool !== 'Audio cutter' || clipOk) &&
    (tool !== 'Reframe' || (source.video && unit > 0));
  function move(event: ReactPointerEvent<HTMLDivElement>) {
    if (!drag.current || !source || !event.buttons) return;
    const box = event.currentTarget.getBoundingClientRect();
    const bounded = (v: number) => Math.max(0, Math.min(1, v));
    if (source.width > cw)
      setX(
        bounded(
          drag.current.x - ((event.clientX - drag.current.left) * cw) / box.width / (source.width - cw),
        ),
      );
    if (source.height > ch)
      setY(
        bounded(
          drag.current.y - ((event.clientY - drag.current.top) * ch) / box.height / (source.height - ch),
        ),
      );
  }
  async function exportFile() {
    if (!source || !valid || busy) return;
    setBusy('Starting export…');
    setError('');
    try {
      const job = await request<Job>('/convert', 'POST', {
        sourceId: source.id,
        outputFormat: selected,
        quality,
        ...(tool === 'Audio cutter' ? { start: Number(start), end: Number(end) } : {}),
        ...(tool === 'Reframe' ? { crop: { ratio, zoom, x, y } } : {}),
      });
      setLast(job.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  }
  const frameUrl = source?.video
    ? ticketedUrl(
        '/api/v1/convert/source/' +
          encodeURIComponent(source.id) +
          '/frame?at=' +
          Math.min(frameAt, Math.max(0, source.duration - 0.1)),
      )
    : '';
  const audition = tool === 'Audio cutter' && source?.audio;
  return (
    <main className="studio" hidden={!active}>
      <div className="content">
        <div className="heading">
          <div className="heading-summary">
            <h1>Media Studio</h1>
          </div>
          <button className="btn small" onClick={shortLink}>
            <Link2 size={14} /> Shorts &amp; Reels
          </button>
        </div>
        <TabList
          id={tabs}
          className="studio-tabs"
          label="Media tools"
          tabs={tools.map((t) => t.name)}
          selected={tool}
          select={(name) => {
            player.current?.pause();
            setTool(name);
            setError('');
          }}
          content={(name) => {
            const Icon = tools.find((t) => t.name === name)!.icon;
            return (
              <>
                <Icon size={15} />
                {name}
              </>
            );
          }}
        />
        <div
          {...tabPanel(tabs, tool)}
          className="studio-grid"
          ref={tracks.ref}
          style={{ gridTemplateColumns: tracks.fits ? tracks.tracks : 'minmax(0,1fr)' }}
        >
          {tracks.fits && (
            <div className="studio-split" style={{ left: tracks.bounds(0).value }}>
              <ResizeHandle
                label="Resize source and export settings"
                axis="vertical"
                {...tracks.bounds(0)}
                change={(px) => resize(tracks.resize(0, px).source)}
                reset={() => resize(defaults.studioShare)}
              />
            </div>
          )}
          <section
            className="studio-card source-card"
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes('Files')) {
                e.preventDefault();
                setDragging(true);
              }
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (e.dataTransfer.files[0]) void open(e.dataTransfer.files[0]);
            }}
          >
            <header>
              <h2>
                <Film size={15} />
                Source
              </h2>
              <div className="source-actions">
                {eligible.length > 0 && (
                  <label className="source-library">
                    <FolderOpen size={14} />
                    <select
                      aria-label="Choose a completed download"
                      value=""
                      onChange={(e) => {
                        const j = eligible.find((j) => j.id === e.target.value);
                        if (j) void open(j);
                      }}
                    >
                      <option value="" disabled>
                        From downloads
                      </option>
                      {eligible.map((j) => (
                        <option key={j.id} value={j.id}>
                          {j.filename}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {source && (
                  <button className="btn small" onClick={() => picker.current?.click()}>
                    <FilePlus2 size={14} />
                    Change file
                  </button>
                )}
              </div>
            </header>
            <input
              ref={picker}
              aria-label="Choose source file"
              className="sr"
              type="file"
              accept="audio/*,video/*,.mkv,.avi,.ts,.flac,.aiff,.opus,.mxf,.vob,.wmv"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void open(file);
              }}
            />
            {!source ? (
              <button
                className={'source-drop' + (dragging ? ' dragging' : '')}
                onClick={() => picker.current?.click()}
              >
                <Upload size={24} />
                <strong>{busy || 'Choose a media file'}</strong>
                <span>or drop video or audio here</span>
              </button>
            ) : (
              <>
                <div className="media-source-name">
                  <strong>{source.name}</strong>
                  <span>
                    {[
                      time(source.duration),
                      source.video && source.width + ' × ' + source.height,
                      source.video?.toUpperCase(),
                      source.audio?.toUpperCase(),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
                {tool === 'Reframe' && source.video && unit > 0 ? (
                  <>
                    <div className="crop-stage">
                      <div
                        className="crop-frame"
                        aria-label="Drag to position crop"
                        style={{ aspectRatio: p + '/' + q, width: 'min(100%, ' + (246 * p) / q + 'px)' }}
                        onPointerDown={(e) => {
                          drag.current = { left: e.clientX, top: e.clientY, x, y };
                          e.currentTarget.setPointerCapture(e.pointerId);
                        }}
                        onPointerUp={() => {
                          drag.current = null;
                        }}
                        onPointerCancel={() => {
                          drag.current = null;
                        }}
                        onPointerMove={move}
                      >
                        <img
                          alt="Crop preview"
                          src={frameUrl}
                          draggable={false}
                          style={{
                            width: (source.width / cw) * 100 + '%',
                            height: (source.height / ch) * 100 + '%',
                            left: (-left / cw) * 100 + '%',
                            top: (-top / ch) * 100 + '%',
                          }}
                        />
                        <i className="crop-guides" />
                      </div>
                    </div>
                    <label className="frame-scrub">
                      Preview frame{' '}
                      <input
                        type="range"
                        min="0"
                        max={Math.max(0, source.duration - 0.1)}
                        step=".05"
                        value={at}
                        onChange={(e) => setAt(+e.target.value)}
                      />
                      <output>{time(at)}</output>
                    </label>
                  </>
                ) : source.video && !audition && mediaUrl && !playError ? (
                  <video
                    key={source.id}
                    className="source-video"
                    controls
                    preload="metadata"
                    poster={frameUrl}
                    src={mediaUrl}
                    ref={(el) => {
                      player.current = el;
                    }}
                    onError={() => setPlayError(true)}
                  />
                ) : audition || !source.video ? (
                  <div className="audio-preview">
                    <AudioLines size={32} />
                    {mediaUrl && !playError && (
                      <audio
                        controls
                        key={source.id}
                        ref={(el) => {
                          player.current = el;
                        }}
                        src={mediaUrl}
                        onError={() => setPlayError(true)}
                        onTimeUpdate={(e) => {
                          if (audition && e.currentTarget.currentTime >= Number(end))
                            e.currentTarget.pause();
                        }}
                      />
                    )}
                    {playError && <span>Playback unavailable for this codec.</span>}
                    {audition && mediaUrl && !playError && (
                      <button
                        className="btn small"
                        disabled={!clipOk}
                        onClick={() => {
                          if (player.current) {
                            player.current.currentTime = Number(start);
                            void player.current.play().catch(() => setPlayError(true));
                          }
                        }}
                      >
                        Play selection
                      </button>
                    )}
                  </div>
                ) : (
                  <img className="source-video" alt="Source frame" src={frameUrl} />
                )}
              </>
            )}
          </section>
          <section className="studio-card export-card">
            <header>
              <h2>
                <SlidersHorizontal size={15} />
                Export settings
              </h2>
            </header>
            <div className="export-fields">
              {tool === 'Audio cutter' && (
                <>
                  <div className="studio-field-pair">
                    {(
                      [
                        ['Start', start, setStart],
                        ['End', end, setEnd],
                      ] as const
                    ).map(([label, val, set]) => (
                      <label key={label}>
                        {label} (seconds)
                        <input
                          type="number"
                          min="0"
                          step="any"
                          max={source?.duration}
                          value={val}
                          onChange={(e) => set(e.target.value)}
                        />
                      </label>
                    ))}
                  </div>
                  {source && (
                    <p className="studio-note">
                      {!source.audio
                        ? 'This source has no audio track.'
                        : clipOk
                          ? 'Selection · ' + (Number(end) - Number(start)).toFixed(2) + ' seconds'
                          : 'Choose an end time after the start and within the file.'}
                    </p>
                  )}
                </>
              )}
              {tool === 'Reframe' && (
                <>
                  <label>
                    Aspect ratio
                    <select value={ratio} onChange={(e) => setRatio(e.target.value)}>
                      {ratios.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                  {[
                    { label: 'Zoom', value: zoom, set: setZoom, min: 1, max: 4 },
                    { label: 'Horizontal position', value: x, set: setX, min: 0, max: 1 },
                    { label: 'Vertical position', value: y, set: setY, min: 0, max: 1 },
                  ].map((v) => (
                    <label
                      className="crop-slider"
                      key={v.label}
                      htmlFor={'crop-' + v.label.split(' ')[0]}
                    >
                      {v.label}
                      <output>{v.min ? zoom.toFixed(2) + '×' : Math.round(v.value * 100) + '%'}</output>
                      <input
                        type="range"
                        id={'crop-' + v.label.split(' ')[0]}
                        aria-label={v.label}
                        min={v.min}
                        max={v.max}
                        step=".01"
                        value={v.value}
                        onChange={(e) => v.set(+e.target.value)}
                      />
                    </label>
                  ))}
                  <div className="crop-summary">
                    <span>{source?.video ? cw + ' × ' + ch : 'Choose a video source'}</span>
                    <button
                      className="text-btn"
                      onClick={() => {
                        setZoom(1);
                        setX(0.5);
                        setY(0.5);
                      }}
                    >
                      Reset framing
                    </button>
                  </div>
                </>
              )}
              <div className="studio-field-pair">
                <label>
                  Output format
                  <select value={selected} onChange={(e) => setFormat(e.target.value)}>
                    {['video', 'audio'].map(
                      (group) =>
                        allowed.some((f) => f.type === group) && (
                          <optgroup label={group === 'audio' ? 'Audio' : 'Video'} key={group}>
                            {allowed
                              .filter((f) => f.type === group)
                              .map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.id.toUpperCase()}
                                </option>
                              ))}
                          </optgroup>
                        ),
                    )}
                  </select>
                </label>
                <label>
                  Quality
                  <select
                    disabled={['aiff', 'wav', 'flac'].includes(selected)}
                    value={['aiff', 'wav', 'flac'].includes(selected) ? 'lossless' : quality}
                    onChange={(e) => setQuality(e.target.value)}
                  >
                    {['aiff', 'wav', 'flac'].includes(selected) ? (
                      <option value="lossless">Lossless</option>
                    ) : (
                      <>
                        <option value="medium">Standard</option>
                        <option value="high">High</option>
                        <option value="low">Compact</option>
                      </>
                    )}
                  </select>
                </label>
              </div>
              <div className="studio-destination">
                <FolderOpen size={14} />
                <span title={folder ? folder + '/converted' : undefined}>
                  {folder ? folder + '/converted' : 'Downloads / converted'}
                </span>
              </div>
              <button
                className="btn primary export-button"
                disabled={!valid || !!busy}
                onClick={() => void exportFile()}
              >
                {busy || (selected ? 'Export ' + selected.toUpperCase() : 'Export file')}
                <ArrowRight size={15} />
              </button>
              {(error || catalogError) && (
                <p role="alert" className="form-error">
                  {error || catalogError}
                </p>
              )}
              {last && (
                <button className="studio-result" onClick={() => showJob(last)}>
                  <span>
                    {latestJob?.status === 'completed'
                      ? 'Saved'
                      : latestJob?.status === 'error'
                        ? 'Export failed'
                        : 'Encoding'}{' '}
                    · {latestJob?.filename || 'View in Downloads'}
                  </span>
                  <ArrowRight size={14} />
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

import { lazy, Suspense, useId, useRef, type PointerEvent as ReactPointerEvent } from 'react';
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
import type { Job } from './downloads';
import { defaults, useTracks } from './layout';
import { ResizeHandle } from './ResizeHandle';
import { useStudio, type Studio } from './useStudio';
import { ratios, time, type Quality } from './studioModel';
import type { Direction } from './explore/direction';
import './MediaStudio.css';

// Review builds only: the condition folds to false in a release build, so the D layout is not bundled there.
const StudioD =
  import.meta.env.DEV || import.meta.env.VITE_FLUX_REVIEW === '1'
    ? lazy(() => import('./explore/StudioD').then((m) => ({ default: m.StudioD })))
    : null;

const tools = [
  { name: 'Convert', icon: SlidersHorizontal },
  { name: 'Audio cutter', icon: Scissors },
  { name: 'Reframe', icon: Crop },
] as const;
type Props = {
  jobs: Job[];
  share: number;
  resize: (fraction: number) => void;
  folder?: string;
  seed?: Job;
  shortLink: () => void;
  showJob: (id: string) => void;
  active: boolean;
  /** Design review only: Direction D lays the same state out as an editor. */
  direction?: Direction;
};
export function MediaStudio(props: Props) {
  const d = props.direction === 'd';
  const studio = useStudio({
    jobs: props.jobs,
    folder: props.folder,
    seed: props.seed,
    active: props.active,
    layout: d ? 'd' : 'baseline',
  });
  return d && StudioD ? (
    <Suspense fallback={<main className="studio xds" />}>
      <StudioD
        studio={studio}
        jobs={props.jobs}
        folder={props.folder}
        active={props.active}
        shortLink={props.shortLink}
        showJob={props.showJob}
      />
    </Suspense>
  ) : (
    <BaselineStudio studio={studio} {...props} />
  );
}
function BaselineStudio({
  studio,
  folder,
  shortLink,
  showJob,
  active,
  share,
  resize,
}: Props & { studio: Studio }) {
  const tracks = useTracks(
    ['source', 'settings'] as const,
    { source: 305, settings: 245 },
    { source: share, settings: 1 - share },
  );
  const tabs = useId();
  const {
    tool,
    chooseTool,
    source,
    mediaUrl,
    setFormat,
    quality,
    setQuality,
    ratio,
    setRatio,
    zoom,
    setZoom,
    x,
    setX,
    y,
    setY,
    at,
    setAt,
    start,
    setStart,
    end,
    setEnd,
    busy,
    error,
    catalogError,
    dragging,
    setDragging,
    last,
    playError,
    setPlayError,
    picker,
    player,
    latestJob,
    eligible,
    allowed,
    selected,
    clipOk,
    valid,
    open,
    exportFile,
    resetFraming,
    frameUrl,
  } = studio;
  const drag = useRef<{ left: number; top: number; x: number; y: number } | null>(null);
  const { p, q, unit, width: cw, height: ch, left, top } = studio.box;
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
          select={chooseTool}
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
                      onClick={resetFraming}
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
                    onChange={(e) => setQuality(e.target.value as Quality)}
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

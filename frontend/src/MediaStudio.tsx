// Media Studio, laid out as an editor: the source on the canvas with an adaptive preview and an
// integrated timeline, and the output in an export inspector with presets and the engine's export
// queue. The state is useStudio's. Loaded on first use, so the Downloads window starts without it.
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
  type SyntheticEvent,
} from 'react';
import {
  ArrowRight,
  AudioLines,
  Clapperboard,
  Crop,
  FilePlus2,
  Film,
  FolderOpen,
  Link2,
  Scissors,
  SlidersHorizontal,
  Square,
  Upload,
} from 'lucide-react';
import { TabList } from './Tabs';
import { tabPanel } from './tabModel';
import { kind, size as bytes, type Job } from './downloads';
import { useStudio, type Studio } from './useStudio';
import {
  bitRateLabel,
  channelsLabel,
  codecName,
  encoderName,
  encoderSetting,
  exportsOf,
  framedSize,
  framingFor,
  frameRateLabel,
  isTrimmed,
  lossless,
  outputSize,
  presetActive,
  presetsFor,
  ratios,
  sampleRateLabel,
  scaledSize,
  scaleOptions,
  shortPath,
  time,
  timecode,
  toolFits,
  toolNames,
  type Quality,
  type Source,
  type Tool,
} from './studioModel';
import { follow } from './pointerDrag';
import { Timeline } from './StudioTimeline';
import { ResizeHandle } from './ResizeHandle';
import { clamp, useViewport } from './layout';

const toolIcons = { Convert: SlidersHorizontal, 'Audio cutter': Scissors, Reframe: Crop } as const;
const qualityNames: [Quality, string][] = [
  ['low', 'Compact'],
  ['medium', 'Standard'],
  ['high', 'High'],
];

type Props = {
  jobs: Job[];
  folder?: string;
  /** A finished download to open as the source. */
  seed?: Job;
  active: boolean;
  /** The canvas's share of the width; 0 keeps the inspector at its own width. */
  share: number;
  resize(share: number): void;
  shortLink(): void;
  showJob(id: string): void;
};
// The canvas and the export inspector never get narrower than this when the split is dragged.
const minCanvas = 360;
const minPanel = 300;

/** The split between the canvas and the inspector: measured, and moved by a handle on the edge. */
function useSplit(share: number) {
  const ref = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Under 900 px the inspector moves below the canvas, and there is nothing to split.
  const viewport = useViewport().width;
  const split = viewport >= 900 && width >= minCanvas + minPanel;
  const custom = split && share > 0;
  // Without a share of the person's own, the inspector keeps its width (MediaStudio.css): 352 px,
  // or 316 px in a window under 1280 px.
  const panel = custom ? clamp(Math.round(width * (1 - share)), minPanel, width - minCanvas) : viewport < 1280 ? 316 : 352;
  return { ref, width, split, panel, custom };
}

export function MediaStudio({ jobs, folder, seed, active, share, resize, shortLink, showJob }: Props) {
  const s = useStudio({ jobs, folder, seed, active });
  const split = useSplit(share);
  const tabs = useId();
  const source = s.source;
  const available = toolNames.filter((tool) => toolFits(tool, source));
  const tool: Tool = available.includes(s.tool) ? s.tool : 'Convert';
  const [playing, setPlaying] = useState(false);
  const stopAt = useRef<number | null>(null);
  const playable = !!source && !!s.mediaUrl && !s.playError;

  function seek(t: number) {
    const media = s.player.current;
    if (playable && media) media.currentTime = t;
    s.setAt(t);
  }
  function toggle() {
    const media = s.player.current;
    if (!media) return;
    if (media.paused) {
      stopAt.current = null;
      void media.play().catch(() => s.setPlayError(true));
    } else media.pause();
  }
  function playSelection() {
    const media = s.player.current;
    if (!media || !s.clipOk) return;
    media.currentTime = Number(s.start);
    stopAt.current = Number(s.end);
    void media.play().catch(() => s.setPlayError(true));
  }
  const mediaEvents: MediaEvents = {
    ref: (el) => {
      s.player.current = el;
    },
    src: s.mediaUrl,
    preload: 'metadata',
    onPlay: () => setPlaying(true),
    onPause: (e) => {
      setPlaying(false);
      stopAt.current = null;
      s.setAt(e.currentTarget.currentTime);
    },
    onSeeked: (e) => s.setAt(e.currentTarget.currentTime),
    onTimeUpdate: (e) => s.setAt(e.currentTarget.currentTime),
    onError: () => {
      setPlaying(false);
      s.setPlayError(true);
    },
  };

  return (
    <main
      className="studio"
      hidden={!active}
      ref={split.ref}
      style={split.custom ? ({ '--studio-inspector': split.panel + 'px' } as CSSProperties) : undefined}
    >
      <h1 className="sr">Media Studio</h1>
      {split.split && (
        <div className="studio-split">
          <ResizeHandle
            label="Resize source and export"
            axis="vertical"
            min={minCanvas}
            max={split.width - minPanel}
            value={split.width - split.panel}
            change={(px) => resize(Math.round((px / split.width) * 1000) / 1000)}
            reset={() => resize(0)}
          />
        </div>
      )}
      <section
        className={'studio-canvas' + (s.dragging ? ' dragging' : '')}
        aria-label="Source"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            s.setDragging(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) s.setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          s.setDragging(false);
          if (e.dataTransfer.files[0]) void s.open(e.dataTransfer.files[0]);
        }}
      >
        <header className="studio-head">
          <div className="studio-title">
            <h2 title={source?.name}>{source ? source.name : 'Media Studio'}</h2>
            {source ? <SourceFacts source={source} /> : <p>Convert, cut and reframe video and audio with FFmpeg.</p>}
          </div>
          <div className="studio-head-actions">
            {s.eligible.length > 0 && (
              <label className="studio-pill studio-select">
                <FolderOpen size={14} />
                <select
                  aria-label="Choose a completed download"
                  value=""
                  onChange={(e) => {
                    const job = s.eligible.find((j) => j.id === e.target.value);
                    if (job) void s.open(job);
                  }}
                >
                  <option value="" disabled>
                    From downloads
                  </option>
                  {s.eligible.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.filename}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button className="studio-pill" onClick={() => s.picker.current?.click()}>
              <FilePlus2 size={14} />
              {source ? 'Change file' : 'Open file'}
            </button>
            <button className="studio-pill" title="Shorts & Reels" onClick={shortLink}>
              <Link2 size={14} />
              Shorts &amp; Reels
            </button>
          </div>
        </header>
        <input
          ref={s.picker}
          aria-label="Choose source file"
          className="sr"
          type="file"
          accept="audio/*,video/*,.mkv,.avi,.ts,.flac,.aiff,.opus,.mxf,.vob,.wmv"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void s.open(file);
          }}
        />
        {!source ? (
          <Empty studio={s} />
        ) : (
          <>
            {source.video ? (
              <Stage studio={s} source={source} tool={tool} playable={playable} mediaEvents={mediaEvents} />
            ) : (
              playable && <audio className="sr" {...mediaEvents} key={source.id} />
            )}
            <Timeline
              studio={s}
              source={source}
              playing={playing}
              playable={playable}
              tall={!source.video}
              seek={seek}
              toggle={toggle}
              playSelection={playSelection}
              stopAt={stopAt}
            />
          </>
        )}
      </section>
      <aside className="studio-inspector" aria-label="Export">
        <TabList
          id={tabs}
          className="studio-tools"
          label="Media tools"
          tabs={available}
          selected={tool}
          select={s.chooseTool}
          content={(name) => {
            const Icon = toolIcons[name];
            return (
              <>
                <Icon size={14} />
                {name}
              </>
            );
          }}
        />
        <div {...tabPanel(tabs, tool)} className="studio-panel">
          <Inspector studio={s} source={source} tool={tool} />
        </div>
        <div className="studio-export">
          <ExportSummary studio={s} source={source} tool={tool} folder={folder} />
          <button className="studio-primary" disabled={!s.valid || !!s.busy} onClick={() => void s.exportFile()}>
            {s.busy || (s.selected ? 'Export ' + s.selected.toUpperCase() : 'Export file')}
            <ArrowRight size={15} />
          </button>
          {(s.error || s.catalogError) && (
            <p role="alert" className="studio-alert">
              {s.error || s.catalogError}
            </p>
          )}
        </div>
        <Queue studio={s} jobs={jobs} showJob={showJob} />
      </aside>
    </main>
  );
}

function SourceFacts({ source }: { source: Source }) {
  const audio = source.audio
    ? [codecName(source.audio), sampleRateLabel(source.sampleRate), channelsLabel(source.channels, source.channelLayout)]
        .filter(Boolean)
        .join(' ')
    : '';
  const facts = [
    time(source.duration),
    source.video && source.width + ' × ' + source.height,
    frameRateLabel(source.fps),
    source.video && codecName(source.video),
    audio,
    bitRateLabel(source.bitRate),
    source.size ? bytes(source.size) : '',
  ].filter(Boolean);
  return (
    <p className="studio-facts" title={source.container || undefined}>
      {facts.map((fact, i) => (
        <span key={i}>{fact}</span>
      ))}
    </p>
  );
}

function Empty({ studio: s }: { studio: Studio }) {
  const recent = s.eligible.slice(0, 6);
  return (
    <div className="studio-empty">
      <button className="studio-drop" onClick={() => s.picker.current?.click()}>
        <Upload size={22} />
        <strong>{s.busy || 'Choose a media file'}</strong>
        <span>or drop video or audio here</span>
      </button>
      {recent.length > 0 && (
        <div className="studio-recent">
          <h3>From downloads</h3>
          <ul>
            {recent.map((job) => {
              const Icon = kind(job) === 'Audio' ? AudioLines : Film;
              return (
                <li key={job.id}>
                  <button onClick={() => void s.open(job)}>
                    <Icon size={15} />
                    <span>{job.filename}</span>
                    <small>{bytes(job.size)}</small>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

type MediaHandler = (e: SyntheticEvent<HTMLMediaElement>) => void;
type MediaEvents = {
  ref: (el: HTMLMediaElement | null) => void;
  src: string;
  preload: 'metadata';
  onPlay: MediaHandler;
  onPause: MediaHandler;
  onSeeked: MediaHandler;
  onTimeUpdate: MediaHandler;
  onError: MediaHandler;
};
/** The preview: the video itself when it plays here, else FFmpeg's frame at the playhead. */
function Stage({
  studio: s,
  source,
  tool,
  playable,
  mediaEvents,
}: {
  studio: Studio;
  source: Source;
  tool: Tool;
  playable: boolean;
  mediaEvents: MediaEvents;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const reframe = tool === 'Reframe' && s.box.unit > 0;
  return (
    <div className="studio-stage">
      <div
        ref={frame}
        className="studio-frame"
        style={{ '--ar': source.width / source.height } as CSSProperties}
      >
        {playable ? (
          <video key={source.id} playsInline {...mediaEvents} />
        ) : (
          <img alt={'Frame at ' + timecode(s.frameAt)} src={s.frameUrl} draggable={false} />
        )}
        {reframe && <CropBox studio={s} source={source} frame={frame} />}
      </div>
      {!playable && (
        <p className="studio-stage-note">Frames from FFmpeg · this codec does not play in the window</p>
      )}
    </div>
  );
}

/** The crop the engine will cut, over the frame. Drag it to move, a corner to resize. */
function CropBox({
  studio: s,
  source,
  frame,
}: {
  studio: Studio;
  source: Source;
  frame: RefObject<HTMLDivElement | null>;
}) {
  const { width, height, left, top } = s.box;
  const toSource = (dx: number) => (dx * source.width) / (frame.current?.getBoundingClientRect().width || 1);
  function down(mode: 'move' | 'nw' | 'ne' | 'sw' | 'se') {
    return (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      s.player.current?.pause();
      // Everything the drag works from, as it was at the press.
      const at = { x: e.clientX, y: e.clientY, left, top, width, height };
      const ratio = s.box.p / s.box.q;
      const east = mode.includes('e'),
        south = mode.includes('s');
      const anchorX = east ? at.left : at.left + at.width,
        anchorY = south ? at.top : at.top + at.height;
      follow(e, (move) => {
        const dx = toSource(move.clientX - at.x),
          dy = toSource(move.clientY - at.y);
        if (mode === 'move') {
          if (source.width > at.width) s.setX(Math.max(0, Math.min(1, (at.left + dx) / (source.width - at.width))));
          if (source.height > at.height) s.setY(Math.max(0, Math.min(1, (at.top + dy) / (source.height - at.height))));
          return;
        }
        // A corner: the opposite corner stays put and the ratio holds.
        const pointerX = (east ? at.left + at.width : at.left) + dx,
          pointerY = (south ? at.top + at.height : at.top) + dy;
        const room = Math.min(east ? source.width - anchorX : anchorX, (south ? source.height - anchorY : anchorY) * ratio);
        const w = Math.max(0, Math.min(room, Math.max(Math.abs(pointerX - anchorX), Math.abs(pointerY - anchorY) * ratio)));
        const framing = framingFor(source, s.ratio, w, east ? anchorX : anchorX - w, south ? anchorY : anchorY - w / ratio);
        s.setZoom(Math.round(framing.zoom * 100) / 100);
        s.setX(framing.x);
        s.setY(framing.y);
      });
    };
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.shiftKey ? 0.1 : 0.01;
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    if (e.key === 'ArrowLeft') s.setX(clamp(s.x - step));
    else if (e.key === 'ArrowRight') s.setX(clamp(s.x + step));
    else if (e.key === 'ArrowUp') s.setY(clamp(s.y - step));
    else if (e.key === 'ArrowDown') s.setY(clamp(s.y + step));
    else if (e.key === '+' || e.key === '=') s.setZoom(Math.min(4, Math.round((s.zoom + 0.05) * 100) / 100));
    else if (e.key === '-') s.setZoom(Math.max(1, Math.round((s.zoom - 0.05) * 100) / 100));
    else return;
    e.preventDefault();
  }
  return (
    <div
      className="studio-crop"
      role="group"
      tabIndex={0}
      aria-label={'Crop ' + s.ratio + ', ' + width + ' × ' + height + '. Arrow keys move it, plus and minus zoom.'}
      style={{
        left: (left / source.width) * 100 + '%',
        top: (top / source.height) * 100 + '%',
        width: (width / source.width) * 100 + '%',
        height: (height / source.height) * 100 + '%',
      }}
      onPointerDown={down('move')}
      onKeyDown={key}
    >
      <i className="studio-guides" />
      <span className="studio-crop-size">
        {width} × {height}
      </span>
      {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
        <i key={corner} className={'studio-corner ' + corner} onPointerDown={down(corner)} />
      ))}
    </div>
  );
}

function Inspector({ studio: s, source, tool }: { studio: Studio; source?: Source; tool: Tool }) {
  const presets = presetsFor(source, s.formats, tool);
  const format = s.formats.find((f) => f.id === s.selected);
  const video = format?.type === 'video';
  const fixed = lossless.includes(s.selected);
  const framed = source ? framedSize(source, s.plan) : undefined;
  const sizes = source?.video && video && framed ? scaleOptions(framed.width, framed.height) : [];
  const length = s.clipOk ? Number(s.end) - Number(s.start) : 0;
  const qualityLabel = useId();
  return (
    <>
      {presets.length > 0 && (
        <section className="studio-section">
          <h3>Presets</h3>
          <div className="studio-presets">
            {presets.map((preset) => (
              <button
                key={preset.id}
                className="studio-pill"
                aria-pressed={presetActive(preset, s.plan, source)}
                onClick={() => s.applyPreset(preset)}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </section>
      )}
      {tool === 'Audio cutter' && (
        <section className="studio-section">
          <h3>Selection</h3>
          <div className="studio-pair">
            {(
              [
                ['Start', s.start, s.setStart],
                ['End', s.end, s.setEnd],
              ] as const
            ).map(([label, value, set]) => (
              <label key={label} className="studio-field">
                <span>{label} (seconds)</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  max={source?.duration}
                  value={value}
                  onChange={(e) => set(e.target.value)}
                />
              </label>
            ))}
          </div>
          {source && (
            <p className="studio-note">
              {!source.audio
                ? 'This source has no audio track.'
                : s.clipOk
                  ? timecode(length) + ' of ' + timecode(source.duration) + ' · drag the handles on the timeline'
                  : 'Choose an end time after the start and within the file.'}
            </p>
          )}
        </section>
      )}
      {tool === 'Reframe' && (
        <section className="studio-section">
          <h3>Frame</h3>
          <div className="studio-ratios" role="group" aria-label="Aspect ratio">
            {ratios.map((r) => {
              const [p, q] = r.split(':').map(Number);
              return (
                <button key={r} className="studio-ratio" aria-pressed={s.ratio === r} onClick={() => s.setRatio(r)}>
                  <i style={{ width: Math.min(22, (16 * p) / q), height: Math.min(16, (22 * q) / p) }} />
                  {r}
                </button>
              );
            })}
          </div>
          {[
            { id: 'zoom', label: 'Zoom', value: s.zoom, set: s.setZoom, min: 1, max: 4, shown: s.zoom.toFixed(2) + '×' },
            { id: 'x', label: 'Horizontal', value: s.x, set: s.setX, min: 0, max: 1, shown: Math.round(s.x * 100) + '%' },
            { id: 'y', label: 'Vertical', value: s.y, set: s.setY, min: 0, max: 1, shown: Math.round(s.y * 100) + '%' },
          ].map((v) => (
            <label key={v.id} className="studio-slider">
              <span>{v.label}</span>
              <output>{v.shown}</output>
              <input
                type="range"
                aria-label={v.label}
                min={v.min}
                max={v.max}
                step=".01"
                value={v.value}
                onChange={(e) => v.set(+e.target.value)}
              />
            </label>
          ))}
          <div className="studio-row">
            <span className="studio-figure">{source?.video ? s.box.width + ' × ' + s.box.height + ' crop' : 'Choose a video source'}</span>
            <button className="studio-text" onClick={s.resetFraming}>
              Reset framing
            </button>
          </div>
        </section>
      )}
      <section className="studio-section">
        <h3>Output</h3>
        <label className="studio-field">
          <span>Format</span>
          <select value={s.selected} onChange={(e) => s.setFormat(e.target.value)}>
            {(['video', 'audio'] as const).map(
              (group) =>
                s.allowed.some((f) => f.type === group) && (
                  <optgroup label={group === 'audio' ? 'Audio' : 'Video'} key={group}>
                    {s.allowed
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
        <div className="studio-field">
          <span id={qualityLabel}>Quality</span>
          {fixed ? (
            <p className="studio-fixed">Lossless</p>
          ) : (
            <div className="studio-seg" role="group" aria-labelledby={qualityLabel}>
              {qualityNames.map(([value, name]) => (
                <button key={value} aria-pressed={s.quality === value} onClick={() => s.setQuality(value)}>
                  {name}
                </button>
              ))}
            </div>
          )}
        </div>
        {sizes.length > 0 && framed && (
          <label className="studio-field">
            <span>Size</span>
            <select
              value={s.plan.scale && sizes.includes(s.plan.scale) ? String(s.plan.scale) : ''}
              onChange={(e) => s.setScale(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">
                {framed.width} × {framed.height} · {tool === 'Reframe' ? 'crop' : 'source'}
              </option>
              {sizes.map((step) => {
                const scaled = scaledSize(framed.width, framed.height, step);
                return (
                  <option key={step} value={step}>
                    {scaled.width} × {scaled.height}
                  </option>
                );
              })}
            </select>
          </label>
        )}
      </section>
    </>
  );
}

/**
 * What Export will make, beside the button that makes it: it stays in view however far the
 * settings above it scroll.
 */
function ExportSummary({ studio: s, source, tool, folder }: { studio: Studio; source?: Source; tool: Tool; folder?: string }) {
  const format = s.formats.find((f) => f.id === s.selected);
  if (!source || !format) return null;
  const video = format.type === 'video';
  const out = outputSize(source, s.plan, format.type);
  const trimmed = isTrimmed(s.start, s.end, source.duration);
  const length = s.clipOk ? Number(s.end) - Number(s.start) : 0;
  return (
    <section className="studio-will" aria-label="What the export makes">
      <dl className="studio-summary">
        {video && out && (
          <div>
            <dt>Video</dt>
            <dd>
              {[format.video && encoderName(format.video), format.video && encoderSetting(format.video, s.quality, s.qualities), out.width + ' × ' + out.height]
                .filter(Boolean)
                .join(' · ')}
            </dd>
          </div>
        )}
        <div>
          <dt>Audio</dt>
          <dd>
            {source.audio
              ? [format.audio && encoderName(format.audio), format.audio && encoderSetting(format.audio, s.quality, s.qualities)]
                  .filter(Boolean)
                  .join(' · ') || s.selected.toUpperCase()
              : 'None in the source'}
          </dd>
        </div>
        <div>
          <dt>Length</dt>
          <dd>
            {!s.clipOk
              ? 'Fix the selection'
              : trimmed || tool === 'Audio cutter'
                ? timecode(length) + ' · ' + timecode(Number(s.start)) + ' – ' + timecode(Number(s.end))
                : timecode(source.duration) + ' · whole file'}
          </dd>
        </div>
        <div>
          <dt>Saved in</dt>
          <dd className="studio-path" title={folder ? folder + '/converted' : undefined}>
            {folder ? shortPath(folder + '/converted') : 'Downloads / converted'}
          </dd>
        </div>
      </dl>
    </section>
  );
}

/** The engine's conversion jobs, newest first, with their real progress. */
function Queue({ studio: s, jobs, showJob }: { studio: Studio; jobs: Job[]; showJob(id: string): void }) {
  const exports = exportsOf(jobs);
  const running = exports.filter((j) => j.status === 'converting').length;
  return (
    <section className="studio-queue" aria-label="Exports">
      <h3>
        Exports
        <span>
          {exports.length ? ' · ' + exports.length : ''}
          {running ? ' · ' + running + ' encoding' : ''}
        </span>
      </h3>
      {exports.length === 0 ? (
        <p className="studio-note">Exports appear here while FFmpeg encodes them, and stay in Downloads.</p>
      ) : (
        <ul>
          {exports.map((job) => {
            const encoding = job.status === 'converting';
            const done = job.status === 'completed';
            return (
              <li key={job.id} className={'studio-job ' + job.status + (job.id === s.last ? ' latest' : '')}>
                <button className="studio-job-name" title="Show in Downloads" onClick={() => showJob(job.id)}>
                  <i className="studio-dot" aria-hidden="true" />
                  <span>{job.filename}</span>
                  <span className="sr">{encoding ? ', encoding' : done ? ', saved' : ', ' + (job.error || 'failed')}</span>
                </button>
                <span className="studio-job-figure">
                  {encoding ? Math.floor(job.progress) + '%' : done ? bytes(job.size) : ''}
                </span>
                {encoding ? (
                  <button className="studio-icon" aria-label={'Stop exporting ' + job.filename} title="Stop" onClick={() => void s.stopExport(job.id)}>
                    <Square size={12} />
                  </button>
                ) : done && job.outputPath ? (
                  <button className="studio-icon" aria-label={'Open ' + job.filename + ' in Media Studio'} title="Open as source" onClick={() => void s.open(job)}>
                    <Clapperboard size={14} />
                  </button>
                ) : (
                  <span />
                )}
                {encoding ? (
                  <span className="studio-lane" aria-hidden="true">
                    <i style={{ width: job.progress + '%' }} />
                  </span>
                ) : null}
                {!done && (
                  <small className="studio-job-note" aria-hidden="true">
                    {encoding ? 'Encoding · ' + bytes(job.downloaded) + ' written' : job.error || 'Failed'}
                  </small>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// Media Studio, laid out as an editor: the source on the canvas with an adaptive preview and an
// integrated timeline, and the output in an export inspector with presets and the engine's export
// queue. The state is useStudio's. Loaded on first use, so the Downloads window starts without it.
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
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
  RotateCw,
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
  framesBetween,
  modKey,
  parseTime,
  channelsLabel,
  cannotPlay,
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
  time as clockTime,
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
  /** Whether the app is connected to its engine. */
  online: boolean;
  /** The canvas's share of the width; 0 keeps the inspector at its own width. */
  share: number;
  resize(share: number): void;
  shortLink(): void;
  showJob(id: string): void;
};
// The canvas and the export inspector never get narrower than this when the split is dragged,
// and the inspector no wider than maxPanel: past that its settings only spread out.
const minCanvas = 360;
const minPanel = 300;
const maxPanel = 560;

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
  const most = Math.max(minPanel, Math.min(maxPanel, width - minCanvas));
  const panel = custom ? clamp(Math.round(width * (1 - share)), minPanel, most) : viewport < 1280 ? 316 : 352;
  return { ref, width, split, panel, custom, most };
}

const mod = modKey(typeof navigator === 'undefined' ? '' : navigator.platform);
/** Keys typed into these are text, never Studio shortcuts. */
const typing = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

export function MediaStudio({ jobs, folder, seed, active, online, share, resize, shortLink, showJob }: Props) {
  const s = useStudio({ jobs, folder, seed, active, online });
  const split = useSplit(share);
  const tabs = useId();
  const source = s.source;
  const available = toolNames.filter((tool) => toolFits(tool, source));
  const tool: Tool = available.includes(s.tool) ? s.tool : 'Convert';
  const [playing, setPlaying] = useState(false);
  const stopAt = useRef<number | null>(null);
  const playable = s.playable;
  // The latest handlers for the window's key listener, which is added once.
  const keys = useRef<(e: globalThis.KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = shortcut;
  });
  useEffect(() => {
    if (!active) return;
    const listen = (e: globalThis.KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, [active]);
  /**
   * The Studio's keys (listed under the keyboard button in the transport): Space, ←/→ and
   * ⇧←/⇧→, I and O, Home and End, and ⌘↩ (Ctrl+Enter) to export. Never while typing, never in a
   * dialog, and never over a control's own keys (sliders, tabs, the split, a button reached
   * with the keyboard keeps Space).
   */
  function shortcut(e: globalThis.KeyboardEvent) {
    if (!source || e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return;
    const target = e.target instanceof Element ? e.target : null;
    const main = split.ref.current;
    if (target && target !== document.body && !main?.contains(target)) return;
    if (target?.closest(typing)) return;
    const command = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
    if (command && e.key === 'Enter') {
      if (!s.valid || s.busy || !online) return;
      e.preventDefault();
      void s.exportFile();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key === ' ') {
      // A control reached with the keyboard keeps Space; one that was clicked does not.
      if (target?.closest('button, a, summary, [role="button"], [role="tab"]') && target.matches(':focus-visible')) return;
      e.preventDefault();
      if (!e.repeat) toggle();
      return;
    }
    // Tabs and the split move with these keys themselves (sliders and the crop already took them).
    if (target?.closest('[role="tablist"], [role="separator"]')) return;
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      e.preventDefault();
      const sign = key === 'ArrowLeft' ? -1 : 1;
      if (e.shiftKey) s.stepBy(0, sign);
      else s.stepBy(sign);
    } else if (e.shiftKey) return;
    else if (key === 'i') {
      e.preventDefault();
      s.markIn();
    } else if (key === 'o') {
      e.preventDefault();
      s.markOut();
    } else if (key === 'Home') {
      e.preventDefault();
      s.goIn();
    } else if (key === 'End') {
      e.preventDefault();
      s.goOut();
    }
  }
  // A clicked button keeps the focus in Chrome, and Space would press it again on release.
  useEffect(() => {
    if (!active) return;
    const up = (e: globalThis.KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (e.key === ' ' && target?.closest('.studio button') && !target.matches(':focus-visible')) e.preventDefault();
    };
    window.addEventListener('keyup', up, true);
    return () => window.removeEventListener('keyup', up, true);
  }, [active]);

  function toggle() {
    const media = s.player.current;
    if (!media) return;
    if (media.paused) {
      stopAt.current = null;
      void media.play().catch((err) => cannotPlay(err) && s.setPlayError(true));
    } else media.pause();
  }
  function playSelection() {
    const media = s.player.current;
    if (!media || !s.clipOk) return;
    media.currentTime = Number(s.start);
    stopAt.current = Number(s.end);
    void media.play().catch((err) => cannotPlay(err) && s.setPlayError(true));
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
    // WebKit, the macOS app's engine, stops at the metadata with preload="metadata" and shows no
    // picture until playback starts. A seek makes it decode the frame there, as Chrome does itself.
    onLoadedMetadata: (e) => {
      const media = e.currentTarget;
      const at = media.currentTime;
      if (media.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) media.currentTime = Math.min(at + 0.001, media.duration || at + 0.001);
    },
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
            min={split.width - split.most}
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
              tall={!source.video}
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
          <button
            className="studio-primary"
            disabled={!s.valid || !!s.busy || !online}
            aria-keyshortcuts={mod === '⌘' ? 'Meta+Enter' : 'Control+Enter'}
            title={'Export (' + mod + '↩)'}
            onClick={() => void s.exportFile()}
          >
            {s.busy || (s.selected ? 'Export ' + s.selected.toUpperCase() : 'Export file')}
            <ArrowRight size={16} />
          </button>
          <Alert studio={s} />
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
        <Upload size={24} />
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
                    <Icon size={16} />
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
  onLoadedMetadata: MediaHandler;
  onError: MediaHandler;
};
type Fit = { left: number; top: number; width: number; height: number };
/**
 * The largest box of the source's shape (its display size from ffprobe: pixel aspect and
 * rotation applied) that fits the stage, letterboxed, on whole device pixels so the picture and
 * the crop's edges stay sharp. Follows window and split resizes, and moves between screens.
 */
function useFit(ratio: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<Fit | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !(ratio > 0)) return;
    const measure = () => {
      const room = el.clientWidth,
        tall = el.clientHeight;
      if (!room || !tall) return;
      const dpr = window.devicePixelRatio || 1;
      const snap = (v: number) => Math.floor(v * dpr) / dpr;
      let width = snap(Math.min(room, tall * ratio)),
        height = snap(width / ratio);
      if (height > tall) {
        height = snap(tall);
        width = snap(height * ratio);
      }
      const next = { left: snap((room - width) / 2), top: snap((tall - height) / 2), width, height };
      setFit((prev) =>
        prev && prev.left === next.left && prev.top === next.top && prev.width === next.width && prev.height === next.height
          ? prev
          : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // A move to a screen with another pixel ratio resizes the window's CSS pixels or not; check both.
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [ratio]);
  return [ref, fit] as const;
}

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
  const ratio = source.width / source.height;
  const [stage, fit] = useFit(ratio);
  const reframe = tool === 'Reframe' && s.box.unit > 0;
  return (
    <div className="studio-stage" ref={stage}>
      <div
        className={'studio-frame' + (fit ? ' fitted' : '')}
        style={
          (fit
            ? { left: fit.left, top: fit.top, width: fit.width, height: fit.height }
            : { '--ar': ratio }) as CSSProperties
        }
      >
        {playable ? (
          <video key={source.id} playsInline {...mediaEvents} />
        ) : (
          <img alt={'Frame at ' + timecode(s.frameAt)} src={s.frameUrl} draggable={false} />
        )}
        {reframe && fit && <CropBox studio={s} source={source} fit={fit} />}
      </div>
      {!playable && (
        <p className="studio-stage-note">Frames from FFmpeg · this codec does not play in the window</p>
      )}
    </div>
  );
}

/** The crop the engine will cut, over the frame. Drag it to move, a corner to resize. */
function CropBox({ studio: s, source, fit }: { studio: Studio; source: Source; fit: Fit }) {
  const { width, height, left, top } = s.box;
  // Source pixels to the preview's CSS pixels, on whole device pixels like the frame itself.
  const scale = fit.width / source.width;
  const dpr = window.devicePixelRatio || 1;
  const px = (v: number) => Math.round(v * scale * dpr) / dpr;
  const toSource = (dx: number) => dx / scale;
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
  const x0 = px(left),
    y0 = px(top);
  return (
    <div
      className="studio-crop"
      role="group"
      tabIndex={0}
      aria-label={'Crop ' + s.ratio + ', ' + width + ' × ' + height + '. Arrow keys move it, plus and minus zoom.'}
      style={{ left: x0, top: y0, width: px(left + width) - x0, height: px(top + height) - y0 }}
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
      {tool === 'Audio cutter' && <TrimSection studio={s} source={source} />}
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
      {tool !== 'Audio cutter' && <TrimSection studio={s} source={source} />}
    </>
  );
}

/** A trim point typed in: seconds, m:ss or h:mm:ss, snapped to a frame when it is entered. */
function TimeField({ label, value, commit }: { label: string; value: number; commit(t: number): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const hint = useId();
  function done() {
    if (draft === null) return;
    const t = parseTime(draft);
    setDraft(null);
    setBad(t === null);
    if (t !== null) commit(t);
  }
  return (
    <label className="studio-field">
      <span>{label}</span>
      <input
        type="text"
        inputMode="decimal"
        spellCheck={false}
        autoComplete="off"
        aria-invalid={bad || undefined}
        aria-describedby={bad ? hint : undefined}
        value={draft ?? timecode(value)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            done();
          } else if (e.key === 'Escape') {
            setDraft(null);
            setBad(false);
          }
        }}
      />
      {bad && (
        <small id={hint} className="studio-field-note">
          Type a time such as 83.5 or 1:23.5.
        </small>
      )}
    </label>
  );
}

/** The trim as numbers: start and end typed in, the length in time and in frames. */
function TrimSection({ studio: s, source }: { studio: Studio; source?: Source }) {
  if (!source) return null;
  const { trim, rate } = s;
  const frames = framesBetween(trim.start, trim.end, rate);
  const video = !!source.video && !!source.fps;
  return (
    <section className="studio-section">
      <h3>Trim</h3>
      <div className="studio-pair">
        <TimeField label="Start" value={trim.start} commit={s.setIn} />
        <TimeField label="End" value={trim.end} commit={s.setOut} />
      </div>
      <p className="studio-note">
        {!s.clipOk
          ? 'Choose an end time after the start and within the file.'
          : timecode(trim.end - trim.start) +
            (video ? ' · ' + frames + (frames === 1 ? ' frame' : ' frames') + ' at ' + frameRateLabel(rate) : '') +
            ' · I and O set it at the playhead'}
      </p>
    </section>
  );
}

/** What stands in the way, with the step that gets past it. */
function Alert({ studio: s }: { studio: Studio }) {
  const offline = !s.online;
  const message = offline
    ? 'FLUX has lost its engine. It restarts on its own; an export that was running then shows as interrupted, with Retry.'
    : s.issue.message || s.catalogError;
  if (!message) return null;
  const recovery = offline ? '' : s.issue.message ? s.issue.recovery : 'formats';
  return (
    <div role="alert" className="studio-alert">
      <p>{message}</p>
      {recovery === 'reopen' && (
        <button className="studio-text" onClick={() => void s.reopen()}>
          Open it again
        </button>
      )}
      {recovery === 'choose' && (
        <button className="studio-text" onClick={() => s.picker.current?.click()}>
          Choose a file
        </button>
      )}
      {recovery === 'formats' && (
        <button className="studio-text" onClick={s.checkCatalog}>
          Check again
        </button>
      )}
    </div>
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

/** Seconds since `since`, ticking once a second while `running`. */
function useElapsed(running: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return (since: string) => Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
}

/**
 * The engine's conversion jobs, newest first. An export that is encoding shows FFmpeg's
 * progress (its out_time over the clip's length), the time it has taken and the bytes written,
 * with Stop; one that was stopped, failed or interrupted says so, with Retry when this Studio
 * started it from the source it has open.
 */
function Queue({ studio: s, jobs, showJob }: { studio: Studio; jobs: Job[]; showJob(id: string): void }) {
  const exports = exportsOf(jobs);
  const running = exports.filter((j) => j.status === 'converting').length;
  const elapsed = useElapsed(running > 0);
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
            const cancelled = job.status === 'error' && job.error === 'Cancelled by user';
            const planned = s.sent[job.id]?.name;
            const renamed = done && planned && planned !== job.filename;
            const state = encoding ? 'converting' : done ? 'completed' : cancelled ? 'cancelled' : 'error';
            const note = encoding
              ? 'Encoding · ' + clockTime(elapsed(job.createdAt)) + ' · ' + bytes(job.downloaded) + ' written'
              : renamed
                ? 'Saved as a new name: ' + planned + ' was already there'
                : cancelled
                  ? 'Stopped · the partial file was removed'
                  : done
                    ? ''
                    : job.error || 'Failed';
            const spoken = encoding
              ? ', encoding, ' + Math.floor(job.progress) + ' percent'
              : done
                ? ', saved'
                : ', ' + note;
            return (
              <li key={job.id} className={'studio-job ' + state + (job.id === s.last ? ' latest' : '')}>
                <button className="studio-job-name" title="Show in Downloads" onClick={() => showJob(job.id)}>
                  <i className="studio-dot" aria-hidden="true" />
                  <span>{job.filename}</span>
                  <span className="sr">{spoken}</span>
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
                ) : s.canRetry(job.id) ? (
                  <button
                    className="studio-icon"
                    aria-label={'Export ' + job.filename + ' again'}
                    title="Retry"
                    disabled={!!s.busy || !s.online}
                    onClick={() => void s.retry(job.id)}
                  >
                    <RotateCw size={14} />
                  </button>
                ) : (
                  <span />
                )}
                {encoding ? (
                  <span className="studio-lane" aria-hidden="true">
                    <i style={{ width: job.progress + '%' }} />
                  </span>
                ) : null}
                {note && (
                  <small className="studio-job-note" title={note} aria-hidden="true">
                    {note}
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

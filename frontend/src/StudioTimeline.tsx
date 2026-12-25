// The Media Studio timeline. Every mark on it is real: the ruler
// is the source's duration, the filmstrip is frames FFmpeg cuts through the engine, the
// waveform is the engine's decode of the audio track, and the trim handles set the same start
// and end the export sends. Trim points are frame boundaries (studioModel.ts).
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import { ArrowLeftToLine, ArrowRightToLine, Keyboard, Pause, Play, Repeat, RotateCcw } from 'lucide-react';
import { mediaUrl as ticketed } from './api';
import { studioRequest as request } from './studioApi';
import { follow } from './pointerDrag';
import type { Studio } from './useStudio';
import {
  frameAt,
  framesBetween,
  frameRateLabel,
  isTrimmed,
  lastFrame,
  frameSeek,
  modKey,
  resample,
  rulerLabel,
  rulerTicks,
  thumbTimes,
  timecode,
  type Source,
} from './studioModel';

/** Width of an element, kept current as the window changes. */
function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

type Wave = { id: string; peak: number[]; rms: number[] } | { id: string; error: string };
/** The engine's waveform for a source with audio (GET /convert/source/:id/waveform), fetched once per source. */
function useWaveform(source: Source) {
  const [wave, setWave] = useState<Wave>();
  const { id, audio } = source;
  useEffect(() => {
    if (!audio) return;
    const ctl = new AbortController();
    request<{ peak: number[]; rms: number[] }>(
      '/convert/source/' + encodeURIComponent(id) + '/waveform?points=1600',
      'GET',
      undefined,
      ctl.signal,
    )
      .then((r) => setWave({ id, peak: r.peak, rms: r.rms }))
      .catch((err: Error) => {
        if (!ctl.signal.aborted)
          setWave({
            id,
            error: /route.*not found/i.test(err.message) ? 'This engine does not draw waveforms yet.' : err.message,
          });
      });
    return () => ctl.abort();
  }, [id, audio]);
  return wave?.id === id ? wave : undefined;
}

// The waveform's colours are tokens, read from these properties on the canvas (MediaStudio.css).
const waveColours = ['--wave-out-peak', '--wave-out-rms', '--wave-in-peak', '--wave-in-rms'] as const;
/** Opacity of the peaks inside the selection, over the solid rms. */
const inPeakAlpha = 0.42;
type Layers = { key: string; out: HTMLCanvasElement; in: HTMLCanvasElement };
/**
 * The engine's peak and rms levels drawn on a canvas at the device pixel ratio. The bars are
 * drawn once per size, theme and source into two cached layers (outside and inside the
 * selection); moving a handle only composites them, in the next animation frame.
 */
const Waveform = memo(function Waveform({ peak, rms, from, to }: { peak: number[]; rms: number[]; from: number; to: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const layers = useRef<Layers | null>(null);
  const range = useRef({ from, to });
  const pending = useRef(0);
  const draw = useCallback(() => {
    pending.current = 0;
    const el = canvas.current;
    if (!el) return;
    const cssWidth = el.clientWidth,
      cssHeight = el.clientHeight;
    if (!cssWidth || !cssHeight) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(cssWidth * dpr),
      h = Math.round(cssHeight * dpr);
    if (el.width !== w) el.width = w;
    if (el.height !== h) el.height = h;
    const style = getComputedStyle(el);
    const colours = waveColours.map((name) => style.getPropertyValue(name).trim());
    const key = [w, h, dpr, ...colours].join('|');
    if (layers.current?.key !== key) {
      // Bars 2 px wide on a 3 px pitch, spread over the whole width so each covers its own time.
      const bars = Math.max(1, Math.floor(cssWidth / 3));
      const p = resample(peak, bars, 'max'),
        r = resample(rms, bars, 'mean');
      // Drawn against the loudest moment of the file so quiet recordings keep their shape.
      let loudest = 0.001;
      for (const v of peak) if (v > loudest) loudest = v;
      const pitch = w / bars,
        gap = Math.max(1, Math.round(dpr));
      const layer = (peakColour: string, rmsColour: string, peakAlpha: number) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d')!;
        const bar = (values: number[], colour: string, alpha: number) => {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = colour;
          for (let i = 0; i < values.length; i++) {
            const x = Math.round(i * pitch),
              bw = Math.max(1, Math.round((i + 1) * pitch) - x - gap);
            const half = Math.max(0.6 * dpr, (values[i] / loudest) * 0.47 * h);
            const top = Math.round(h / 2 - half);
            ctx.fillRect(x, top, bw, Math.max(1, Math.round(h / 2 + half) - top));
          }
        };
        bar(p, peakColour, peakAlpha);
        bar(r, rmsColour, 1);
        return c;
      };
      layers.current = { key, out: layer(colours[0], colours[1], 1), in: layer(colours[2], colours[3], inPeakAlpha) };
    }
    const ctx = el.getContext('2d')!;
    const { from: a, to: b } = range.current;
    const x0 = Math.round(a * w),
      x1 = Math.round(b * w);
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(layers.current.out, 0, 0);
    if (x1 > x0) {
      ctx.clearRect(x0, 0, x1 - x0, h);
      ctx.drawImage(layers.current.in, x0, 0, x1 - x0, h, x0, 0, x1 - x0, h);
    }
  }, [peak, rms]);
  const schedule = useCallback(() => {
    if (!pending.current) pending.current = requestAnimationFrame(draw);
  }, [draw]);
  // A new source's levels redraw the layers.
  useLayoutEffect(() => {
    layers.current = null;
    schedule();
  }, [peak, rms, schedule]);
  useLayoutEffect(() => {
    range.current = { from, to };
    schedule();
  }, [from, to, schedule]);
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    // Resizes (the window, the split, the tall audio timeline) and theme changes redraw.
    const resized = new ResizeObserver(schedule);
    resized.observe(el);
    const themed = new MutationObserver(schedule);
    themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
    // A move to a screen with another pixel ratio.
    let query: MediaQueryList | undefined;
    const watch = () => {
      query?.removeEventListener('change', onRatio);
      query = matchMedia('(resolution: ' + (window.devicePixelRatio || 1) + 'dppx)');
      query.addEventListener('change', onRatio);
    };
    const onRatio = () => {
      watch();
      schedule();
    };
    watch();
    return () => {
      resized.disconnect();
      themed.disconnect();
      query?.removeEventListener('change', onRatio);
      cancelAnimationFrame(pending.current);
      pending.current = 0;
    };
  }, [schedule]);
  return <canvas ref={canvas} className="studio-wave-canvas" aria-hidden="true" />;
});

/** Frames FFmpeg cuts at even steps, fetched one after another so the engine is never flooded. */
function Filmstrip({ source, width, height }: { source: Source; width: number; height: number }) {
  const thumb = Math.max(24, (height * source.width) / Math.max(1, source.height));
  const count = width > 0 ? Math.max(1, Math.ceil(width / thumb)) : 0;
  const px = Math.max(64, Math.min(960, 2 * Math.round(thumb)));
  const key = source.id + ':' + count + ':' + px;
  const [loaded, setLoaded] = useState({ key: '', count: 0 });
  const shown = loaded.key === key ? loaded.count : 0;
  const next = (i: number) =>
    setLoaded((prev) => ({ key, count: Math.max(prev.key === key ? prev.count : 0, i + 1) }));
  return (
    <div className="studio-film" aria-hidden="true">
      {thumbTimes(count, source.duration).map((at, i) =>
        i <= shown ? (
          <img
            key={key + ':' + i}
            alt=""
            draggable={false}
            style={{ width: thumb }}
            src={ticketed(
              '/api/v1/convert/source/' + encodeURIComponent(source.id) + '/frame?at=' + at + '&width=' + px,
            )}
            onLoad={() => next(i)}
            onError={() => next(i)}
          />
        ) : (
          <span key={key + ':' + i} className="studio-thumb-wait" style={{ width: thumb }} />
        ),
      )}
    </div>
  );
}

const mod = modKey(typeof navigator === 'undefined' ? '' : navigator.platform);
/** The Studio's keys, listed from a button in the transport. */
function Shortcuts({ source, rate }: { source: Source; rate: number }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: globalThis.PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('keydown', escape);
    };
  }, [open]);
  const frame = source.video && source.fps ? 'One frame (' + frameRateLabel(rate) + ')' : 'A hundredth of a second';
  const keys: [string, string][] = [
    ['Space', 'Play or pause'],
    ['← →', frame],
    ['⇧← ⇧→', 'One second'],
    ['I', 'Start the clip at this frame'],
    ['O', 'End the clip after this frame'],
    ['Home', 'Go to the clip’s first frame'],
    ['End', 'Go to the clip’s last frame'],
    [mod + '↩', 'Export'],
  ];
  return (
    <div className="studio-keys" ref={box}>
      <button
        className="studio-icon"
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        <Keyboard size={14} />
      </button>
      {open && (
        <div id={id} className="studio-keys-list" role="group" aria-label="Keyboard shortcuts">
          <dl>
            {keys.map(([key, what]) => (
              <div key={key}>
                <dt>
                  <kbd>{key}</kbd>
                </dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
          <p>Not while typing in a field.</p>
        </div>
      )}
    </div>
  );
}

type Props = {
  studio: Studio;
  source: Source;
  playing: boolean;
  /** Audio-only sources: the timeline is the canvas. */
  tall: boolean;
  toggle(): void;
  playSelection(): void;
  /** While playing, the media element's time drives the playhead without a React render. */
  stopAt: RefObject<number | null>;
};
export function Timeline({ studio: s, source, playing, tall, toggle, playSelection, stopAt }: Props) {
  const duration = source.duration;
  const { playable, rate, trim } = s;
  const [tracks, width] = useWidth<HTMLDivElement>();
  const wave = useWaveform(source);
  const head = useRef<HTMLDivElement>(null),
    clock = useRef<HTMLSpanElement>(null);
  const [snapped, setSnapped] = useState(false);
  const range = s.clipOk ? { from: trim.start / duration, to: trim.end / duration } : { from: 0, to: 1 };
  const trimmed = isTrimmed(s.start, s.end, duration);
  const ruler = rulerTicks(duration, width);
  const showing = frameAt(s.at, rate);

  // The playhead and the clock follow the player every frame while it plays.
  useLayoutEffect(() => {
    const put = (t: number) => {
      head.current?.style.setProperty('--at', String(Math.min(1, Math.max(0, t / duration))));
      if (clock.current) clock.current.textContent = timecode(t);
    };
    if (!playing) {
      put(s.at);
      return;
    }
    let frame = 0;
    const tick = () => {
      const media = s.player.current;
      if (media) {
        if (stopAt.current !== null && media.currentTime >= stopAt.current) {
          media.pause();
          media.currentTime = stopAt.current;
        }
        put(media.currentTime);
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [playing, s.at, s.player, duration, stopAt]);

  const toTime = (clientX: number) => {
    const box = tracks.current!.getBoundingClientRect();
    return Math.max(0, Math.min(duration, ((clientX - box.left) / box.width) * duration));
  };
  // A handle within 8 px of the playhead snaps to the frame showing there.
  const nearPlayhead = (t: number) => width > 0 && (Math.abs(t - s.now()) / duration) * width <= 8;
  function handle(which: 'start' | 'end') {
    const start = which === 'start';
    const value = start ? trim.start : trim.end;
    const frames = framesBetween(0, value, rate);
    return {
      role: 'slider',
      tabIndex: 0,
      'aria-label': start ? 'Trim start' : 'Trim end',
      'aria-valuemin': 0,
      'aria-valuemax': Math.round(duration * 1000) / 1000,
      'aria-valuenow': Math.round(value * 1000) / 1000,
      'aria-valuetext': timecode(value) + (source.video && source.fps ? ', frame ' + frames : ''),
      title: (start ? 'Trim start' : 'Trim end') + ': drag, or use the arrow keys (⇧ for a second). It snaps to the playhead.',
      className: 'studio-handle studio-handle-' + which,
      style: { left: (value / duration) * 100 + '%' },
      onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        e.preventDefault();
        e.currentTarget.focus({ preventScroll: true });
        s.player.current?.pause();
        follow(
          e,
          (move) => {
            const t = toTime(move.clientX);
            const snap = nearPlayhead(t);
            setSnapped(snap);
            if (snap) (start ? s.markIn : s.markOut)();
            else (start ? s.setIn : s.setOut)(t);
          },
          () => setSnapped(false),
        );
      },
      onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
        const delta = e.shiftKey ? 1 : 1 / rate;
        const to =
          e.key === 'ArrowLeft' || e.key === 'ArrowDown'
            ? value - delta
            : e.key === 'ArrowRight' || e.key === 'ArrowUp'
              ? value + delta
              : e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? duration
                  : null;
        if (to === null || e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        (start ? s.setIn : s.setOut)(to);
      },
    };
  }
  const minimum = s.minLength;

  return (
    <div className={'studio-timeline' + (tall ? ' tall' : '')}>
      <div className="studio-transport">
        <button
          className="studio-round"
          disabled={!playable}
          aria-label={playing ? 'Pause' : 'Play'}
          aria-keyshortcuts="Space"
          title={playable ? (playing ? 'Pause (Space)' : 'Play (Space)') : 'This codec does not play here; frames still come from FFmpeg.'}
          onClick={toggle}
        >
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <button
          className="studio-pill"
          disabled={!playable || !s.clipOk}
          title="Play from the clip’s start to its end"
          onClick={playSelection}
        >
          <Repeat size={14} />
          <span className="studio-pill-label">Play selection</span>
        </button>
        <span className="studio-clock">
          <span ref={clock}>{timecode(s.at)}</span>
          <span className="studio-clock-total"> / {timecode(duration)}</span>
        </span>
        <span className="studio-spacer" />
        <button
          className="studio-pill"
          title="Start the clip at this frame (I)"
          aria-keyshortcuts="I"
          disabled={s.clipOk && showing / rate > trim.end - minimum + 1e-9}
          onClick={s.markIn}
        >
          <ArrowLeftToLine size={14} />
          <span className="studio-pill-label">Start here</span>
        </button>
        <button
          className="studio-pill"
          title="End the clip after this frame (O)"
          aria-keyshortcuts="O"
          disabled={s.clipOk && (showing + 1) / rate < trim.start + minimum - 1e-9}
          onClick={s.markOut}
        >
          <ArrowRightToLine size={14} />
          <span className="studio-pill-label">End here</span>
        </button>
        <button className="studio-pill" title="Keep the whole file" disabled={!trimmed && s.clipOk} onClick={s.fullLength}>
          <RotateCcw size={14} />
          <span className="studio-pill-label">Full length</span>
        </button>
        <Shortcuts source={source} rate={rate} />
      </div>
      <div
        ref={tracks}
        className={'studio-tracks' + (snapped ? ' snapped' : '')}
        role="group"
        aria-label={'Timeline, ' + timecode(duration)}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          s.seek(toTime(e.clientX));
          follow(e, (move) => s.seek(toTime(move.clientX)));
        }}
      >
        <div className="studio-ruler" aria-hidden="true">
          {ruler.minor.map((t) => (
            <i key={t} style={{ left: (t / duration) * 100 + '%' }} />
          ))}
          {ruler.ticks.map((t, i) => (
            <span key={t} style={{ left: (t / duration) * 100 + '%' }}>
              {ruler.labelled[i] ? rulerLabel(t, ruler.step) : ''}
            </span>
          ))}
        </div>
        {source.video && <Filmstrip source={source} width={width} height={tall ? 56 : 40} />}
        {source.audio ? (
          <div className="studio-wave" aria-busy={!wave}>
            {wave && 'peak' in wave ? (
              <Waveform peak={wave.peak} rms={wave.rms} from={range.from} to={range.to} />
            ) : (
              <span className={'studio-track-note' + (wave ? '' : ' loading')}>{wave ? wave.error : 'Reading the audio…'}</span>
            )}
          </div>
        ) : (
          <div className="studio-wave none">
            <span className="studio-track-note">No audio track</span>
          </div>
        )}
        {s.clipOk && (
          <>
            <i className="studio-shade" style={{ left: 0, width: range.from * 100 + '%' }} />
            <i className="studio-shade" style={{ left: range.to * 100 + '%', right: 0 }} />
            <i
              className="studio-range"
              style={{ left: range.from * 100 + '%', width: (range.to - range.from) * 100 + '%' }}
            />
            <div {...handle('start')} />
            <div {...handle('end')} />
          </>
        )}
        <div
          ref={head}
          className="studio-playhead"
          role="slider"
          tabIndex={0}
          aria-label="Playhead"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration * 100) / 100}
          aria-valuenow={Math.round(s.at * 100) / 100}
          aria-valuetext={timecode(s.at) + (source.video && source.fps ? ', frame ' + showing : '')}
          onKeyDown={(e) => {
            if (e.metaKey || e.ctrlKey || e.altKey) return;
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              const sign = e.key === 'ArrowLeft' ? -1 : 1;
              if (e.shiftKey) s.stepBy(0, sign);
              else s.stepBy(sign);
            } else if (e.key === 'Home') s.seek(0);
            else if (e.key === 'End') s.seek(frameSeek(lastFrame(duration, rate), rate));
            else return;
            e.preventDefault();
          }}
        />
      </div>
    </div>
  );
}

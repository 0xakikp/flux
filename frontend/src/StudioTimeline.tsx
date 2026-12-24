// The Media Studio timeline. Every mark on it is real: the ruler
// is the source's duration, the filmstrip is frames FFmpeg cuts through the engine, the
// waveform is the engine's decode of the audio track, and the trim handles set the same start
// and end the cutter sends.
import {
  memo,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import { ArrowLeftToLine, ArrowRightToLine, Pause, Play, Repeat, RotateCcw } from 'lucide-react';
import { mediaUrl as ticketed, request } from './api';
import { follow } from './pointerDrag';
import type { Studio } from './useStudio';
import {
  isTrimmed,
  resample,
  rulerTicks,
  thumbTimes,
  time,
  timecode,
  trimValue,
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
/** The engine's waveform for a source with audio (GET /convert/source/:id/waveform). */
function useWaveform(source: Source) {
  const [wave, setWave] = useState<Wave>();
  const { id, audio } = source;
  useEffect(() => {
    if (!audio) return;
    const ctl = new AbortController();
    request<{ peak: number[]; rms: number[] }>(
      '/convert/source/' + encodeURIComponent(id) + '/waveform?points=1200',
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

const Waveform = memo(function Waveform({
  peak,
  rms,
  width,
  from,
  to,
}: {
  peak: number[];
  rms: number[];
  width: number;
  from: number;
  to: number;
}) {
  const clip = 'studio-wave-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const bars = Math.max(1, Math.floor(width / 3));
  const paths = useMemo(() => {
    const p = resample(peak, bars, 'max'),
      r = resample(rms, bars, 'mean');
    // Drawn against the loudest moment of the file so quiet recordings keep their shape.
    let loudest = 0.001;
    for (const v of peak) if (v > loudest) loudest = v;
    const bar = (v: number, i: number) => {
      const h = Math.max(0.6, (v / loudest) * 47);
      return 'M' + i * 3 + ' ' + (50 - h).toFixed(2) + 'h2v' + (2 * h).toFixed(2) + 'h-2z';
    };
    return { peak: p.map(bar).join(''), rms: r.map(bar).join('') };
  }, [peak, rms, bars]);
  const w = bars * 3;
  const shapes = (
    <>
      <path className="studio-peak" d={paths.peak} />
      <path className="studio-rms" d={paths.rms} />
    </>
  );
  return (
    <svg className="studio-wave-svg" viewBox={'0 0 ' + w + ' 100'} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <clipPath id={clip}>
          <rect x={from * w} y="0" width={Math.max(0, (to - from) * w)} height="100" />
        </clipPath>
      </defs>
      <g className="studio-wave-out">{shapes}</g>
      <g className="studio-wave-in" clipPath={'url(#' + clip + ')'}>
        {shapes}
      </g>
    </svg>
  );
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

function rulerLabel(t: number, step: number) {
  return step < 1 ? time(t) + '.' + Math.round((t % 1) * 10) : time(t);
}

type Props = {
  studio: Studio;
  source: Source;
  playing: boolean;
  playable: boolean;
  /** Audio-only sources: the timeline is the canvas. */
  tall: boolean;
  seek(t: number): void;
  toggle(): void;
  playSelection(): void;
  /** While playing, the media element's time drives the playhead without a React render. */
  stopAt: RefObject<number | null>;
};
export function Timeline({ studio: s, source, playing, playable, tall, seek, toggle, playSelection, stopAt }: Props) {
  const duration = source.duration;
  const [tracks, width] = useWidth<HTMLDivElement>();
  const wave = useWaveform(source);
  const head = useRef<HTMLDivElement>(null),
    clock = useRef<HTMLSpanElement>(null);
  const start = Number(s.start),
    end = Number(s.end);
  const range = s.clipOk ? { from: start / duration, to: end / duration } : { from: 0, to: 1 };
  const trimmed = isTrimmed(s.start, s.end, duration);
  const { step, ticks } = rulerTicks(duration, width);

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
  const min = Math.min(0.1, duration / 2);
  function setStart(t: number) {
    s.setStart(trimValue(Math.max(0, Math.min(t, (s.clipOk ? end : duration) - min)), duration));
  }
  function setEnd(t: number) {
    s.setEnd(trimValue(Math.min(duration, Math.max(t, (s.clipOk ? start : 0) + min)), duration));
  }
  function handle(which: 'start' | 'end') {
    const value = which === 'start' ? start : end;
    const set = which === 'start' ? setStart : setEnd;
    return {
      role: 'slider',
      tabIndex: 0,
      'aria-label': which === 'start' ? 'Trim start' : 'Trim end',
      'aria-valuemin': 0,
      'aria-valuemax': Math.round(duration * 100) / 100,
      'aria-valuenow': Math.round(value * 100) / 100,
      'aria-valuetext': timecode(value),
      className: 'studio-handle studio-handle-' + which,
      style: { left: (value / duration) * 100 + '%' },
      onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        e.preventDefault();
        e.currentTarget.focus();
        follow(e, (move) => set(toTime(move.clientX)));
      },
      onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
        const delta = e.shiftKey ? 1 : 0.1;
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
        if (to === null) return;
        e.preventDefault();
        set(to);
      },
    };
  }
  const at = () => s.player.current?.currentTime ?? s.at;

  return (
    <div className={'studio-timeline' + (tall ? ' tall' : '')}>
      <div className="studio-transport">
        <button
          className="studio-round"
          disabled={!playable}
          aria-label={playing ? 'Pause' : 'Play'}
          title={playable ? undefined : 'This codec does not play here; frames still come from FFmpeg.'}
          onClick={toggle}
        >
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <button className="studio-pill" disabled={!playable || !s.clipOk} onClick={playSelection}>
          <Repeat size={14} />
          Play selection
        </button>
        <span className="studio-clock">
          <span ref={clock}>{timecode(s.at)}</span>
          <span className="studio-clock-total"> / {timecode(duration)}</span>
        </span>
        <span className="studio-spacer" />
        <button
          className="studio-pill"
          title="Set the trim start at the playhead"
          disabled={s.clipOk && s.at >= end - min}
          onClick={() => setStart(at())}
        >
          <ArrowLeftToLine size={14} />
          Start here
        </button>
        <button
          className="studio-pill"
          title="Set the trim end at the playhead"
          disabled={s.clipOk && s.at <= start + min}
          onClick={() => setEnd(at())}
        >
          <ArrowRightToLine size={14} />
          End here
        </button>
        <button
          className="studio-pill"
          disabled={!trimmed && s.clipOk}
          onClick={() => {
            s.setStart('0');
            s.setEnd(String(duration));
          }}
        >
          <RotateCcw size={14} />
          Full length
        </button>
      </div>
      <div
        ref={tracks}
        className="studio-tracks"
        role="group"
        aria-label={'Timeline, ' + timecode(duration)}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          seek(toTime(e.clientX));
          follow(e, (move) => seek(toTime(move.clientX)));
        }}
      >
        <div className="studio-ruler" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} style={{ left: (t / duration) * 100 + '%' }}>
              {t < duration - step / 2 && rulerLabel(t, step)}
            </span>
          ))}
        </div>
        {source.video && <Filmstrip source={source} width={width} height={tall ? 56 : 40} />}
        {source.audio ? (
          <div className="studio-wave">
            {wave && 'peak' in wave ? (
              <Waveform peak={wave.peak} rms={wave.rms} width={width} from={range.from} to={range.to} />
            ) : (
              <span className="studio-track-note">{wave ? wave.error : 'Reading the audio…'}</span>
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
          aria-valuetext={timecode(s.at)}
          onKeyDown={(e) => {
            const delta = e.shiftKey ? 1 : 0.1;
            const now = at();
            const to =
              e.key === 'ArrowLeft'
                ? now - delta
                : e.key === 'ArrowRight'
                  ? now + delta
                  : e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? duration
                      : null;
            if (to === null) return;
            e.preventDefault();
            seek(Math.max(0, Math.min(duration, to)));
          }}
        />
      </div>
    </div>
  );
}

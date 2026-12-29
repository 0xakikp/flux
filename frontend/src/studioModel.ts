// Media Studio's rules, so the Studio exports exactly what it shows. Kept free of imports so Node
// can test it directly (frontend/test/studio-model.test.ts).

/** What the engine's probe reports about a source (backend/src/services/media-studio.ts). */
export type Source = {
  id: string;
  name: string;
  duration: number;
  width: number;
  height: number;
  video: string | null;
  audio: string | null;
  // Reported by engines with the Studio metadata; absent from older ones.
  size?: number;
  container?: string | null;
  bitRate?: number | null;
  fps?: number | null;
  sampleRate?: number | null;
  channels?: number | null;
  channelLayout?: string | null;
};
/** One output format from /convert/formats; the encoder names come from newer engines. */
export type Format = { id: string; type: 'video' | 'audio'; video?: string | null; audio?: string };
export type Quality = 'high' | 'medium' | 'low';
/** The engine's meaning of each quality (`qualities` in /convert/formats). */
export type QualityTable = Record<Quality, { crf: number; mpeg4: number; audioBitrate: string }>;
export type Tool = 'Convert' | 'Audio cutter' | 'Reframe';
export const toolNames: readonly Tool[] = ['Convert', 'Audio cutter', 'Reframe'];
export const ratios = ['9:16', '4:5', '1:1', '16:9', '4:3', '3:2', '2:3'] as const;
/** Formats whose quality is fixed: the encoder ignores the quality setting. */
export const lossless = ['aiff', 'wav', 'flac'];

export function time(seconds: number) {
  const whole = Math.floor(seconds);
  return [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60]
    .slice(whole >= 3600 ? 0 : 1)
    .map((v, i) => (i ? String(v).padStart(2, '0') : v))
    .join(':');
}
/** Time with hundredths, for the timeline and trim points: 0:03.24, 1:02:03.50. */
export function timecode(seconds: number) {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const hundredths = Math.round(safe * 100);
  const whole = Math.floor(hundredths / 100);
  return time(whole) + '.' + String(hundredths % 100).padStart(2, '0');
}

/** Whether a tool can work on a source: cutting needs audio, reframing needs video. */
export function toolFits(tool: Tool, source?: Pick<Source, 'video' | 'audio'>) {
  if (!source || tool === 'Convert') return true;
  return tool === 'Audio cutter' ? !!source.audio : !!source.video;
}

export function allowedFormats(formats: Format[], tool: Tool, source?: Pick<Source, 'video' | 'audio'>) {
  return formats
    .filter((f) => (tool === 'Audio cutter' ? f.type === 'audio' : tool === 'Reframe' ? f.type === 'video' : true))
    .filter((f) => !source || (f.type === 'video' ? source.video : source.audio));
}
export function selectedFormat(allowed: Format[], wanted: string) {
  return allowed.find((f) => f.id === wanted)?.id || allowed[0]?.id || '';
}

export type Crop = { ratio: string; zoom: number; x: number; y: number };
/** The crop the engine will cut, in source pixels: even sizes, as encodingArgs computes it. */
export function cropBox(source: Pick<Source, 'width' | 'height'> | undefined, crop: Crop) {
  const [p, q] = crop.ratio.split(':').map(Number);
  const unit = source ? 2 * Math.floor(Math.min(source.width / p, source.height / q) / crop.zoom / 2) : 0;
  const width = p * unit,
    height = q * unit;
  return {
    p,
    q,
    unit,
    width,
    height,
    left: source ? 2 * Math.round(((source.width - width) * crop.x) / 2) : 0,
    top: source ? 2 * Math.round(((source.height - height) * crop.y) / 2) : 0,
  };
}
/** Framing that puts a crop of `width` source pixels with its left/top edge at the given point. */
export function framingFor(
  source: Pick<Source, 'width' | 'height'>,
  ratio: string,
  width: number,
  left: number,
  top: number,
) {
  const [p, q] = ratio.split(':').map(Number);
  const largest = Math.min(source.width / p, source.height / q) * p;
  const zoom = Math.max(1, Math.min(4, largest / Math.max(1, width)));
  const box = cropBox(source, { ratio, zoom, x: 0.5, y: 0.5 });
  const fraction = (offset: number, slack: number) => (slack > 0 ? Math.max(0, Math.min(1, offset / slack)) : 0.5);
  return { zoom, x: fraction(left, source.width - box.width), y: fraction(top, source.height - box.height) };
}

/** A start and end (as typed) that the engine accepts for this source. */
export function clipValid(start: string, end: string, duration: number) {
  return (
    start.trim() !== '' &&
    end.trim() !== '' &&
    Number(start) >= 0 &&
    Number(end) > Number(start) &&
    Number(end) <= (duration || 0) + 0.001
  );
}
/** A valid range that leaves part of the source out. */
export function isTrimmed(start: string, end: string, duration: number) {
  return clipValid(start, end, duration) && (Number(start) > 0.0005 || Number(end) < duration - 0.0005);
}
/** Seconds as the trim fields hold them: hundredths, and the exact duration at the very end. */
export function trimValue(seconds: number, duration: number) {
  if (seconds >= duration - 0.005) return String(duration);
  return String(Math.max(0, Math.round(seconds * 100) / 100));
}

// Frame-accurate trim. A video steps and snaps by its own frame rate, as ffprobe reports it; a
// source without one (audio, or a video that does not say) by hundredths of a second, the
// precision of the timecode. Trim points are frame boundaries: the In point is the first frame
// kept, the Out point the end of the last one, so the clip is (out − in) × rate frames long.
/** Steps per second: the video's frame rate, or 100 when there is none. */
export function stepRate(source?: Pick<Source, 'video' | 'fps'>) {
  return source?.video && source.fps && source.fps > 0 ? source.fps : 100;
}
/** The frame (or hundredth) that is showing at `t`. */
export function frameAt(t: number, rate: number) {
  return Math.max(0, Math.floor(t * rate + 1e-6));
}
/** The last frame that starts inside the source. */
export function lastFrame(duration: number, rate: number) {
  return Math.max(0, Math.ceil(duration * rate - 1e-6) - 1);
}
/**
 * Where to seek to show frame `k`: just after its start, so the player never lands on the
 * boundary and shows the frame before it.
 */
export function frameSeek(k: number, rate: number) {
  return k / rate + Math.min(0.001, 0.25 / rate);
}
/** The playhead moved by whole frames (or by seconds, landing on the frame showing then). */
export function stepFrom(t: number, rate: number, duration: number, frames = 0, seconds = 0) {
  const k = seconds ? frameAt(t + seconds, rate) : frameAt(t, rate) + frames;
  return frameSeek(Math.max(0, Math.min(lastFrame(duration, rate), k)), rate);
}
/** The shortest clip the trim allows: a tenth of a second, in whole frames, and never more than the source. */
export function minClip(rate: number, duration: number) {
  return Math.min(duration, Math.max(1, Math.ceil(0.1 * rate - 1e-9)) / rate);
}
/**
 * A boundary as the trim fields hold it: milliseconds rounded down, so the engine's cut never
 * starts after the frame it should keep; the exact duration at the end.
 */
export function boundaryValue(t: number, duration: number) {
  if (t >= duration - 1e-6) return String(duration);
  return String(Math.max(0, Math.floor(t * 1000 + 1e-6) / 1000));
}
export type Trim = { start: number; end: number };
/** A new In point at boundary `t` (seconds), kept before the Out point by at least minClip. */
export function trimIn(t: number, trim: Trim, rate: number, duration: number) {
  const b = Math.round(t * rate) / rate;
  return Math.max(0, Math.min(b, trim.end - minClip(rate, duration) + 1e-9));
}
/** A new Out point at boundary `t`, kept after the In point by at least minClip. */
export function trimOut(t: number, trim: Trim, rate: number, duration: number) {
  const b = t >= duration - 0.5 / rate ? duration : Math.round(t * rate) / rate;
  return Math.min(duration, Math.max(b, trim.start + minClip(rate, duration) - 1e-9));
}
/** I: the frame showing becomes the first one kept. */
export const inAtPlayhead = (at: number, trim: Trim, rate: number, duration: number) =>
  trimIn(frameAt(at, rate) / rate, trim, rate, duration);
/** O: the frame showing becomes the last one kept. */
export const outAtPlayhead = (at: number, trim: Trim, rate: number, duration: number) =>
  trimOut((frameAt(at, rate) + 1) / rate, trim, rate, duration);
/** Where End goes: the last frame inside the trim. */
export function lastKept(trim: Trim, rate: number) {
  return frameSeek(Math.max(Math.round(trim.start * rate), Math.ceil(trim.end * rate - 1e-6) - 1), rate);
}
/** Where Home goes: the first frame kept. */
export const firstKept = (trim: Trim, rate: number) => frameSeek(Math.round(trim.start * rate), rate);
/** The modifier key's name in shortcut hints: ⌘ on a Mac, Ctrl elsewhere. */
export const modKey = (platform: string) => (/^(Mac|iPhone|iPad)/.test(platform) ? '⌘' : 'Ctrl+');
/** Frames between two boundaries. */
export function framesBetween(start: number, end: number, rate: number) {
  return Math.max(0, Math.round((end - start) * rate));
}
/**
 * A time typed into a trim field: seconds ("83.5"), minutes and seconds ("1:23.5") or hours too
 * ("1:02:03.25"); a comma works as the decimal mark. Null when it is not a time.
 */
export function parseTime(text: string): number | null {
  const parts = text.trim().replace(',', '.').split(':');
  if (parts.length > 3 || parts.some((p) => !/^\d*\.?\d*$/.test(p) || p === '' || p === '.')) return null;
  if (parts.slice(0, -1).some((p) => p.includes('.'))) return null;
  const value = parts.reduce((total, p) => total * 60 + Number(p), 0);
  return Number.isFinite(value) ? value : null;
}

// Output size (D). Steps are the short side, so a vertical 1080 is 1080 × 1920.
export const scaleSteps = [2160, 1440, 1080, 720, 480, 360];
/** Sizes smaller than the output; FLUX never offers to upscale. */
export function scaleOptions(width: number, height: number) {
  const short = Math.min(width, height);
  return scaleSteps.filter((step) => step < short);
}
/** The engine's resolution argument: the short side fixed, the other even and in proportion. */
export function resolutionFor(width: number, height: number, short: number) {
  return width >= height ? '-2:' + short : short + ':-2';
}
/** What FFmpeg makes of resolutionFor: -2 rounds to the nearest even size (av_rescale). */
export function scaledSize(width: number, height: number, short: number | null) {
  if (!short) return { width, height };
  return width >= height
    ? { width: 2 * Math.round((short * width) / (height * 2)), height: short }
    : { width: short, height: 2 * Math.round((short * height) / (width * 2)) };
}

/** Everything an export depends on. */
export type Plan = {
  tool: Tool;
  format: string;
  quality: Quality;
  start: string;
  end: string;
  crop: Crop;
  /** Short side in pixels, or null for the source size. D only. */
  scale: number | null;
};
/** Pixel size before any scaling: the crop when reframing, the source otherwise. */
export function framedSize(source: Pick<Source, 'width' | 'height'>, plan: Pick<Plan, 'tool' | 'crop'>) {
  if (plan.tool !== 'Reframe') return { width: source.width, height: source.height };
  const box = cropBox(source, plan.crop);
  return { width: box.width, height: box.height };
}
/** The scale that applies: one offered for this output, else none. */
export function effectiveScale(source: Pick<Source, 'width' | 'height' | 'video'>, plan: Plan, type?: string) {
  if (!plan.scale || !source.video || type !== 'video') return null;
  const { width, height } = framedSize(source, plan);
  return scaleOptions(width, height).includes(plan.scale) ? plan.scale : null;
}
/** Final picture size, as the inspector shows it. */
export function outputSize(source: Pick<Source, 'width' | 'height' | 'video'>, plan: Plan, type?: string) {
  const { width, height } = framedSize(source, plan);
  return scaledSize(width, height, effectiveScale(source, plan, type));
}

export function canExport(source: Source | undefined, plan: Plan, selected: string) {
  if (!source || !selected) return false;
  // The range is on every tool's timeline, so a range the Studio cannot send blocks the export.
  if (!clipValid(plan.start, plan.end, source.duration)) return false;
  if (plan.tool === 'Reframe' && !(source.video && cropBox(source, plan.crop).unit > 0)) return false;
  return true;
}
/**
 * The POST /convert body. The timeline and the output size are on every tool, so any export
 * sends a trimmed range and a smaller size when they are set (the cutter always sends its range),
 * and Reframe sends its crop; all are options the engine already takes.
 */
export function exportBody(source: Source, plan: Plan, formats: Format[], selected: string) {
  const cutter = plan.tool === 'Audio cutter';
  const range =
    cutter || isTrimmed(plan.start, plan.end, source.duration)
      ? { start: Number(plan.start), end: Number(plan.end) }
      : {};
  const type = formats.find((f) => f.id === selected)?.type;
  const scale = effectiveScale(source, plan, type);
  const size = framedSize(source, plan);
  return {
    sourceId: source.id,
    outputFormat: selected,
    quality: plan.quality,
    ...range,
    ...(plan.tool === 'Reframe' ? { crop: plan.crop } : {}),
    ...(scale ? { resolution: resolutionFor(size.width, size.height, scale) } : {}),
  };
}

// Presets: names for combinations of real export parameters. Applying one sets those
// parameters; it is shown as chosen only while every one of them still holds.
export type Preset = {
  id: string;
  label: string;
  kind: 'video' | 'audio';
  /** The tool a preset needs. Audio presets work from Convert and the cutter alike. */
  tool?: Tool;
  format: string;
  quality: Quality;
  ratio?: (typeof ratios)[number];
  /** Short side the preset asks for; applied only when the output is larger. */
  scale?: number;
};
export const presets: readonly Preset[] = [
  { id: 'web', label: 'Web MP4', kind: 'video', tool: 'Convert', format: 'mp4', quality: 'medium' },
  { id: 'master', label: 'Master MOV', kind: 'video', tool: 'Convert', format: 'mov', quality: 'high' },
  { id: 'compact', label: 'Compact WebM', kind: 'video', tool: 'Convert', format: 'webm', quality: 'low', scale: 720 },
  { id: 'vertical', label: 'Vertical 9:16', kind: 'video', tool: 'Reframe', format: 'mp4', quality: 'high', ratio: '9:16', scale: 1080 },
  { id: 'square', label: 'Square 1:1', kind: 'video', tool: 'Reframe', format: 'mp4', quality: 'medium', ratio: '1:1', scale: 1080 },
  { id: 'portrait', label: 'Feed 4:5', kind: 'video', tool: 'Reframe', format: 'mp4', quality: 'medium', ratio: '4:5', scale: 1080 },
  { id: 'podcast', label: 'Podcast MP3', kind: 'audio', format: 'mp3', quality: 'medium' },
  { id: 'voice', label: 'Voice Opus', kind: 'audio', format: 'opus', quality: 'low' },
  { id: 'apple', label: 'AAC M4A', kind: 'audio', format: 'm4a', quality: 'high' },
  { id: 'lossless', label: 'Lossless FLAC', kind: 'audio', format: 'flac', quality: 'medium' },
  { id: 'edit', label: 'WAV for editing', kind: 'audio', format: 'wav', quality: 'medium' },
];
/** The tool a preset puts the Studio in, given the one in use. */
export function presetTool(preset: Preset, current: Tool): Tool {
  return preset.tool ?? (current === 'Reframe' ? 'Audio cutter' : current);
}
/**
 * Presets this engine can encode, this source can feed and the current tool offers: Reframe
 * its framings, the cutter the audio ones, Convert whole-picture video and audio.
 */
export function presetsFor(source: Pick<Source, 'video' | 'audio'> | undefined, formats: Format[], tool?: Tool) {
  return presets.filter(
    (preset) =>
      formats.some((f) => f.id === preset.format) &&
      (!source || (preset.kind === 'video' ? !!source.video : !!source.audio)) &&
      (!tool ||
        (tool === 'Reframe'
          ? preset.tool === 'Reframe'
          : tool === 'Audio cutter'
            ? preset.kind === 'audio'
            : preset.tool !== 'Reframe')),
  );
}
/** The parameters a preset sets for this source. Framing (zoom and position) is left as it is. */
export function presetPlan(preset: Preset, plan: Plan, source?: Pick<Source, 'width' | 'height' | 'video'>): Plan {
  const next: Plan = {
    ...plan,
    tool: presetTool(preset, plan.tool),
    format: preset.format,
    quality: preset.quality,
    crop: preset.ratio ? { ...plan.crop, ratio: preset.ratio } : plan.crop,
    scale: null,
  };
  if (preset.scale && source?.video) {
    const { width, height } = framedSize(source, next);
    if (scaleOptions(width, height).includes(preset.scale)) next.scale = preset.scale;
  }
  return next;
}
export function presetActive(preset: Preset, plan: Plan, source?: Pick<Source, 'width' | 'height' | 'video'>) {
  const wanted = presetPlan(preset, plan, source);
  return (
    plan.tool === wanted.tool &&
    plan.format === wanted.format &&
    (lossless.includes(plan.format) || plan.quality === wanted.quality) &&
    plan.crop.ratio === wanted.crop.ratio &&
    (preset.kind === 'audio' || (plan.scale ?? null) === wanted.scale)
  );
}

// Encoder names and settings for the export summary, from the engine's catalog.
const encoderNames: Record<string, string> = {
  libx264: 'H.264',
  'libvpx-vp9': 'VP9',
  mpeg4: 'MPEG-4 Part 2',
  aac: 'AAC',
  libopus: 'Opus',
  libmp3lame: 'MP3',
  pcm_s16le: 'PCM 16-bit',
  pcm_s16be: 'PCM 16-bit',
  flac: 'FLAC',
};
export const encoderName = (id: string) => encoderNames[id] || id;
/** How the engine sets the encoder's quality: CRF, a fixed quantiser or a bit rate. */
export function encoderSetting(encoder: string, quality: Quality, table?: QualityTable) {
  if (!table) return '';
  const q = table[quality];
  if (encoder === 'libx264' || encoder === 'libvpx-vp9') return 'CRF ' + q.crf;
  if (encoder === 'mpeg4') return 'q ' + q.mpeg4;
  if (['libmp3lame', 'aac', 'libopus'].includes(encoder)) return q.audioBitrate.replace(/k$/, ' kb/s');
  return 'lossless';
}
const codecNames: Record<string, string> = {
  h264: 'H.264',
  hevc: 'HEVC',
  vp8: 'VP8',
  vp9: 'VP9',
  av1: 'AV1',
  prores: 'ProRes',
  mpeg4: 'MPEG-4',
  aac: 'AAC',
  mp3: 'MP3',
  opus: 'Opus',
  vorbis: 'Vorbis',
  flac: 'FLAC',
  alac: 'ALAC',
  ac3: 'AC-3',
  eac3: 'E-AC-3',
};
/** A codec as ffprobe names it (h264, pcm_s16le) in the words people use. */
export const codecName = (id: string) => codecNames[id] || (id.startsWith('pcm_') ? 'PCM' : id.toUpperCase());
export function channelsLabel(channels?: number | null, layout?: string | null) {
  if (!channels) return '';
  if (layout && /^(mono|stereo)$/.test(layout)) return layout;
  if (layout && /^\d\.\d/.test(layout)) return layout.replace(/\(.*\)$/, '');
  return channels === 1 ? 'mono' : channels === 2 ? 'stereo' : channels + ' channels';
}
export function sampleRateLabel(rate?: number | null) {
  return rate ? Number((rate / 1000).toFixed(1)) + ' kHz' : '';
}
export function frameRateLabel(fps?: number | null) {
  return fps ? Number(fps.toFixed(2)) + ' fps' : '';
}
export function bitRateLabel(bits?: number | null) {
  if (!bits) return '';
  return bits >= 1e6 ? Number((bits / 1e6).toFixed(1)) + ' Mb/s' : Math.round(bits / 1000) + ' kb/s';
}

// Waveform and timeline.
/** Folds levels into `count` buckets: the largest value for peaks, the mean for rms. */
export function resample(values: readonly number[], count: number, mode: 'max' | 'mean' = 'max') {
  if (count <= 0 || !values.length) return [];
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const from = Math.floor((i * values.length) / count);
    const to = Math.max(from + 1, Math.floor(((i + 1) * values.length) / count));
    let acc = 0;
    for (let j = from; j < to; j++) acc = mode === 'max' ? Math.max(acc, values[j]) : acc + values[j];
    out.push(mode === 'max' ? acc : acc / (to - from));
  }
  return out;
}
const steps = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 28800];
/** The smallest round interval that keeps ruler labels at least `gap` pixels apart. */
export function rulerStep(duration: number, width: number, gap = 72) {
  if (duration <= 0 || width <= 0) return 1;
  return steps.find((step) => (step / duration) * width >= gap) ?? steps[steps.length - 1];
}
/** A ruler label: the time, with tenths or hundredths when the step needs them. */
export function rulerLabel(t: number, step: number) {
  const hundredths = Math.round(t * 100);
  const whole = time(Math.floor(hundredths / 100));
  if (step >= 1) return whole;
  const fraction = String(hundredths % 100).padStart(2, '0');
  return whole + '.' + (step < 0.1 ? fraction : fraction[0]);
}
/** Ruler labels are 11 px Geist Mono, 7 px from their tick: this many pixels wide. */
export const labelWidth = (label: string) => 7 + label.length * 6.7;
/**
 * The ruler for a width: labelled ticks at a round step whose labels never meet, minor ticks
 * between them where there is room (6 px or more apart), and no label that would run past the
 * end of the track.
 */
export function rulerTicks(duration: number, width: number, gap = 72) {
  const step = rulerStep(duration, width, gap);
  const ticks: number[] = [];
  for (let t = 0; t <= duration + 1e-9; t = Math.round((t + step) * 1000) / 1000) ticks.push(t);
  const px = (t: number) => (duration > 0 ? (t / duration) * width : 0);
  const labelled = ticks.map((t) => px(t) + labelWidth(rulerLabel(t, step)) <= width + 0.5);
  // Minor ticks: the largest count of round parts of the step that keeps them 6 px apart.
  let minor: number[] = [];
  const divisions = [10, 6, 5, 4, 3, 2].find((n) => {
    const part = step / n;
    return steps.some((s) => Math.abs(s - part) < 1e-9) && px(part) >= 6;
  });
  if (divisions) {
    const part = step / divisions;
    for (let i = 1, t = part; t < duration - 1e-9; i++, t = Math.round(i * part * 1000) / 1000)
      if (i % divisions) minor.push(t);
  }
  if (minor.length > 4000) minor = [];
  return { step, ticks, labelled, minor };
}
/** Where to take `count` evenly spread thumbnails: the middle of each slot, inside the file. */
export function thumbTimes(count: number, duration: number) {
  return Array.from({ length: Math.max(0, count) }, (_, i) =>
    Math.min(Math.max(0, duration - 0.1), Math.round((((i + 0.5) * duration) / count) * 100) / 100),
  );
}
/** A folder short enough for a narrow column: its last two parts, the rest as an ellipsis. */
export function shortPath(path: string, max = 34) {
  if (path.length <= max) return path;
  const parts = path.split('/').filter(Boolean);
  return '…/' + parts.slice(-2).join('/');
}
/** Conversion jobs, newest first: the Studio's export queue. */
export function exportsOf<T extends { type: string; createdAt: string }>(jobs: readonly T[]) {
  return jobs
    .filter((job) => job.type === 'convert')
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

/**
 * Whether a refused play() means the window cannot play this source, so the Studio should show
 * FFmpeg's frames instead. A play() cut short by a pause, a frame step or a new source
 * (AbortError), or one the window does not allow yet (NotAllowedError), says nothing about the
 * codec; the media element's error event reports a source it cannot decode.
 */
export function cannotPlay(err: unknown) {
  return typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'NotSupportedError';
}

/**
 * Whether an export whose Stop was refused is still encoding. Stop can cross the export's end: the
 * engine refuses it once the file is being saved or the export has ended, and the list may hear of
 * that end a moment after the refusal. So this waits up to `patience` ms for `status` (the export's
 * status in the list, undefined once it is gone) to leave 'converting'. Only a refusal for an export
 * still encoding after that is news.
 */
export async function stillEncoding(status: () => string | undefined, patience = 1500, step = 100) {
  for (let waited = 0; waited < patience && status() === 'converting'; waited += step)
    await new Promise((resolve) => setTimeout(resolve, step));
  return status() === 'converting';
}

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { constants } from 'node:fs';
import { copyFile, link, mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { z } from 'zod';
import { resolveBinary } from '../utils/dependencies.js';
import { downloadRoot } from '../utils/brand.js';
import { spawnTool } from '../utils/children.js';
import { PeakReducer, waveformPoints, waveformRate } from '../utils/peaks.js';
import { downloadManager } from './download-manager.js';
import type { Download } from '../models/download.js';

const exec = promisify(execFile);
const outputDir = join(downloadRoot(), 'converted');
// Only self-contained local media containers are accepted as editor inputs.
const inputOptions = [
  '-protocol_whitelist',
  'file,pipe',
  '-format_whitelist',
  'mov,matroska,webm,avi,asf,flv,mpeg,mpegts,mpegvideo,m4v,hevc,h264,ogg,mp3,wav,aiff,flac,aac,ac3,eac3,amr,ape,caf,au,wv,tta,mxf,rm,3g2,3gp',
];
const profiles: Record<string, [video: string | null, audio: string]> = {
  mp4: ['libx264', 'aac'],
  mov: ['libx264', 'aac'],
  mkv: ['libx264', 'aac'],
  webm: ['libvpx-vp9', 'libopus'],
  avi: ['mpeg4', 'libmp3lame'],
  ts: ['libx264', 'aac'],
  mp3: [null, 'libmp3lame'],
  m4a: [null, 'aac'],
  aac: [null, 'aac'],
  wav: [null, 'pcm_s16le'],
  flac: [null, 'flac'],
  ogg: [null, 'libopus'],
  opus: [null, 'libopus'],
  aiff: [null, 'pcm_s16be'],
};
/** What each quality means for the encoders. The export inspector reads it from /convert/formats. */
export const qualities = {
  high: { crf: 18, mpeg4: 2, audioBitrate: '256k' },
  medium: { crf: 23, mpeg4: 4, audioBitrate: '192k' },
  low: { crf: 28, mpeg4: 8, audioBitrate: '96k' },
} as const;
type Format = { id: string; type: 'video' | 'audio'; video: string | null; audio: string };
let catalog: Promise<Format[]> | undefined;
export function availableFormats() {
  catalog ??= (async () => {
    const { stdout } = await exec(await resolveBinary('ffmpeg'), ['-hide_banner', '-encoders'], {
      timeout: 10000,
    });
    const encoders = new Set([...stdout.matchAll(/^ [VA][A-Z.]{5} (\S+)/gm)].map((m) => m[1]));
    return Object.entries(profiles)
      .filter(([, [video, audio]]) => (!video || encoders.has(video)) && encoders.has(audio))
      .map(([id, [video, audio]]): Format => ({ id, type: video ? 'video' : 'audio', video, audio }));
  })().catch(() => {
    catalog = undefined;
    throw new Error('Install FFmpeg with its audio and video encoders to use Media Studio.');
  });
  return catalog;
}
const ratios = ['9:16', '4:5', '1:1', '16:9', '4:3', '3:2', '2:3'] as const;
export const exportSchema = z.object({
  sourceId: z.string().uuid().optional(),
  outputFormat: z.string().refine((k) => Object.hasOwn(profiles, k), 'Unsupported output format'),
  quality: z.enum(['high', 'medium', 'low']).optional(),
  videoCodec: z
    .string()
    .regex(/^[a-zA-Z0-9_]+$/)
    .optional(),
  audioCodec: z
    .string()
    .regex(/^[a-zA-Z0-9_]+$/)
    .optional(),
  resolution: z
    .string()
    .regex(/^(?:-1|-2|[1-9]\d{0,3})[:x](?:-1|-2|[1-9]\d{0,3})$/)
    .optional(),
  start: z.number().finite().min(0).optional(),
  end: z.number().finite().positive().optional(),
  crop: z
    .object({
      ratio: z.enum(ratios),
      zoom: z.number().min(1).max(4),
      x: z.number().min(0).max(1),
      y: z.number().min(0).max(1),
    })
    .optional(),
});
type Options = z.infer<typeof exportSchema>;
type Stream = {
  index: number;
  codec_type: string;
  codec_name: string;
  width: number;
  height: number;
  duration?: string;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  sample_rate?: string;
  channels?: number;
  channel_layout?: string;
  sample_aspect_ratio?: string;
  tags?: { rotate?: string };
  side_data_list?: { rotation?: number }[];
  disposition?: { attached_pic?: number };
};
/** "30000/1001" → 29.97; "0/0" and missing → null. */
function rate(value?: string) {
  const [n, d] = (value || '').split('/').map(Number);
  const r = d ? n / d : n;
  return Number.isFinite(r) && r > 0 ? Math.round(r * 1000) / 1000 : null;
}
const positive = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};
export async function probe(path: string, name: string) {
  const file = await stat(path);
  if (!file.isFile()) throw new Error('Choose a media file.');
  const binary = await resolveBinary('ffprobe');
  let info;
  try {
    const { stdout } = await exec(
      binary,
      ['-v', 'error', ...inputOptions, '-show_streams', '-show_format', '-of', 'json', '-i', path],
      { timeout: 30000, maxBuffer: 4 * 1024 * 1024 },
    );
    info = JSON.parse(stdout) as {
      format: { duration?: string; bit_rate?: string; format_name?: string; format_long_name?: string };
      streams: Stream[];
    };
  } catch (error) {
    throw new Error(
      (error as NodeJS.ErrnoException).code === 'ENOENT'
        ? 'Install FFmpeg with ffprobe to use Media Studio.'
        : 'FFprobe could not read this media file.',
    );
  }
  const video = info.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = info.streams.find((s) => s.codec_type === 'audio');
  const duration = Number(info.format.duration || video?.duration || audio?.duration);
  if ((!video && !audio) || !Number.isFinite(duration) || duration <= 0)
    throw new Error('This file has no timed audio or video stream.');
  const [n, d] = (video?.sample_aspect_ratio || '1:1').split(':').map(Number);
  const rotation = Number(
    video?.side_data_list?.find((s) => s.rotation !== undefined)?.rotation ?? video?.tags?.rotate ?? 0,
  );
  const rotated = Math.abs(Math.round(rotation / 90)) % 2 === 1;
  const w = Math.max(2, 2 * Math.round(((video?.width || 2) * (n && d ? n / d : 1)) / 2));
  const h = Math.max(2, 2 * Math.round((video?.height || 2) / 2));
  return {
    name: basename(name),
    duration,
    width: video ? (rotated ? h : w) : 0,
    height: video ? (rotated ? w : h) : 0,
    video: video?.codec_name || null,
    audio: audio?.codec_name || null,
    videoIndex: video?.index,
    audioIndex: audio?.index,
    // Read straight from ffprobe for the Studio's metadata; null when the file does not say.
    size: file.size,
    container: info.format.format_long_name || info.format.format_name || null,
    bitRate: positive(info.format.bit_rate),
    fps: video ? rate(video.avg_frame_rate) ?? rate(video.r_frame_rate) : null,
    sampleRate: positive(audio?.sample_rate),
    channels: positive(audio?.channels),
    channelLayout: audio?.channel_layout || null,
  };
}
export type MediaInfo = Awaited<ReturnType<typeof probe>>;
export async function frame(path: string, info: MediaInfo, at: number, maxWidth = 960) {
  if (!info.video) throw new Error('This file has no video.');
  const width = Math.max(2, 2 * Math.round(Math.min(info.width, maxWidth) / 2));
  const height = Math.max(2, 2 * Math.round((width * info.height) / info.width / 2));
  const { stdout } = await exec(
    await resolveBinary('ffmpeg'),
    [
      '-nostdin',
      '-v',
      'error',
      '-ss',
      String(at),
      ...inputOptions,
      '-i',
      path,
      '-map',
      '0:' + info.videoIndex,
      '-frames:v',
      '1',
      '-vf',
      'scale=' + width + ':' + height + ',setsar=1',
      '-c:v',
      'mjpeg',
      '-f',
      'image2pipe',
      'pipe:1',
    ],
    { encoding: 'buffer', timeout: 30000, maxBuffer: 12 * 1024 * 1024 },
  );
  if (!stdout.length) throw new Error('No frame at this position.');
  return stdout;
}
/** Decodes the audio track at waveformRate into waveformPoints buckets of peak and rms. */
export async function waveform(path: string, info: MediaInfo, signal?: AbortSignal, timeout = 120_000) {
  const points = waveformPoints;
  if (!info.audio || info.audioIndex === undefined) throw new Error('This source has no audio track.');
  // Every channel is kept (up to eight), so nothing is mixed down or cancelled out.
  const channels = Math.min(8, info.channels || 1);
  const reducer = new PeakReducer(Math.ceil(info.duration * waveformRate), points, channels);
  const child = spawnTool(
    await resolveBinary('ffmpeg'),
    [
      '-nostdin',
      '-v',
      'error',
      ...inputOptions,
      '-i',
      path,
      '-map',
      '0:' + info.audioIndex,
      '-vn',
      '-sn',
      '-dn',
      '-ac',
      String(channels),
      '-ar',
      String(waveformRate),
      '-c:a',
      'pcm_s16le',
      '-f',
      's16le',
      'pipe:1',
    ],
    { signal, timeout },
  );
  let stderr = '';
  child.stdout.on('data', (chunk: Buffer) => reducer.push(chunk));
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + String(chunk)).slice(-800);
  });
  await new Promise<void>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, killed) => {
      if (code === 0) return resolve();
      // Stopped by the time limit rather than by the engine closing.
      if (killed && !signal?.aborted)
        return reject(new Error(`Reading the audio took longer than ${Math.round(timeout / 1000)} s, so there is no waveform.`));
      reject(new Error(stderr.trim() || 'FFmpeg could not decode the audio.'));
    });
  });
  return { points, rate: waveformRate, duration: info.duration, ...reducer.result() };
}
function encodingArgs(info: MediaInfo, o: Options) {
  const [defaultVideo, defaultAudio] = profiles[o.outputFormat];
  if (defaultVideo && !info.video) throw new Error('Choose an audio output for this source.');
  if (!defaultVideo && !info.audio) throw new Error('This source has no audio track.');
  const start = o.start ?? 0,
    end = o.end ?? info.duration;
  if (end <= start || end > info.duration + 0.001)
    throw new Error('The end must follow the start and fit within the source.');
  const args = [];
  const quality = qualities[o.quality ?? 'medium'];
  if (defaultVideo) {
    const codec = o.videoCodec || defaultVideo;
    const filters = ['scale=' + info.width + ':' + info.height, 'setsar=1'];
    if (o.crop) {
      const { ratio, x, y, zoom } = o.crop;
      const [p, q] = ratio.split(':').map(Number);
      const unit = 2 * Math.floor(Math.min(info.width / p, info.height / q) / zoom / 2);
      if (!unit) throw new Error('This source is too small for this crop.');
      const w = unit * p,
        h = unit * q;
      filters.push(
        'crop=' +
          [
            w,
            h,
            2 * Math.round(((info.width - w) * x) / 2),
            2 * Math.round(((info.height - h) * y) / 2),
          ].join(':'),
      );
    }
    if (o.resolution) filters.push('scale=' + o.resolution.replace('x', ':'));
    args.push('-map', '0:' + info.videoIndex, '-c:v', codec);
    if (codec !== 'copy') args.push('-vf', filters.join(','), '-pix_fmt', 'yuv420p');
    else if (o.crop || o.resolution) throw new Error('Choose an encoder to resize video.');
    const crf = String(quality.crf);
    if (codec === 'mpeg4') args.push('-q:v', String(quality.mpeg4));
    if (codec === 'libx264') args.push('-crf', crf, '-preset', 'fast');
    if (codec === 'libvpx-vp9') args.push('-crf', crf, '-b:v', '0', '-row-mt', '1', '-cpu-used', '4');
  } else if (o.crop) throw new Error('Choose a video format to export a crop.');
  if (info.audio) {
    const codec = o.audioCodec || defaultAudio;
    args.push('-map', '0:' + info.audioIndex, '-c:a', codec);
    if (['libmp3lame', 'aac', 'libopus'].includes(codec))
      args.push('-b:a', quality.audioBitrate);
  }
  if (['mp4', 'mov', 'm4a'].includes(o.outputFormat)) args.push('-movflags', '+faststart');
  return { args, start, duration: end - start };
}

const pending = new Map<AbortController, Promise<void>>();
export async function stopExports() {
  for (const controller of pending.keys()) controller.abort();
  await Promise.allSettled(pending.values());
}
async function publish(temp: string, stem: string, format: string) {
  for (let i = 0; ; i++) {
    const name = stem + (i ? ' (' + i + ')' : '') + '.' + format;
    const path = join(outputDir, name);
    try {
      try {
        await link(temp, path);
      } catch (err) {
        if (
          !['ENOTSUP', 'EPERM', 'EOPNOTSUPP', 'EXDEV'].includes(
            (err as NodeJS.ErrnoException).code || '',
          )
        )
          throw err;
        await copyFile(temp, path, constants.COPYFILE_EXCL);
      }
      return { name, path };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
}
export async function startExport(
  path: string,
  info: MediaInfo,
  options: Options,
  released: () => void,
  wait = false,
) {
  const { args, start, duration } = encodingArgs(info, options);
  const bin = await resolveBinary('ffmpeg');
  await mkdir(outputDir, { recursive: true });
  const work = await mkdtemp(join(outputDir, '.flux-export-'));
  const stem =
    basename(info.name, extname(info.name)) +
    (options.crop
      ? ' - ' + options.crop.ratio.replace(':', 'x')
      : options.start !== undefined || options.end !== undefined
        ? ' - clip'
        : '');
  const name = stem + '.' + options.outputFormat,
    temp = join(work, 'output.' + options.outputFormat);
  const job: Download = {
    id: randomUUID(),
    filename: name,
    url: info.name,
    type: 'convert',
    status: 'converting',
    progress: 0,
    size: 0,
    downloaded: 0,
    speed: 0,
    speedHistory: [],
    connections: 0,
    eta: 'Encoding',
    createdAt: new Date().toISOString(),
    priority: 'normal',
    category: 'Conversion',
    format: options.outputFormat,
  };
  const controller = new AbortController();
  downloadManager.injectDownload(
    job,
    'Encoding ' + info.name + ' to ' + options.outputFormat.toUpperCase() + '.',
  );
  // Cancel (the app's Stop, `flx cancel`) ends FFmpeg; nothing is published.
  downloadManager.onCancel(job.id, () => controller.abort('cancelled'));
  const done = (async () => {
    try {
      await new Promise<void>((resolve, reject) => {
        const child = spawnTool(
          bin,
          [
            '-nostdin',
            '-hide_banner',
            '-v',
            'error',
            '-n',
            '-ss',
            String(start),
            ...inputOptions,
            '-i',
            path,
            '-t',
            String(duration),
            ...args,
            '-progress',
            'pipe:1',
            '-nostats',
            temp,
          ],
          { signal: controller.signal },
        );
        let stderr = '',
          failure: Error | undefined;
        child.on('error', (err) => {
          failure = err;
        });
        child.stderr.on('data', (chunk) => {
          stderr = (stderr + String(chunk)).slice(-1600);
        });
        createInterface({ input: child.stdout }).on('line', (line) => {
          if (line.startsWith('out_time_us='))
            job.progress = Math.max(
              0,
              Math.min(99, ((Number(line.slice(12)) || 0) / 1e6 / duration) * 100),
            );
          if (line.startsWith('total_size=')) job.downloaded = Number(line.slice(11)) || 0;
          if (line.startsWith('progress=')) downloadManager.injectProgress(job);
        });
        child.once('close', (code) =>
          code === 0 && !failure
            ? resolve()
            : reject(failure || new Error(stderr.trim() || 'FFmpeg exited with code ' + code)),
        );
      });
      const bytes = (await stat(temp)).size;
      if (!bytes) throw new Error('The encoder produced an empty file.');
      const saved = await publish(temp, stem, options.outputFormat);
      Object.assign(job, {
        filename: saved.name,
        outputPath: saved.path,
        size: bytes,
        downloaded: bytes,
        progress: 100,
        status: 'completed',
        eta: 'Done',
        completedAt: new Date().toISOString(),
      });
    } catch (err) {
      const cancelled = controller.signal.reason === 'cancelled';
      Object.assign(job, {
        status: 'error',
        eta: cancelled ? '—' : 'Failed',
        error: cancelled
          ? 'Cancelled by user'
          : controller.signal.aborted
            ? 'Export interrupted. Open the source in Media Studio to export again.'
            : (err as Error).message,
      });
    } finally {
      downloadManager.onCancel(job.id, undefined);
      downloadManager.injectDownload(job, job.error || 'Saved ' + job.filename + '.');
      try {
        await rm(work, { recursive: true, force: true });
      } finally {
        released();
        pending.delete(controller);
      }
    }
  })();
  pending.set(controller, done);
  if (wait) await done;
  return job;
}

import { createInterface } from 'node:readline';
import { basename, dirname, extname, join } from 'node:path';
import { createWriteStream } from 'node:fs';
import { mkdtemp, open, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { findSystemBinary, resolveBinary, updateExtractor } from '../utils/dependencies.js';
import { extractorContext, responseFilename, safeName } from './source-info.js';
import type { Download } from '../models/download.js';
import { env, partialPrefix } from '../utils/brand.js';
import { spawnTool, stopTool } from '../utils/children.js';
import type { GateLease } from './bandwidth.js';

// Markers the engine asks yt-dlp and curl to print, so their output can be told apart from tool logs.
const mark = {
  progress: 'FLUX ',
  title: 'FLUX_TITLE ',
  format: 'FLUX_FORMAT ',
  process: 'FLUX_PROCESS',
  file: 'FLUX_FILE ',
  url: 'FLUX_URL ',
  name: 'FLUX_NAME ',
};
const after = (line: string, marker: string) => line.slice(marker.length);

export function inferType(url: URL): Download['type'] {
  if (url.protocol === 'magnet:') return 'magnet';
  if (/\.torrent$/i.test(url.pathname)) return 'torrent';
  if (/\.(m3u8|mpd)$/i.test(url.pathname)) return 'youtube';
  if (
    /\.(mp4|webm|mov|mkv|avi|mp3|aac|m4a|wav|ogg|flac|zip|pdf|bin|dmg|iso|7z|exe|gz|jpg|png)$/i.test(
      url.pathname,
    )
  )
    return 'http';
  const videoHost =
    /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|pornhub\.com|eporner\.com|spankbang\.com|xvideos\.com|xhamster\.com|redtube\.com|xnxx\.com|dailymotion\.com|bilibili\.com|twitch\.tv|tiktok\.com|instagram\.com)$/i;
  if (
    videoHost.test(url.hostname) ||
    (/^(www\.)?(reddit|x|twitter)\.com$/i.test(url.hostname) &&
      /\/(comments|status)\//.test(url.pathname))
  )
    return 'youtube';
  return 'http';
}

interface Transfer {
  job: Download;
  path: string;
  torrentPath?: string;
  signal: AbortSignal;
  limit: number;
  /** Set when the transfer shares the total limit: route its web traffic through the gate. */
  gate?: GateLease;
  /** Owner-only option files that hand the gate's login to each tool (made by transfer()). */
  gateFiles?: { aria2: string; curl: string; ytdlp: string };
  uploadLimit?: string;
  highThroughput: boolean;
  cookieFile?: string;
  ipv4: boolean;
  log: (line: string) => void;
  update: () => void;
  /** A torrent finished and began seeding: its files are complete on disk. */
  onSeeding?: () => void;
}

class ToolError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
  ) {
    super(message);
  }
}

// aria2 lets these variables override its configuration file, so a gated aria2 started from a
// shell that sets a proxy would go to that proxy (with the gate's login) or straight out.
const PROXY_VARIABLES = /^(all|http|https|ftp|no)_proxy$/i;
const withoutProxyVariables = (env: NodeJS.ProcessEnv) =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !PROXY_VARIABLES.test(name)));

async function run(t: Transfer, bin: string, args: string[], onLine?: (line: string) => void, env?: NodeJS.ProcessEnv) {
  t.signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const child = spawnTool(bin, args, env ? { env } : {});
    const stop = () => stopTool(child);
    t.signal.addEventListener('abort', stop, { once: true });
    let lastError = '';
    let diagnostic = '';
    let spawnError: Error | undefined;
    for (const stream of [child.stdout, child.stderr]) {
      const lines = createInterface({ input: stream, crlfDelay: Infinity });
      lines.on('line', (line) => {
        if (!line || t.signal.aborted) return;
        if (!line.startsWith('FLUX')) t.log(line);
        if (/^(?:ERROR:|curl: \(\d+\))|errorCode=/.test(line)) diagnostic = line;
        if (/error|exception|failed|timed? ?out|certificate|curl:|status=\d{3}/i.test(line))
          lastError = line;
        onLine?.(line);
      });
    }
    child.on('error', (err) => {
      spawnError = err;
    });
    child.on('close', (code) => {
      t.signal.removeEventListener('abort', stop);
      if (t.signal.aborted) reject(t.signal.reason);
      else if (spawnError) reject(spawnError);
      else if (code !== 0)
        reject(
          new ToolError(diagnostic || lastError || basename(bin) + ' exited with code ' + code, code),
        );
      else resolve();
    });
  });
}

/** Minutes a torrent may receive nothing before it stops and frees its slot; 0 means never. */
export function torrentTimeout() {
  const text = env('TORRENT_TIMEOUT');
  const minutes = text ? Number(text) : 10;
  return Number.isFinite(minutes) && minutes >= 0 ? minutes : 10;
}

function duration(seconds: number) {
  if (seconds < 60) return seconds + (seconds === 1 ? ' second' : ' seconds');
  const minutes = Math.round(seconds / 60);
  return minutes + (minutes === 1 ? ' minute' : ' minutes');
}

// yt-dlp fetches these itself through a proxy, or hands them to FFmpeg, which reaches a proxy too
// (directly when it is http://, otherwise through the engine's gate). RTMP, RTSP, MMS and the rest
// go to tools that take no proxy at all, so with a route they are left out, an unknown kind too.
const routedProtocols = "[protocol~='^(https?|m3u8(_native)?|http_dash_segments(_generator)?|f4m|ism|mhtml)$']";

/** A format selector that picks only streams a proxy or Tor route can carry. */
export function routedSelector(selector: string) {
  return selector
    .split('/')
    .map((choice) => choice.split('+').map((part) => part + routedProtocols).join('+'))
    .join('/');
}

function videoOptions(quality = 'best', format?: string, sourceFormat?: string, routed = false) {
  const pick = (selector: string) => (routed ? routedSelector(selector) : selector);
  const height = /^(\d{2,4})p?$/.exec(quality)?.[1];
  const audio =
    quality === 'audio' ||
    (format && ['mp3', 'm4a', 'flac', 'wav', 'opus', 'aac', 'ogg'].includes(format));
  if (audio)
    return [
      '-f',
      pick('ba/b'),
      '-x',
      '--audio-format',
      format === 'ogg' ? 'vorbis' : format && !['mp4', 'mkv', 'webm'].includes(format) ? format : 'mp3',
    ];
  const selector = height
    ? 'bv*[height<=' + height + ']+ba/b[height<=' + height + ']/b[height<=?' + height + ']'
    : 'bv*+ba/b';
  const args = ['-f', pick(sourceFormat || selector)];
  if (format) args.push('--recode-video', format);
  return args;
}

async function video(t: Transfer) {
  const { job } = t;
  const args = [
    // Through the gate, the transfer's own proxy is reached by the gate, not by yt-dlp.
    ...extractorContext(t.gateFiles ? { ...job, proxy: undefined } : job, t.cookieFile),
    ...(t.gateFiles ? ['--config-locations', t.gateFiles.ytdlp] : []),
    '--no-simulate',
    '--newline',
    '--progress',
    '--progress-delta',
    '0.4',
    '--progress-template',
    'download:' + mark.progress + '%(info.format_id)s %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(progress.speed)s %(progress.eta)s',
    '--print',
    'before_dl:' + mark.title + '%(title)j',
    '--print',
    'before_dl:' + mark.format + '%(format_id)s',
    '--print',
    'post_process:' + mark.process,
    '--print',
    'after_move:' + mark.file + '%(filepath)j',
    '--continue',
    '--no-overwrites',
    '--socket-timeout',
    '15',
    '--retries',
    '2',
    '--fragment-retries',
    '3',
    '--abort-on-unavailable-fragments',
    '--concurrent-fragments',
    t.highThroughput && !t.limit && !job.proxy && !job.retries ? '8' : '1',
    '-o',
    join(
      dirname(t.path),
      job.mediaTemplate === 3 ? partialPrefix + job.id + '.%(ext)s' : job.mediaTemplate ? '%(title).140B [' + job.id.slice(0, 8) + '].%(ext)s' : '%(title)s.%(ext)s',
    ),
    ...videoOptions(job.quality, job.format, job.sourceFormat, hasRoute(job)),
  ];
  if (t.ipv4) args.push('--force-ipv4');
  if (t.limit) args.push('--limit-rate', String(t.limit));
  const ffmpeg = findSystemBinary('ffmpeg');
  if (ffmpeg) args.push('--ffmpeg-location', ffmpeg);
  const youtube = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i.test(new URL(job.url).hostname);
  let finalPath: string | undefined;
  const tracks = new Map<string, {received:number; total:number}>();
  const consume = (line: string) => {
    if (line.startsWith(mark.title)) {
      try {
        job.mediaTitle = safeName(JSON.parse(after(line, mark.title)));
        job.filename = job.mediaTitle;
        t.log('Downloading ' + job.mediaTitle);
        t.update();
      } catch { /* No title supplied */ }
    }
    if (line.startsWith(mark.format)) t.log('Selected stream: ' + after(line, mark.format));
    if (line === mark.process) t.log('Finishing the media file.');
    if (line.startsWith(mark.file)) {
      try {
        finalPath = JSON.parse(after(line, mark.file));
      } catch {
        /* Incomplete tool output */
      }
    }
    if (!line.startsWith(mark.progress)) return;
    const [id,...fields] = after(line, mark.progress).split(/\s+/);
    const [received, total, estimate, speed, eta] = fields.map(Number);
    tracks.set(id,{received:received || 0,total:total || estimate || 0});
    job.size = 0;
    job.downloaded = 0;
    for (const track of tracks.values()) {
      job.size += track.total;
      job.downloaded += track.received;
    }
    job.progress = job.size ? Math.min(99.9, (job.downloaded / job.size) * 100) : 0;
    job.speed = (speed || 0) / 1048576;
    job.eta = Number.isFinite(eta) ? Math.ceil(eta) + 's' : '—';
    t.update();
  };
  const binary = await resolveBinary('yt-dlp');
  const command = [...args, '--', job.url];
  try {
    await run(t, binary, command, consume);
  } catch (err) {
    t.signal.throwIfAborted();
    if (hasRoute(job) && err instanceof Error && /requested format is not available/i.test(err.message))
      throw new Error(
        'yt-dlp found no matching stream that can go through this transfer\'s ' + (job.useTor ? 'Tor route' : 'proxy') +
          '. Streams such as RTMP cannot use a proxy, so FLUX leaves them out when a transfer has a route. ' + err.message,
      );
    if (!youtube || !(err instanceof Error) ||
        !/page needs to be reloaded|signature|challenge|unable to extract|requested format|no video formats|no such option/i.test(err.message))
      throw err;
    // The update comes from GitHub over a direct connection, which would not use the route.
    if (hasRoute(job)) {
      t.log('FLUX did not update yt-dlp for this transfer: the update would not go through its ' + (job.useTor ? 'Tor route' : 'proxy') + '. Check for updates in Settings › Transfers updates it over a direct connection.');
      throw err;
    }
    t.log('Checking for a YouTube extractor update.');
    const next = await updateExtractor(binary).catch((updateError: Error) => {
      t.log('Extractor update unavailable: ' + updateError.message);
      return undefined;
    });
    t.signal.throwIfAborted();
    if (!next || (!next.installed && next.path === binary)) throw err;
    t.log('Retrying with the updated extractor.');
    await run(t, next.path, command, consume);
  }
  if (!finalPath || dirname(finalPath) !== dirname(t.path))
    throw new Error('The video extractor did not report a saved file.');
  return finalPath;
}

function readAriaProgress(t: Transfer, line: string) {
  const m = line.match(/\[#\w+\s+(?:(\d+)B?\/(\d+)B?(?:\((\d+)%\))?|(SEED)\b)/);
  if (!m) return;
  const job = t.job;
  if (m[4]) {
    if (job.status !== 'seeding') t.onSeeding?.();
    job.status = 'seeding';
    job.progress = 100;
  } else {
    job.downloaded = Number(m[1]);
    job.size = Number(m[2]);
    job.progress = Number(m[3]) || 0;
  }
  job.connections = Number(line.match(/CN:(\d+)/)?.[1]) || 0;
  job.speed = (Number(line.match(/DL:(\d+)/)?.[1]) || 0) / 1048576;
  job.eta = line.match(/ETA:([^\s\]]+)/)?.[1] || '—';
  if (job.type === 'torrent' || job.type === 'magnet') {
    const seeds = line.match(/SD:(\d+)/);
    const connections = line.match(/CN:(\d+)/);
    job.peers = connections ? Number(connections[1]) : undefined;
    job.seeds = seeds ? Number(seeds[1]) : undefined;
    job.leechers = job.peers !== undefined && job.seeds !== undefined && job.peers >= job.seeds
      ? job.peers - job.seeds : undefined;
    const upload = line.match(/UL:(\d+)/);
    job.uploadSpeed = upload ? Number(upload[1]) / 1048576 : undefined;
  }
  t.update();
}

async function aria(t: Transfer, torrent: boolean) {
  const { job } = t;
  const stall = torrent ? Math.round(torrentTimeout() * 60) : 0;
  const gated = !!t.gateFiles && !torrent;
  const args = [
    // Ignore a personal ~/.aria2/aria2.conf (an explicit conf-path replaces it too), and exit if the
    // engine dies so no orphan keeps transferring.
    gated ? '--conf-path=' + t.gateFiles!.aria2 : '--no-conf=true',
    '--stop-with-process=' + process.pid,
    '--continue=true',
    '--auto-file-renaming=false',
    '--file-allocation=none',
    '--show-console-readout=true',
    '--human-readable=false',
    '--summary-interval=1',
    '--connect-timeout=12',
    '--timeout=25',
    '--max-tries=2',
    '--retry-wait=2',
    '-d',
    dirname(t.path),
  ];
  if (torrent) {
    args.push(
      '--seed-time=' + (job.seedTime ?? (Number(env('SEED_TIME')) || 0)),
      '--max-upload-limit=' + (t.uploadLimit ?? env('MAX_UPLOAD') ?? '1K'),
      '--follow-torrent=mem',
      '--check-integrity=true',
    );
    // Seeding is not affected: aria2 applies this only while pieces are missing.
    if (stall) args.push('--bt-stop-timeout=' + stall);
    if (job.type === 'magnet') args.push('--bt-save-metadata=true', '--bt-load-saved-metadata=true');
  } else {
    const fast = t.highThroughput && !job.proxy && !job.retries;
    const connections = fast ? '16' : '4';
    args.push('-x', connections, '-s', connections, '--min-split-size=' + (fast ? '1M' : '20M'), '-o', basename(t.path));
    // A web download with a route (its own proxy, or Tor) stays one download: a torrent or Metalink
    // file it fetches is saved, not followed. BitTorrent peers and other mirrors would not use the
    // route, and nothing would tell the person. The engine says so when the file arrives.
    if (hasRoute(job)) args.push('--follow-torrent=false', '--follow-metalink=false');
    t.log('Requesting up to ' + connections + ' file connections.');
  }
  if (t.ipv4 && !torrent) args.push('--disable-ipv6=true');
  if (t.limit) args.push('--max-download-limit=' + t.limit);
  if (job.proxy && !gated) args.push('--all-proxy=' + job.proxy);
  if (t.cookieFile) args.push('--load-cookies=' + t.cookieFile);
  if (job.referer) args.push('--referer=' + job.referer);
  if (job.userAgent) args.push('--user-agent=' + job.userAgent);
  let result = t.path;
  const source = t.torrentPath ? ['--torrent-file=' + t.torrentPath] : ['--', job.url];
  try {
    await run(
      t,
      await resolveBinary('aria2c'),
      [...args, ...source],
      (line) => {
        readAriaProgress(t, line);
        const saved = line.match(/Download complete:\s*(.+)$/);
        if (torrent && saved) result = saved[1].trim();
      },
      gated ? withoutProxyVariables(process.env) : undefined,
    );
  } catch (err) {
    // aria2 ends with 7 (unfinished downloads) when the stop timeout passes.
    if (stall && err instanceof ToolError && err.code === 7 && !t.signal.aborted)
      throw new Error('No peers sent data for ' + duration(stall) + '. Retry when the torrent has peers.');
    throw err;
  }
  return result;
}

async function nativeFile(t: Transfer, partial: string) {
  if (t.job.proxy || t.cookieFile || t.limit || t.gate)
    throw new Error(
      'Install curl or aria2 to use a proxy, browser session or speed limit for file downloads.',
    );
  const res = await fetch(t.job.url, {
    signal: t.signal,
    headers: { ...(t.job.referer ? { Referer: t.job.referer } : {}), ...(t.job.userAgent ? { 'User-Agent': t.job.userAgent } : {}) },
  });
  if (!res.ok || !res.body) throw new Error('HTTP ' + res.status + ' ' + res.statusText);
  if (t.job.discoverFilename) t.job.filename = responseFilename(res.url, res.headers.get('content-disposition') || '');
  t.job.size = Number(res.headers.get('content-length')) || 0;
  t.job.downloaded = 0;
  await pipeline(
    Readable.fromWeb(res.body as any),
    new Transform({
      transform(chunk, _, cb) {
        t.job.downloaded += chunk.length;
        cb(null, chunk);
      },
    }),
    createWriteStream(partial),
    { signal: t.signal },
  );
}

async function singleConnection(t: Transfer) {
  const partial = t.path + '.part';
  // aria2 may write segments out of order. Only resume curl's own contiguous partial.
  const args = [
    '-q', // must come first: ignore a personal ~/.curlrc
    '--location',
    '--fail',
    '--silent',
    '--show-error',
    '--proto',
    '=http,https',
    '--proto-redir',
    '=http,https',
    '--connect-timeout',
    '12',
    '--speed-time',
    '30',
    '--speed-limit',
    '1',
    '--output',
    partial,
  ];
  if (t.ipv4) args.push('--ipv4');
  if (t.gateFiles) args.push('--config', t.gateFiles.curl);
  else if (t.job.proxy) args.push('--noproxy', '', '--proxy', t.job.proxy);
  if (t.limit) args.push('--limit-rate', String(t.limit));
  if (t.cookieFile) args.push('--cookie', t.cookieFile);
  if (t.job.referer) args.push('--referer', t.job.referer);
  if (t.job.userAgent) args.push('--user-agent', t.job.userAgent);
  let finalUrl = t.job.url;
  let disposition = '';
  if (t.job.discoverFilename) args.push('--write-out', mark.url + '%{url_effective}\n' + mark.name + '%header{content-disposition}\n');
  const readName = (line: string) => {
    if (line.startsWith(mark.url)) finalUrl = after(line, mark.url);
    if (line.startsWith(mark.name)) {
      disposition = after(line, mark.name);
      t.job.filename = responseFilename(finalUrl, disposition);
    }
  };
  t.job.connections = 1;
  let previous = (await stat(partial).catch(() => null))?.size || 0;
  let sampleTime = Date.now();
  const timer = setInterval(async () => {
    const size = (await stat(partial).catch(() => null))?.size;
    if (size === undefined || t.signal.aborted) return;
    const now = Date.now();
    t.job.speed = (Math.max(0, size - previous) * 1000) / Math.max(1, now - sampleTime) / 1048576;
    previous = size;
    sampleTime = now;
    t.job.downloaded = size;
    t.job.progress = t.job.size ? Math.min(99.9, (size / t.job.size) * 100) : 0;
    t.update();
  }, 1000);
  try {
    await run(t, 'curl', [...args, '--continue-at', '-', '--', t.job.url], readName);
  } catch (err: any) {
    t.signal.throwIfAborted();
    if (err instanceof ToolError && (err.code === 33 || (err.code === 22 && /\b416\b/.test(err.message)))) await run(t, 'curl', [...args, '--', t.job.url], readName);
    else if (err.code === 'ENOENT') await nativeFile(t, partial);
    else throw err;
  } finally {
    clearInterval(timer);
  }
  t.signal.throwIfAborted();
  await rename(partial, t.path);
  await unlink(t.path + '.aria2').catch(() => {});
  return t.path;
}

/**
 * Writes the gate's address and login for each tool into a private folder. Passwords stay off the
 * command line, where any account could read them with `ps`. The folder goes when the call ends.
 */
async function writeGateFiles(gate: GateLease) {
  const dir = await mkdtemp(join(tmpdir(), 'flux-gate-')); // 0700
  const files = { aria2: join(dir, 'aria2.conf'), curl: join(dir, 'curl.conf'), ytdlp: join(dir, 'yt-dlp.conf') };
  try {
    await writeFile(
      files.aria2,
      [
        // all-proxy covers ftp:// too, where a source can redirect a transfer.
        'all-proxy=' + gate.proxy,
        'all-proxy-user=' + gate.user,
        'all-proxy-passwd=' + gate.pass,
        // CONNECT for plain HTTP too, unless the transfer's own proxy is an HTTP proxy: those often
        // allow CONNECT only to port 443, so plain HTTP goes to it as a proxy request, as before.
        'proxy-method=' + (gate.tunnel ? 'tunnel' : 'get'),
        // A web download stays one download: a torrent or Metalink file it fetches is saved, not
        // followed into transfers (BitTorrent peers, other mirrors) that would not share the total.
        'follow-torrent=false',
        'follow-metalink=false',
        '',
      ].join('\n'),
      { mode: 0o600 },
    );
    await writeFile(
      files.curl,
      [
        'proxy = "' + gate.proxy + '"',
        'proxy-user = "' + gate.user + ':' + gate.pass + '"',
        ...(gate.tunnel ? ['proxytunnel'] : []),
        'noproxy = ""',
        '',
      ].join('\n'),
      { mode: 0o600 },
    );
    // The login is hexadecimal, so the URL needs no quoting.
    await writeFile(files.ytdlp, '--proxy ' + gate.url + '\n', { mode: 0o600 });
    return { dir, files };
  } catch (err) {
    await rm(dir, { recursive: true, force: true });
    throw err;
  }
}

export async function transfer(t: Transfer) {
  if (!t.gate) return runTransfer(t);
  const { dir, files } = await writeGateFiles(t.gate);
  try {
    return await runTransfer({ ...t, gateFiles: files });
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function runTransfer(t: Transfer) {
  if (t.job.type === 'youtube') return video(t);
  if (t.job.type === 'magnet' || t.job.type === 'torrent') return aria(t, true);
  if (!t.job.discoverFilename && !t.job.proxy?.startsWith('socks') && !(await stat(t.path + '.part').catch(() => null))) {
    try {
      return await aria(t, false);
    } catch (err: any) {
      t.signal.throwIfAborted();
      t.log('Segmented transfer failed. Trying a single connection. ' + err.message);
    }
  }
  return singleConnection(t);
}

/** The transfer goes through a route a torrent must not bypass: its own proxy, or Tor (the default included). */
export const hasRoute = (job: Pick<Download, 'proxy' | 'useTor'>) => !!job.proxy || !!job.useTor;

/**
 * Whether a saved web download is a torrent or a Metalink file, which aria2 would otherwise have
 * followed. Reads only the start of the file: a bencoded dictionary with an info key, or a
 * Metalink document.
 */
export async function fetchedTorrent(path: string): Promise<'torrent' | 'metalink' | undefined> {
  const file = await open(path, 'r').catch(() => undefined);
  if (!file) return undefined;
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(65536), 0, 65536, 0);
    const head = buffer.toString('latin1', 0, bytesRead);
    if (/^d\d+:/.test(head) && head.includes('4:info')) return 'torrent';
    if (/^(?:\xEF\xBB\xBF)?\s*(?:<\?xml[^>]*>\s*)?<metalink[\s>]/i.test(head.slice(0, 4096))) return 'metalink';
    return undefined;
  } catch {
    return undefined; // A folder, or a file that went away: not a torrent to report.
  } finally {
    await file.close();
  }
}

// Some download endpoints have no extension. Inspect the first block of the
// response we already received so signed links do not need a second probe.
export async function isMediaPage(path: string) {
  const file = await open(path, 'r');
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(2048), 0, 2048, 0);
    return /^(?:<!doctype html|<html\b|#EXTM3U|(?:<\?xml[^>]*>\s*)?<MPD\b)/i.test(
      buffer.toString('utf8', 0, bytesRead).trimStart(),
    );
  } finally {
    await file.close();
  }
}

export function availableName(filename: string, existing: Set<string>) {
  const ext = extname(filename);
  let result = filename;
  for (let i = 2; existing.has(result.toLowerCase()); i++) {
    result = basename(filename, ext) + ' (' + i + ')' + ext;
  }
  return result;
}

export async function directoryNames(dir: string) {
  return new Set((await readdir(dir)).map((name) => name.toLowerCase()));
}

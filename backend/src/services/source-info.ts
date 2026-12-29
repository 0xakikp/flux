import { rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { BrowserCookie, DownloadCreateInput } from '../models/download.js';
import { findSystemBinary, resolveBinary } from '../utils/dependencies.js';
import { toolRoute } from './routed-fetch.js';
import { spawnTool, stopTool } from '../utils/children.js';
import { privateTemp } from '../utils/private-temp.js';
import { redactText } from '../utils/redact.js';
import { credentialStore } from './credentials.js';
import { curlProxyOptions, curlQuote, shellQuote, ytdlpLoginOptions, ytdlpProxyOptions, type ToolProxy } from './tool-options.js';

// The job's own `proxy` field is only its address; the route a tool uses, login included, is
// passed separately as a ToolProxy and goes to the tool on standard input.
type Context = Pick<DownloadCreateInput, 'filename' | 'url' | 'referer' | 'userAgent' | 'cookiesFromBrowser'>;

/** A short lookup (curl -I, yt-dlp -J): output collected, options on standard input, a time limit. */
export function lookup(
  bin: string,
  args: string[],
  o: { input?: string; timeout: number; maxBuffer: number; signal?: AbortSignal },
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawnTool(bin, args, { input: o.input });
    let stdout = '';
    let stderr = '';
    let failure: Error | undefined;
    const stop = (err: Error) => {
      failure ??= err;
      stopTool(child, 'SIGKILL');
    };
    const timer = setTimeout(() => stop(new Error('Command failed: timed out')), o.timeout);
    const onAbort = () => stop(new Error('Cancelled'));
    o.signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > o.maxBuffer) stop(new Error('Command failed: too much output'));
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 65536) stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => (failure ??= err));
    child.on('close', (code) => {
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', onAbort);
      if (failure) return reject(failure);
      if (code !== 0) return reject(Object.assign(new Error('Command failed: ' + basename(bin) + ' exited with code ' + code), { stderr: redactText(stderr) }));
      resolve(stdout);
    });
  });
}
export const browserName = /^(chrome|chromium|brave|firefox|edge|opera|safari|vivaldi)(?::[^\r\n=]+)?$/i;

// Invisible format characters (Unicode Cf): bidi controls such as U+202E, which would show
// "invoice<U+202E>fdp.exe" as "invoiceexe.pdf", the bidi marks U+200E, U+200F and U+061C, zero-width
// spaces, U+FEFF, soft hyphens and tag characters. None of them belongs in a file name.
// Zero-width joiners (U+200C, U+200D) are kept between two non-ASCII characters, where Persian,
// Indic scripts and emoji need them; anywhere else they go too.
const FORMAT = /(?![\u200c\u200d])\p{Cf}/gu;
const LONE_JOINER = /(?<![^\x00-\x7f])[\u200c\u200d]|[\u200c\u200d](?![^\x00-\x7f])/gu;

export function safeName(raw: string) {
  const clean = raw
    .normalize('NFC')
    .replace(FORMAT, '')
    .replace(LONE_JOINER, '')
    .replace(/[\p{Cc}\u2028\u2029<>:"/\\|?*]/gu, '_')
    .replace(/^[. ]+|[. ]+$/g, '');
  let name = '';
  for (const char of clean) {
    if (Buffer.byteLength(name + char) > 190) break;
    name += char;
  }
  return name || 'download';
}

export async function sessionJar(url: string, cookies: BrowserCookie[] | undefined) {
  if (!cookies?.length) return;
  const host = new URL(url).hostname;
  const lines = cookies
    .filter((c) => !/[\t\n\r]/.test(c.name + c.value + c.path))
    .map((c) =>
      [host, 'FALSE', c.path || '/', c.secure ? 'TRUE' : 'FALSE', '0', c.name, c.value].join('\t'),
    );
  // In this engine's private temporary folder, which the next engine removes if this one is killed.
  const dir = await privateTemp('session-');
  const file = join(dir, 'cookies.txt');
  try {
    await writeFile(file, ['# Netscape HTTP Cookie File', ...lines, ''].join('\n'), { mode: 0o600 });
    return file;
  } catch (err) {
    await rm(dir, { recursive: true, force: true });
    throw err;
  }
}

/**
 * yt-dlp's options for a source: its arguments, and the text for its standard input. The source
 * address (which can carry a login, a passkey or a signed token), the proxy (login included), the
 * referrer and any stored site login go on standard input (`--config-locations -`), never on the
 * command line, where any account on the Mac can read them with `ps`, and never in a file. The
 * arguments then hold options only; callers must not add the address to them.
 */
export function extractorContext(
  job: Context,
  jar?: string,
  proxy?: ToolProxy,
  target: string = job.url,
): { args: string[]; input: string; secret: boolean } {
  const args = ['--ignore-config', '--no-playlist'];
  // Whether yt-dlp gets a browser session or a site login, which it would hand on to FFmpeg.
  let secret = false;
  const config: string[] = [];
  if (proxy) config.push(...ytdlpProxyOptions(proxy));
  if (/[\x00-\x1f\x7f]/.test(target + (job.referer ?? '') + (job.userAgent ?? '')))
    throw new Error('The link contains control characters the video extractor cannot read.');
  if (job.referer) config.push('--referer ' + shellQuote(job.referer));
  if (job.userAgent) args.push('--user-agent', job.userAgent);
  if (jar) args.push('--cookies', jar);
  else if (job.cookiesFromBrowser && browserName.test(job.cookiesFromBrowser))
    args.push('--cookies-from-browser', job.cookiesFromBrowser);
  if (args.includes('--cookies') || args.includes('--cookies-from-browser')) secret = true;
  const credentials = credentialStore.getForUrl(job.url);
  if (credentials) {
    config.push(...ytdlpLoginOptions(credentials.username, credentials.password));
    secret = true;
  }
  // A config file's arguments that are not options are addresses, as on a command line. "--"
  // cannot mark the address here: yt-dlp would read the command line's own options after it as
  // addresses. So nothing that starts with "-" goes in (every address FLUX passes starts with a
  // scheme or "ytsearch").
  if (target.startsWith('-')) throw new Error('The link is not an address the video extractor can read.');
  config.push(shellQuote(target));
  // --ignore-config still reads the locations given here; "-" is standard input.
  args.push('--config-locations', '-');
  if (/^https?:/i.test(job.url) && /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i.test(new URL(job.url).hostname)) {
    const deno = findSystemBinary('deno');
    const node = deno ? null : findSystemBinary('node');
    if (deno || node) args.push('--js-runtimes', deno ? 'deno:' + deno : 'node:' + node);
  }
  return { args, input: config.join('\n') + '\n', secret };
}

function fromPath(url: string) {
  let name = basename(new URL(url).pathname);
  try {
    name = decodeURIComponent(name);
  } catch {
    /* literal percent */
  }
  return safeName(name || new URL(url).hostname);
}

export function responseFilename(url: string, disposition: string, suggested?: string) {
  let name = /filename\*\s*=\s*UTF-8'[^']*'([^;\r\n]+)/i.exec(disposition)?.[1]?.trim();
  try {
    if (name) name = decodeURIComponent(name);
  } catch {
    name = undefined;
  }
  name ||= /(?:^|;)\s*filename\s*=\s*(?:"([^"]+)"|([^;\r\n]+))/i
    .exec(disposition)
    ?.slice(1)
    .find(Boolean)
    ?.trim();
  return name || suggested ? safeName(name || suggested!) : fromPath(url);
}

/** `curl --config -` lines for a source: its address, its referrer and the route. */
export function curlSource(url: string, referer?: string, proxy?: ToolProxy) {
  if (/[\x00-\x1f\x7f]/.test(url + (referer ?? ''))) throw new Error('The link contains control characters curl cannot read.');
  return [
    'url = ' + curlQuote(url),
    // Brackets and braces in an address are characters, not curl's URL patterns.
    'globoff',
    ...(referer ? ['referer = ' + curlQuote(referer)] : []),
    ...(proxy ? curlProxyOptions(proxy) : []),
    '',
  ].join('\n');
}

export async function fileInfo(job: Context, jar?: string, signal?: AbortSignal, proxy?: ToolProxy) {
  const args = [
    '--head',
    '--silent',
    '--show-error',
    '--fail',
    '--location',
    '--max-redirs',
    '6',
    '--max-time',
    '8',
    '--proto',
    '=http,https',
    '--proto-redir',
    '=http,https',
    '--write-out',
    '\nFLUX_URL %{url_effective}',
  ];
  if (job.userAgent) args.push('--user-agent', job.userAgent);
  if (jar) args.push('--cookie', jar);
  // The address, the referrer and the route with its login go on standard input
  // (services/tool-options.ts), never on the command line.
  const input = curlSource(job.url, job.referer, proxy);
  args.push('--config', '-');
  const stdout = await lookup(findSystemBinary('curl') || 'curl', ['-q', ...args], {
    input,
    signal,
    timeout: 12000,
    maxBuffer: 128 * 1024,
  });
  const last = stdout.slice(stdout.lastIndexOf('\nHTTP/') + 1);
  const finalUrl = /\nFLUX_URL (https?:\/\/[^\r\n]+)/i.exec(last)?.[1] || job.url;
  const disposition = /^content-disposition:\s*(.*)$/im.exec(last)?.[1] || '';
  const filename = responseFilename(finalUrl, disposition, job.filename);
  return {
    kind: 'file' as const,
    filename,
    title: filename,
    contentType: /^content-type:\s*([^;\r\n]+)/im.exec(last)?.[1]?.trim() || '',
    size: Number(/^content-length:\s*(\d+)/im.exec(last)?.[1]) || undefined,
  };
}

interface SourceFormat {
  format_id: string;
  height?: number;
  width?: number;
  fps?: number;
  dynamic_range?: string;
  vcodec?: string;
  acodec?: string;
  ext?: string;
  has_drm?: boolean;
}
export async function videoInfo(job: Context, jar?: string, signal?: AbortSignal, proxy?: ToolProxy) {
  const route = proxy && toolRoute(proxy, 'its proxy', 'the route for this source lookup');
  const binary = await resolveBinary('yt-dlp', route);
  const context = extractorContext(job, jar, proxy);
  const args = [
    ...context.args,
    '--skip-download',
    '--dump-single-json',
    '--no-warnings',
    '--no-playlist',
    '--playlist-items',
    '1',
    '--socket-timeout',
    '10',
    '--retries',
    '1',
  ];
  let output: string;
  try {
    output = await lookup(binary, args, { input: context.input, maxBuffer: 24 * 1024 * 1024, timeout: 50000, signal });
  } catch (err) {
    const stderr = (err as { stderr?: string }).stderr || '';
    const reason =
      stderr
        .split('\n')
        .reverse()
        .find((s) => s.startsWith('ERROR:')) || '';
    throw new Error(
      reason.replace(/https?:\/\/\S+/g, '[source]').slice(0, 350) ||
        'The source did not return video formats in time.',
    );
  }
  const info = JSON.parse(output);
  if (info._type === 'playlist' || !info.title)
    throw new Error('Paste a link to one video to see its qualities.');
  const formats = (info.formats || []) as SourceFormat[];
  const available = formats.filter((f) => !f.has_drm && /^[-\w.]{1,100}$/.test(f.format_id));
  const separateAudio = available.some((f) => f.vcodec === 'none' && f.acodec && f.acodec !== 'none');
  const hasAudio = available.some((f) => f.acodec && f.acodec !== 'none');
  const choices = new Map<string, { height: number; fps: number; value: string; label: string }>();
  // Keep the preferred playable encode for each resolution, frame rate and dynamic range.
  for (const f of available) {
    if (!f.height || f.vcodec === 'none' || (hasAudio && f.acodec === 'none' && !separateAudio))
      continue;
    const fps = Math.round(f.fps || 0);
    const range = f.dynamic_range && f.dynamic_range !== 'SDR' ? f.dynamic_range : '';
    const label = [f.height + 'p', fps ? fps + ' fps' : '', range].filter(Boolean).join(' · ');
    const value = f.format_id + (f.acodec === 'none' && separateAudio ? '+bestaudio' : '');
    choices.set(label, { height: f.height, fps, label, value });
  }
  return {
    kind: 'video' as const,
    title: String(info.title),
    filename: safeName(info.title),
    duration: Number(info.duration) || undefined,
    hasAudio,
    qualities: [...choices.values()]
      .sort((a, b) => b.height - a.height || b.fps - a.fps)
      .map(({ label, value }) => ({ label, value })),
  };
}

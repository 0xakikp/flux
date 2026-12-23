import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import type { BrowserCookie, DownloadCreateInput } from '../models/download.js';
import { findSystemBinary, resolveBinary } from '../utils/dependencies.js';
import { credentialStore } from './credentials.js';

const exec = promisify(execFile);
type Context = Pick<
  DownloadCreateInput,
  'filename' | 'url' | 'referer' | 'userAgent' | 'proxy' | 'cookiesFromBrowser'
>;
export const browserName = /^(chrome|chromium|brave|firefox|edge|opera|safari|vivaldi)(?::[^\r\n=]+)?$/i;

export function safeName(raw: string) {
  const clean = raw
    .normalize('NFC')
    .replace(/[\x00-\x1f<>:"/\\|?*]/g, '_')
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
  const dir = await mkdtemp(join(tmpdir(), 'flux-session-'));
  const file = join(dir, 'cookies.txt');
  try {
    await writeFile(file, ['# Netscape HTTP Cookie File', ...lines, ''].join('\n'), { mode: 0o600 });
    return file;
  } catch (err) {
    await rm(dir, { recursive: true, force: true });
    throw err;
  }
}

// Site logins go to yt-dlp in an owner-only options file, never on the command line, where any
// account on the machine could read them with `ps`. yt-dlp parses the file like a POSIX shell.
let loginDir: string | undefined;
const shellQuote = (value: string) => "'" + value.replace(/'/g, `'"'"'`) + "'";
export function loginOptionsFile(username: string, password: string): string {
  if (!loginDir) {
    loginDir = mkdtempSync(join(tmpdir(), 'flux-login-')); // 0700
    process.once('exit', () => rmSync(loginDir!, { recursive: true, force: true }));
  }
  const name = createHash('sha256').update(username + '\0' + password).digest('hex').slice(0, 24);
  const file = join(loginDir, name + '.conf');
  if (!existsSync(file))
    writeFileSync(file, `--username ${shellQuote(username)}\n--password ${shellQuote(password)}\n`, { mode: 0o600 });
  return file;
}

export function extractorContext(job: Context, jar?: string) {
  const args = ['--ignore-config', '--no-playlist'];
  if (job.proxy) args.push('--proxy', job.proxy);
  if (job.referer) args.push('--referer', job.referer);
  if (job.userAgent) args.push('--user-agent', job.userAgent);
  if (jar) args.push('--cookies', jar);
  else if (job.cookiesFromBrowser && browserName.test(job.cookiesFromBrowser))
    args.push('--cookies-from-browser', job.cookiesFromBrowser);
  const credentials = credentialStore.getForUrl(job.url);
  if (credentials) args.push('--config-locations', loginOptionsFile(credentials.username, credentials.password));
  if (/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i.test(new URL(job.url).hostname)) {
    const deno = findSystemBinary('deno');
    const node = deno ? null : findSystemBinary('node');
    if (deno || node) args.push('--js-runtimes', deno ? 'deno:' + deno : 'node:' + node);
  }
  return args;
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

export async function fileInfo(job: Context, jar?: string, signal?: AbortSignal) {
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
  if (job.proxy) args.push('--noproxy', '', '--proxy', job.proxy);
  if (job.referer) args.push('--referer', job.referer);
  if (job.userAgent) args.push('--user-agent', job.userAgent);
  if (jar) args.push('--cookie', jar);
  const { stdout } = await exec('curl', [...args, '--', job.url], { signal, maxBuffer: 128 * 1024 });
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
export async function videoInfo(job: Context, jar?: string, signal?: AbortSignal) {
  const binary = await resolveBinary('yt-dlp');
  const args = [
    ...extractorContext(job, jar),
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
    '--',
    job.url,
  ];
  let output: string;
  try {
    output = (await exec(binary, args, { maxBuffer: 24 * 1024 * 1024, timeout: 50000, signal })).stdout;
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

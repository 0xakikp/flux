import { execFileSync } from 'node:child_process';
import { execTool, toolEnv } from './children.js';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { access, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import os from 'node:os';
import { logger } from './logger.js';
import { env, toolsHome } from './brand.js';
import { routedFetch, type FetchRoute } from '../services/routed-fetch.js';

const exec = execTool;
const BIN_DIR = join(toolsHome(), 'bin');
const managedExtractor = join(BIN_DIR, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
const dateVersion = /^\d{4}\.\d{1,2}\.\d{1,2}(?:\.\d+)*$/;
let extractor: Promise<string | null> | undefined;
let update: { proxy?: string; result: Promise<{ path: string; installed: boolean }> } | undefined;
let lastCheck: { proxy?: string; at: number } | undefined;

export async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export function findSystemBinary(name: string): string | null {
  // FLUX_TOOL_DIR, when set, is looked in first: a folder with the aria2c, curl, yt-dlp, FFmpeg and
  // ffprobe to use (the privacy tests point it at tools that record what they are given).
  const chosen = env('TOOL_DIR');
  const paths = [...(chosen ? [chosen] : []), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', join(os.homedir(), '.local', 'bin')];
  for (const dir of paths) if (existsSync(join(dir, name))) return join(dir, name);
  try {
    const path = execFileSync(process.platform === 'win32' ? 'where' : 'which', [name], {
      env: toolEnv(),
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim()
      .split(/\r?\n/)[0];
    if (path && existsSync(path)) return path;
  } catch {
    /* No system installation */
  }
  return null;
}

async function version(path: string) {
  const result = await exec(path, ['--version'], { timeout: 12000, windowsHide: true });
  return result.stdout.trim();
}

async function preferredExtractor() {
  const system = findSystemBinary('yt-dlp');
  if (!(await fileExists(managedExtractor))) return system;
  if (!system || system === managedExtractor) return managedExtractor;
  const [bundled, installed] = await Promise.all([
    version(managedExtractor).catch(() => ''),
    version(system).catch(() => ''),
  ]);
  return bundled && bundled.localeCompare(installed, 'en', { numeric: true }) >= 0
    ? managedExtractor
    : system;
}

/**
 * Installs the latest yt-dlp release if it is newer than `current`. Both requests (GitHub's API,
 * then the release file) take `route` (Tor or a proxy) through curl, or are refused if it cannot
 * be used; they never go directly when a route is given.
 */
async function installRelease(current?: string, route?: FetchRoute) {
  const api = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest';
  const release = await routedFetch(api, {
    route,
    timeoutMs: 15000,
    maxBytes: 4 * 1024 * 1024,
    maxRedirects: 3,
    headers: { Accept: 'application/vnd.github+json' },
    what: 'The yt-dlp release check',
    // FLUX's own request: it and its redirects reach only the internet (utils/destinations.ts).
    destinations: { private: false },
  });
  if (release.status !== 200)
    throw new Error('Cannot check the official yt-dlp release (HTTP ' + release.status + ').');
  let parsed: { tag_name: string; assets: { name: string; digest: string; size: number }[] };
  try {
    parsed = JSON.parse(release.body.toString('utf8'));
  } catch {
    throw new Error('Cannot read the official yt-dlp release.');
  }
  const { tag_name, assets } = parsed;
  if (!Array.isArray(assets)) throw new Error('Cannot read the official yt-dlp release.');
  if (!dateVersion.test(tag_name)) throw new Error('Unexpected yt-dlp release version.');
  if (
    current &&
    (await version(current).catch(() => '')).localeCompare(tag_name, 'en', { numeric: true }) >= 0
  )
    return { path: current, installed: false };
  const name =
    process.platform === 'darwin'
      ? 'yt-dlp_macos'
      : process.platform === 'win32'
        ? 'yt-dlp.exe'
        : 'yt-dlp';
  const asset = assets.find((a) => a.name === name);
  if (!asset || !/^sha256:[0-9a-f]{64}$/.test(asset.digest) || asset.size > 128 * 1024 * 1024)
    throw new Error('No verifiable yt-dlp release is available for this system.');
  const response = await routedFetch('https://github.com/yt-dlp/yt-dlp/releases/download/' + tag_name + '/' + name, {
    route,
    timeoutMs: 120000,
    maxBytes: asset.size,
    // GitHub sends release files from another host.
    maxRedirects: 5,
    what: 'The yt-dlp download',
    // FLUX's own request: it and its redirects reach only the internet (utils/destinations.ts).
    destinations: { private: false },
  });
  if (response.status !== 200) throw new Error('Cannot download yt-dlp (HTTP ' + response.status + ').');
  const binary = response.body;
  if (
    binary.length !== asset.size ||
    'sha256:' + createHash('sha256').update(binary).digest('hex') !== asset.digest
  )
    throw new Error('The downloaded yt-dlp checksum did not match its release.');
  await mkdir(BIN_DIR, { recursive: true });
  const stage = await mkdtemp(join(BIN_DIR, '.extractor-'));
  try {
    const file = join(stage, name);
    await writeFile(file, binary, { mode: 0o755 });
    if ((await version(file)) !== tag_name) throw new Error('The downloaded extractor could not start.');
    await rename(file, managedExtractor);
    logger.info({ version: tag_name }, 'Updated the FLUX video extractor');
    return { path: managedExtractor, installed: true };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

// Concurrent checks on the same route can share a request. Checks on different routes run in turn
// so that the managed binary has one writer and a routed check cannot join a direct request.
// `route`: Tor or a proxy the update must go through (a routed transfer's own, or the Tor default).
export async function updateExtractor(current?: string, forceCheck = false, route?: FetchRoute) {
  const proxy = route?.proxy;
  while (update) {
    if (update.proxy === proxy) return update.result;
    await update.result.catch(() => undefined);
  }
  if (current && !forceCheck && lastCheck && lastCheck.proxy === proxy && Date.now() - lastCheck.at < 10 * 60 * 1000)
    return { path: (await extractor) || current, installed: false };
  lastCheck = { proxy, at: Date.now() };
  const result = installRelease(current, route);
  update = { proxy, result };
  try {
    const installed = await result;
    extractor = Promise.resolve(installed.path);
    return installed;
  } finally {
    update = undefined;
  }
}

export async function resolveBinary(name: 'yt-dlp' | 'aria2c' | 'ffmpeg' | 'ffprobe', route?: FetchRoute): Promise<string> {
  if (name === 'yt-dlp') {
    extractor ??= preferredExtractor().catch((err) => {
      extractor = undefined;
      throw err;
    });
    return (await extractor) || (await updateExtractor(undefined, false, route)).path;
  }
  const system = findSystemBinary(name);
  if (system) return system;
  const local = join(BIN_DIR, process.platform === 'win32' ? name + '.exe' : name);
  return (await fileExists(local)) ? local : name;
}

let tools: Promise<Record<'aria2c' | 'ytDlp' | 'ffmpeg', string | null>> | undefined;
let toolsAt = 0;
/** Versions of the helper tools that are already installed. Reads only; never downloads or updates. */
export function toolVersions() {
  if (tools && Date.now() - toolsAt < 10 * 60_000) return tools;
  toolsAt = Date.now();
  const read = async (path: string | null, args: string[], pattern: RegExp) => {
    if (!path) return null;
    try {
      const { stdout } = await exec(path, args, { timeout: 8000, windowsHide: true });
      return pattern.exec(stdout)?.[1] ?? (stdout.split('\n')[0].trim() || null);
    } catch {
      return null;
    }
  };
  const installed = async (name: string) => {
    const system = findSystemBinary(name);
    if (system) return system;
    const local = join(BIN_DIR, process.platform === 'win32' ? name + '.exe' : name);
    return (await fileExists(local)) ? local : null;
  };
  tools = (async () => {
    const extractor = (await fileExists(managedExtractor)) ? managedExtractor : findSystemBinary('yt-dlp');
    const [aria2c, ytDlp, ffmpeg] = await Promise.all([
      read(await installed('aria2c'), ['--version'], /aria2 version (\S+)/),
      read(extractor, ['--version'], /^(\S+)/),
      read(await installed('ffmpeg'), ['-version'], /ffmpeg version (\S+)/),
    ]);
    return { aria2c, ytDlp, ffmpeg };
  })();
  return tools;
}

export async function checkExtractorUpdate(route?: FetchRoute) {
  const current = await preferredExtractor();
  const result = await updateExtractor(current || undefined, true, route);
  return { version: await version(result.path), installed: result.installed };
}

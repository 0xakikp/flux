import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { access, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import os from 'node:os';
import { promisify } from 'node:util';
import { logger } from './logger.js';
import { toolsHome } from './brand.js';

const exec = promisify(execFile);
const BIN_DIR = join(toolsHome(), 'bin');
const managedExtractor = join(BIN_DIR, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
const dateVersion = /^\d{4}\.\d{1,2}\.\d{1,2}(?:\.\d+)*$/;
let extractor: Promise<string> | undefined;
let update: Promise<{ path: string; installed: boolean }> | undefined;
let lastCheck = 0;

export async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export function findSystemBinary(name: string): string | null {
  const paths = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', join(os.homedir(), '.local', 'bin')];
  for (const dir of paths) if (existsSync(join(dir, name))) return join(dir, name);
  try {
    const path = execFileSync(process.platform === 'win32' ? 'where' : 'which', [name], {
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

async function installRelease(current?: string) {
  const api = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest';
  const release = await fetch(api, { signal: AbortSignal.timeout(15000) });
  if (!release.ok)
    throw new Error('Cannot check the official yt-dlp release (HTTP ' + release.status + ').');
  const { tag_name, assets } = (await release.json()) as {
    tag_name: string;
    assets: { name: string; digest: string; size: number }[];
  };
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
  const response = await fetch(
    'https://github.com/yt-dlp/yt-dlp/releases/download/' + tag_name + '/' + name,
    {
      signal: AbortSignal.timeout(120000),
    },
  );
  if (!response.ok) throw new Error('Cannot download yt-dlp (HTTP ' + response.status + ').');
  const binary = Buffer.from(await response.arrayBuffer());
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

// Concurrent transfers share a checked, atomically installed release. Keep working system tools available.
export async function updateExtractor(current?: string, forceCheck = false) {
  if (update) return update;
  if (current && !forceCheck && Date.now() - lastCheck < 10 * 60 * 1000)
    return { path: (await extractor) || current, installed: false };
  lastCheck = Date.now();
  update = installRelease(current);
  try {
    const result = await update;
    extractor = Promise.resolve(result.path);
    return result;
  } finally {
    update = undefined;
  }
}

export async function resolveBinary(name: 'yt-dlp' | 'aria2c' | 'ffmpeg' | 'ffprobe'): Promise<string> {
  if (name === 'yt-dlp') {
    extractor ??= preferredExtractor()
      .then(async (path) => path || (await updateExtractor()).path)
      .catch((err) => {
        extractor = undefined;
        throw err;
      });
    return extractor;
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

export async function checkExtractorUpdate() {
  const current = await preferredExtractor();
  const result = await updateExtractor(current || undefined, true);
  return { version: await version(result.path), installed: result.installed };
}

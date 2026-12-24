// Temporary files that can hold something private (a browser session's cookies for one transfer)
// live in one owner-only folder per engine process: <tmp>/flux-run-<pid>-<random>. It goes when the
// engine exits. If the engine is killed (SIGKILL, a crash), the next engine removes it: it removes
// every flux-run- folder whose process is gone, and never one whose process still runs, so engines
// that share the temporary folder (the app's and one started by `flx`) leave each other alone.
//
// Proxy and gate logins are never written here or anywhere else: tools get them on standard input
// (utils/children.ts). Nothing happens when this module is imported.
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { lstat, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PREFIX = 'flux-run-';
const NAME = /^flux-run-(\d+)-[A-Za-z0-9]+$/;
// Folders engines before this change made directly in the temporary folder: the gate's logins
// (flux-gate-), a site login for yt-dlp (flux-login-) and a browser session's cookies
// (flux-session-). Each was removed when its transfer ended, unless the engine was killed.
const LEGACY = /^flux-(gate|login|session)-[A-Za-z0-9]+$/;
const DAY = 24 * 60 * 60 * 1000;
let own: string | undefined;

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: it exists but belongs to someone else. Only ESRCH means it is gone.
    return (err as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

/** This engine's private temporary folder (0700), made on first use and removed at exit. */
export function runDir(): string {
  if (own) return own;
  own = mkdtempSync(join(tmpdir(), PREFIX + process.pid + '-'));
  const dir = own;
  process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
  return own;
}

/** A new owner-only folder inside this engine's private temporary folder. */
export function privateTemp(prefix: string): Promise<string> {
  return mkdtemp(join(runDir(), prefix));
}

/**
 * Removes what killed engines left: their flux-run- folders, and the option and cookie folders of
 * engines before this change once they are a day old (so a transfer an older engine still runs
 * keeps its own). Called once at startup. Returns the names removed.
 */
export async function sweepLeftovers(base = tmpdir(), now = Date.now()): Promise<string[]> {
  const removed: string[] = [];
  let names: string[];
  try {
    names = await readdir(base);
  } catch {
    return removed;
  }
  for (const name of names) {
    const path = join(base, name);
    const run = NAME.exec(name);
    if (!run && !LEGACY.test(name)) continue;
    // Real folders of this account only: never a link, never another account's folder.
    const info = await lstat(path).catch(() => undefined);
    if (!info?.isDirectory() || (process.getuid && info.uid !== process.getuid())) continue;
    const remove = run ? Number(run[1]) !== process.pid && !alive(Number(run[1])) : now - info.mtimeMs > DAY;
    if (!remove) continue;
    try {
      await rm(path, { recursive: true, force: true });
      removed.push(name);
    } catch {
      /* gone already, or not ours to remove */
    }
  }
  return removed;
}

/** For tests: the folders this module would treat as another engine's. */
export function runDirs(base = tmpdir()): string[] {
  try {
    return readdirSync(base).filter((name) => NAME.test(name));
  } catch {
    return [];
  }
}

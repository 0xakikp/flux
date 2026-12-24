// Development and test runs set FLUX_ISOLATED=1 to promise that they use scratch data. The engine
// then refuses to start (and the path helpers refuse to answer) when a folder it would use is the
// account's real FLUX data, so a forgotten HOME or DOWNLOAD_DIR fails before anything is touched.
// Release builds and the owner's own engine never set it. See AGENTS.md.
import { realpathSync } from 'fs';
import os from 'os';
import { basename, dirname, join, relative, isAbsolute } from 'path';

export interface Surroundings {
  /** FLUX_ISOLATED / KELEX_ISOLATED */
  isolated?: string;
  /** HOME as the engine sees it (os.homedir()). */
  home: string;
  /** The account's real home from the user database, which HOME does not change. */
  accountHome: string;
  /** FLUX_DOWNLOAD_DIR or DOWNLOAD_DIR, if set. */
  downloadDir?: string;
}

/** The account folders that hold a real FLUX install: never used by an isolated run. */
export function protectedFolders(accountHome: string): string[] {
  return ['flux-downloads', 'kelex-downloads', '.flux', '.kelex'].map((name) => join(accountHome, name));
}

/** Resolves symbolic links in the part of `path` that exists, so /tmp and /private/tmp compare equal.
 * The native realpath also gives the name's case as stored, which the JavaScript one keeps as typed. */
function real(path: string): string {
  let head = path;
  const tail: string[] = [];
  for (;;) {
    try {
      return join(realpathSync.native(head), ...tail.reverse());
    } catch {
      const parent = dirname(head);
      if (parent === head) return path;
      tail.push(basename(head));
      head = parent;
    }
  }
}

// macOS and Windows volumes ignore case by default: /Users/Owner/Kelex-Downloads is the real folder.
const fold = (path: string) => (process.platform === 'darwin' || process.platform === 'win32' ? path.toLowerCase() : path);
const inside = (path: string, folder: string) => {
  const rel = relative(fold(folder), fold(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
};

/** Why an isolated run must not go ahead, or undefined when it may (or isolation was not asked for). */
export function isolationProblem(s: Surroundings): string | undefined {
  if (s.isolated !== '1') return undefined;
  const home = real(s.home);
  const account = real(s.accountHome);
  if (fold(home) === fold(account))
    return `HOME is your real home folder (${s.home}). Set HOME to a scratch folder for development and test runs.`;
  if (!s.downloadDir) return 'Set DOWNLOAD_DIR (or FLUX_DOWNLOAD_DIR) to a scratch folder for development and test runs.';
  const downloads = real(s.downloadDir);
  // The download folder is what the file routes may list and delete in, so it may not be the real
  // home either, or hold the real FLUX data.
  if (fold(downloads) === fold(account))
    return `DOWNLOAD_DIR is your real home folder (${s.downloadDir}). Set it to a scratch folder.`;
  for (const folder of protectedFolders(account).map(real)) {
    if (inside(downloads, folder) || inside(home, folder))
      return `${inside(home, folder) ? 'HOME' : 'DOWNLOAD_DIR'} is inside your real FLUX data (${folder}).`;
    if (inside(folder, downloads)) return `DOWNLOAD_DIR (${s.downloadDir}) contains your real FLUX data (${folder}).`;
  }
  return undefined;
}

export function surroundings(): Surroundings {
  return {
    isolated: process.env.FLUX_ISOLATED ?? process.env.KELEX_ISOLATED,
    home: os.homedir(),
    accountHome: os.userInfo().homedir,
    downloadDir: process.env.FLUX_DOWNLOAD_DIR || process.env.DOWNLOAD_DIR || undefined,
  };
}

/** Throws when FLUX_ISOLATED=1 and a folder in use is the account's real FLUX data. */
export function assertIsolated(): void {
  const problem = isolationProblem(surroundings());
  if (problem) throw new Error('Refusing to run with FLUX_ISOLATED=1: ' + problem);
}

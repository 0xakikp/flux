// Files that arrive from the internet must carry macOS's quarantine attribute, so Gatekeeper checks
// a downloaded app before its first launch (browsers do the same). Other platforms: no-op.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { lstat } from 'node:fs/promises';
import { logger } from './logger.js';

const run = promisify(execFile);

export async function quarantine(path: string): Promise<void> {
  if (process.platform !== 'darwin') return;
  try {
    const entry = await lstat(path);
    // Flags 0081: downloaded, user has not approved it yet. The agent name shows in Gatekeeper's prompt.
    const value = `0081;${Math.floor(Date.now() / 1000).toString(16)};FLUX Desktop;`;
    await run('xattr', [...(entry.isDirectory() ? ['-r'] : []), '-w', 'com.apple.quarantine', value, path], { timeout: 60_000 });
  } catch (err) {
    logger.warn({ path, err: (err as Error).message }, 'Could not mark the download as quarantined');
  }
}

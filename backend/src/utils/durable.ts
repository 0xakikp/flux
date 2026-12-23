// Engine state (queue, credentials, RSS rules) is small JSON that must survive crashes and stay
// private to the user. Writes are atomic and fsynced; a file that cannot be read is never
// overwritten: it is set aside and the last good copy is used instead.
import { chmod, copyFile, mkdir, open, readFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Replace `file` with `data` so a crash leaves either the old or the new contents. Mode 0600. */
export async function writeJsonDurably(file: string, data: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + '.tmp';
  const handle = await open(tmp, 'w', 0o600);
  try {
    await handle.writeFile(JSON.stringify(data));
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(tmp, file);
}

/**
 * Read a JSON state file. On success the file is tightened to 0600 and copied to `<file>.bak` as
 * the last known good state. If it cannot be parsed it is renamed to `<file>.corrupt-<time>` and
 * the backup is returned. Returns undefined when neither exists.
 */
export async function readJsonState<T>(
  file: string,
  warn: (details: Record<string, unknown>, message: string) => void,
): Promise<T | undefined> {
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
  try {
    const value = JSON.parse(raw) as T;
    await chmod(file, 0o600).catch(() => undefined);
    await copyFile(file, file + '.bak')
      .then(() => chmod(file + '.bak', 0o600))
      .catch(() => undefined);
    return value;
  } catch (err) {
    const aside = `${file}.corrupt-${Date.now()}`;
    await rename(file, aside).catch(() => undefined);
    warn({ file, aside, error: (err as Error).message }, 'State file was unreadable; kept it aside and restored the last backup');
    try {
      return JSON.parse(await readFile(file + '.bak', 'utf8')) as T;
    } catch {
      return undefined;
    }
  }
}

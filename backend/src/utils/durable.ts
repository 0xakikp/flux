// Engine state (queue, credentials, RSS rules) is small JSON that must survive crashes and stay
// private to the user. Writes are atomic and fsynced, and writes to one file happen one at a time,
// in the order they were asked for. A file that cannot be parsed is set aside and the last good
// copy is used instead. A file that cannot be read at all (no permission, an I/O error) is never
// overwritten: writes to it are refused until the engine restarts, so its contents survive.
import { randomBytes } from 'node:crypto';
import { chmod, mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { basename, dirname } from 'node:path';

const unreadable = new Map<string, string>();
const writing = new Map<string, Promise<void>>();

/** A write refused because the file could not be read when the engine loaded it. */
export class UnreadableStateError extends Error {
  constructor(readonly file: string, readonly reason: string) {
    super(
      'FLUX could not read ' + basename(file) + ' (' + reason + ') and does not overwrite it, so nothing in it is lost. ' +
        'Changes are not saved until it can be read: check its permissions, then restart FLUX.',
    );
  }
}

/** Refuses later writes to `file`, which could not be loaded. */
export function blockWrites(file: string, reason: string): void {
  unreadable.set(file, reason);
}

/** The state files this engine could not read and will not overwrite. */
export function unreadableFiles(): { file: string; reason: string }[] {
  return [...unreadable].map(([file, reason]) => ({ file, reason }));
}

/**
 * Runs `work` after every earlier task for `file`: a read, change and write of a file must not
 * interleave with another one.
 */
export function serialized<T>(file: string, work: () => Promise<T>): Promise<T> {
  const before = writing.get(file) ?? Promise.resolve();
  const result = before.then(work, work);
  const settled = result.then(
    () => undefined,
    () => undefined,
  );
  writing.set(file, settled);
  void settled.then(() => {
    if (writing.get(file) === settled) writing.delete(file);
  });
  return result;
}

/** Replace `file` with `data` so a crash leaves either the old or the new contents. Mode 0600. */
export function writeJsonDurably(file: string, data: unknown): Promise<void> {
  // The contents are taken now, so writes land in the order they were asked for.
  const text = JSON.stringify(data);
  return serialized(file, () => writeNow(file, text));
}

async function writeNow(file: string, text: string): Promise<void> {
  const reason = unreadable.get(file);
  if (reason) throw new UnreadableStateError(file, reason);
  const dir = dirname(file);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  // A name of its own for each write: two writers never share (or rename away) one temporary file.
  const tmp = file + '.' + randomBytes(6).toString('hex') + '.tmp';
  try {
    const handle = await open(tmp, 'wx', 0o600);
    try {
      await handle.writeFile(text);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(tmp, file);
    // The file's contents and the directory entry are separate writes. Sync the directory
    // where supported so a power loss cannot undo a rename that was reported as saved.
    if (process.platform !== 'win32') {
      const handle = await open(dir, 'r');
      try {
        await handle.sync();
      } catch (err) {
        if (!['EINVAL', 'ENOTSUP', 'EOPNOTSUPP'].includes((err as NodeJS.ErrnoException).code ?? '')) throw err;
      } finally {
        await handle.close();
      }
    }
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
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
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return undefined;
    // It exists but cannot be read: keep it as it is rather than replace it with an empty state.
    blockWrites(file, code ?? (err as Error).message);
    throw err;
  }
  try {
    const value = JSON.parse(raw) as T;
    await chmod(file, 0o600).catch(() => undefined);
    const backup = file + '.bak';
    await serialized(backup, () => writeNow(backup, raw)).catch(() => undefined);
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

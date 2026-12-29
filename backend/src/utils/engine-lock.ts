// One engine per state folder, acquired before loading settings or starting transfers.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

/** The exit status of an engine that found its data folder in use (EX_TEMPFAIL). */
export const LOCKED_EXIT = 75;
const contenderName = /^(\d+)-[0-9a-f-]{36}$/;

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

function ticket(file: string): number | undefined {
  try {
    return Number(readFileSync(file, 'utf8')); // An empty marker means the engine is still choosing.
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
}

/**
 * A starter publishes its own marker, then takes a number greater than every number it sees.
 * Contenders wait for earlier markers to finish choosing and the smallest (number, marker) wins.
 * Each process has a distinct marker, so two starters recovering a crash never delete each other's
 * lock. A contender can remove another marker only after its process is gone.
 */
export async function lockDataFolder(dir: string): Promise<{ held: true } | { held: false; by: number }> {
  const locks = join(dir, 'engine-locks');
  mkdirSync(locks, { recursive: true, mode: 0o700 });
  const name = process.pid + '-' + randomUUID();
  const file = join(locks, name);
  const temp = file + '.tmp';
  const peers = () => readdirSync(locks).flatMap((entry) => {
    const pid = Number(contenderName.exec(entry)?.[1]);
    return entry === name || !Number.isInteger(pid) || pid <= 0 ? [] : [{ name: entry, file: join(locks, entry), pid }];
  });

  writeFileSync(file, '', { flag: 'wx', mode: 0o600 });
  let held = false;
  try {
    const live = peers().filter((peer) => {
      if (alive(peer.pid)) return true;
      rmSync(peer.file, { force: true });
      rmSync(peer.file + '.tmp', { force: true });
      return false;
    });
    const number = Math.max(0, ...live.map((peer) => ticket(peer.file) ?? 0)) + 1;
    writeFileSync(temp, String(number), { flag: 'wx', mode: 0o600 });
    renameSync(temp, file);

    for (const peer of peers()) {
      // A process that published its marker before seeing our number may choose the same number
      // or an earlier one. Wait briefly for it to publish, or refuse if it is still starting.
      let theirs = ticket(peer.file);
      for (let retries = 0; theirs === 0 && alive(peer.pid) && retries < 50; retries++) {
        await delay(20);
        theirs = ticket(peer.file);
      }
      if (theirs !== undefined && alive(peer.pid) &&
          (theirs < number || (theirs === number && peer.name < name))) {
        return { held: false, by: peer.pid };
      }
    }

    process.once('exit', () => rmSync(file, { force: true }));
    held = true;
    return { held: true };
  } finally {
    if (!held) {
      rmSync(file, { force: true });
      rmSync(temp, { force: true });
    }
  }
}

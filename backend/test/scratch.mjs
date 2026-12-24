// Temporary folders for engines under test. node:test runs a test's after hooks in the order they
// were added, so a folder removed in one could come back when the engine stopped in a later hook
// saved its state on the way out. These are removed once every test in the file has finished.
import { after } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dirs = [];
after(() => Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true }))));

export async function scratchDir(prefix) {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

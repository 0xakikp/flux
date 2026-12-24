// FLUX was called Kelex until 3.0. Names that are stored on disk, read from the environment or
// checked across process boundaries keep working under their old names: new installs get the
// FLUX names, existing installs keep using what they already have. See docs/BRAND_MIGRATION.md.
import { existsSync } from 'fs';
import os from 'os';
import { join } from 'path';
import { assertIsolated } from './isolation.js';

export const product = 'FLUX';

/** FLUX_<name>, falling back to the legacy KELEX_<name>. */
export function env(name: string): string | undefined {
  return process.env['FLUX_' + name] ?? process.env['KELEX_' + name];
}

let root: string | undefined;
/** The download folder: FLUX_DOWNLOAD_DIR, DOWNLOAD_DIR, an existing ~/kelex-downloads, else ~/flux-downloads. */
export function downloadRoot(): string {
  if (root) return root;
  assertIsolated();
  const configured = process.env.FLUX_DOWNLOAD_DIR || process.env.DOWNLOAD_DIR;
  if (configured) return (root = configured);
  const home = os.homedir();
  const current = join(home, 'flux-downloads');
  const legacy = join(home, 'kelex-downloads');
  return (root = existsSync(legacy) && !existsSync(current) ? legacy : current);
}

/** Hidden name prefix for media that is still being fetched. Paused transfers from earlier versions
 * resume from these files, so the prefix keeps its original spelling. */
export const partialPrefix = '.kelex-';

/** Folder names that hold engine state inside a download folder. Never listed or deleted as downloads. */
export const stateDirNames = ['.flux', '.kelex'] as const;

const stateDirs = new Map<string, string>();
/** <root>/.flux, or an existing <root>/.kelex, which is used in place and never moved. */
export function stateDir(base = downloadRoot()): string {
  const known = stateDirs.get(base);
  if (known) return known;
  const current = join(base, '.flux');
  const legacy = join(base, '.kelex');
  const dir = !existsSync(current) && existsSync(legacy) ? legacy : current;
  stateDirs.set(base, dir);
  return dir;
}

/** ~/.flux, or an existing ~/.kelex when ~/.flux does not exist. Holds updated helper tools. */
export function toolsHome(): string {
  assertIsolated();
  const home = os.homedir();
  const current = join(home, '.flux');
  const legacy = join(home, '.kelex');
  return !existsSync(current) && existsSync(legacy) ? legacy : current;
}

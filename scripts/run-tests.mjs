// `npm test`: every suite runs in a scratch home with FLUX_ISOLATED=1, so no test can reach the
// account's real FLUX data even if it forgets to set its own HOME. The scratch folder is removed
// afterwards, also when the run is interrupted; one left by a run that was killed outright is
// removed by a later run. Extra arguments go to `node --test` (for example --test-name-pattern).
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const suite = (dir, ending) =>
  readdirSync(join(root, dir))
    .filter((name) => name.endsWith(ending))
    .sort()
    .map((name) => join(dir, name));
const files = [
  ...suite('backend/test', '.test.mjs'),
  'desktop/test/extension-handoff.test.mjs',
  ...suite('frontend/test', '.test.ts'),
];

// Scratch folders of earlier runs that were killed before they could clean up. Only this
// runner's own prefix is touched (the app's temporary folders use other names), and only
// folders older than six hours, so a run in progress elsewhere keeps its folder.
const PREFIX = 'flux-test-';
const STALE_MS = 6 * 60 * 60 * 1000;
for (const name of readdirSync(tmpdir())) {
  if (!name.startsWith(PREFIX)) continue;
  const path = join(tmpdir(), name);
  try {
    const info = statSync(path);
    if (info.isDirectory() && Date.now() - info.mtimeMs > STALE_MS) rmSync(path, { recursive: true, force: true });
  } catch {
    /* gone already */
  }
}

const scratch = mkdtempSync(join(tmpdir(), PREFIX));
mkdirSync(join(scratch, 'home'));
// The tests' own temporary folders, and the tools they start, go inside the scratch folder too, so
// a test that leaves its folder behind (or a run that is interrupted) leaves nothing in the
// system's temporary folder once the scratch folder is removed.
const temp = join(scratch, 'tmp');
mkdirSync(temp);
const clean = () => rmSync(scratch, { recursive: true, force: true });
const env = {
  ...process.env,
  HOME: join(scratch, 'home'),
  DOWNLOAD_DIR: join(scratch, 'downloads'),
  FLUX_ISOLATED: '1',
  TMPDIR: temp,
  TMP: temp,
  TEMP: temp,
};
for (const name of ['FLUX_DOWNLOAD_DIR', 'KELEX_DOWNLOAD_DIR', 'FLUX_TOKEN', 'KELEX_TOKEN', 'FLUX_PORT', 'KELEX_PORT', 'PORT'])
  delete env[name];

const run = spawn(process.execPath, ['--test', ...process.argv.slice(2), ...files], { cwd: root, env, stdio: 'inherit' });
// Ctrl-C reaches the test runner too; wait for it to stop, then remove the scratch folder.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => run.kill(signal));
run.on('exit', (code, signal) => {
  clean();
  process.exit(code ?? (signal ? 1 : 0));
});

// `npm test`: every suite runs in a scratch home with FLUX_ISOLATED=1, so no test can reach the
// account's real FLUX data even if it forgets to set its own HOME. The scratch folder is removed
// afterwards. Extra arguments go to `node --test` (for example --test-name-pattern).
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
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

const scratch = mkdtempSync(join(tmpdir(), 'flux-test-'));
mkdirSync(join(scratch, 'home'));
const env = { ...process.env, HOME: join(scratch, 'home'), DOWNLOAD_DIR: join(scratch, 'downloads'), FLUX_ISOLATED: '1' };
for (const name of ['FLUX_DOWNLOAD_DIR', 'KELEX_DOWNLOAD_DIR', 'FLUX_TOKEN', 'KELEX_TOKEN', 'FLUX_PORT', 'KELEX_PORT', 'PORT'])
  delete env[name];

const run = spawnSync(process.execPath, ['--test', ...process.argv.slice(2), ...files], { cwd: root, env, stdio: 'inherit' });
rmSync(scratch, { recursive: true, force: true });
process.exit(run.status ?? 1);

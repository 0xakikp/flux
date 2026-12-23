// Builds FLUX Engine (the backend) into a standalone executable (Node Single Executable Application)
// and places it where Tauri expects its sidecar: src-tauri/binaries/flux-engine-<target-triple>[.exe]
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const desktop = resolve(here, '..');
const backend = resolve(desktop, '../backend');
const work = join(desktop, '.sidecar');
const binDir = join(desktop, 'src-tauri', 'binaries');
mkdirSync(work, { recursive: true });
mkdirSync(binDir, { recursive: true });

const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });

// 1. Bundle the backend into one CommonJS file (SEA entry points must be CommonJS).
const bundle = join(work, 'backend.cjs');
await build({
  entryPoints: [join(backend, 'src/index.ts')],
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  // Optional native accelerators of `ws`, and pino's pretty transport (not used in production).
  external: ['bufferutil', 'utf-8-validate', 'pino-pretty'],
  define: { 'import.meta.url': '__fluxImportMetaUrl' },
  banner: { js: "const __fluxImportMetaUrl = require('url').pathToFileURL(__filename).href;" },
  logLevel: 'warning',
});

// 2. Produce the SEA blob.
const blob = join(work, 'backend.blob');
const seaConfig = join(work, 'sea-config.json');
writeFileSync(seaConfig, JSON.stringify({
  main: bundle,
  output: blob,
  disableExperimentalSEAWarning: true,
  useCodeCache: false,
}));
run(process.execPath, ['--experimental-sea-config', seaConfig]);

// 3. Copy the running node binary and inject the blob.
const triple = execFileSync('rustc', ['-vV']).toString().match(/host: (\S+)/)[1];
const ext = process.platform === 'win32' ? '.exe' : '';
const out = join(binDir, `flux-engine-${triple}${ext}`);
copyFileSync(process.execPath, out);
chmodSync(out, 0o755);

const postject = join(desktop, 'node_modules', '.bin', process.platform === 'win32' ? 'postject.cmd' : 'postject');
const fuse = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
if (process.platform === 'darwin') {
  run('codesign', ['--remove-signature', out]);
  run(postject, [out, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', fuse, '--macho-segment-name', 'NODE_SEA']);
  run('codesign', ['--sign', '-', out]);
} else {
  run(postject, [out, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', fuse]);
}

console.log(`✔ sidecar built: ${out}`);

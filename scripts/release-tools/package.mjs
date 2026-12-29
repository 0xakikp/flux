#!/usr/bin/env node
// Checks one platform's freshly built FLUX installers and, only when every check passes, copies
// them under release names into release-assets/<platform>/. The release workflow publishes what
// this script collected and nothing else, so an installer that fails a check never reaches the
// Releases page.
//
//   node scripts/release-tools/package.mjs <macos-arm64|macos-x64|windows-x64|linux-x64>
//
// What it checks, for every platform:
// - the bundle carries FLUX's version and the production identifier (com.kelex.downloadengine,
//   kept so existing installs upgrade in place);
// - the engine it ships starts on a scratch home, reports that version, uses only scratch
//   folders and stops when its desktop pipe closes;
// - the app binary has none of the debug build's development-profile code, and no paths of the
//   machine that built it;
// - the interface has no demo data (demo mode exists only in development builds);
// - updater packages, when the build made them, have a signature bound to this version.
// macOS also: the code signature verifies, the minimum system version is set, and the disk image
// mounts and holds the app and an Applications link.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const platform = process.argv[2];
const PLATFORMS = {
  'macos-arm64': { label: 'macOS-AppleSilicon', updater: 'darwin-aarch64' },
  'macos-x64': { label: 'macOS-Intel', updater: 'darwin-x86_64' },
  'windows-x64': { label: 'Windows-x64', updater: 'windows-x86_64' },
  'linux-x64': { label: 'Linux-x86_64', updater: 'linux-x86_64' },
};
if (!PLATFORMS[platform]) {
  console.error(`Usage: node scripts/release-tools/package.mjs <${Object.keys(PLATFORMS).join('|')}>`);
  process.exit(2);
}
const { label, updater } = PLATFORMS[platform];
const IDENTIFIER = 'com.kelex.downloadengine';
const MIN_MACOS = '13.1';
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const target = process.env.CARGO_TARGET_DIR ? resolve(process.env.CARGO_TARGET_DIR) : join(root, 'desktop/src-tauri/target');
const bundle = join(target, 'release/bundle');
const out = join(root, 'release-assets', platform);
const scratch = mkdtempSync(join(tmpdir(), 'flux-release-check-'));

const failures = [];
const passed = [];
function check(what, ok, detail = '') {
  (ok ? passed : failures).push(what + (detail ? ` (${detail})` : ''));
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? ` — ${detail}` : ''}`);
  return ok;
}
const run = (cmd, args, options = {}) => execFileSync(cmd, args, { encoding: 'utf8', ...options });
/** Files directly in `dir` whose names end with `ending`. */
function found(dir, ending) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => n.endsWith(ending)).map((n) => join(dir, n));
}
function one(dir, ending, what) {
  const files = found(dir, ending);
  check(`${what} was built`, files.length === 1, files.length === 1 ? files[0].slice(bundle.length + 1) : `${files.length} found in ${dir}`);
  return files[0];
}

// The debug build's development profile (desktop/src-tauri/src/dev_profile.rs) and machine paths.
function binaryIsClean(file) {
  const text = readFileSync(file).toString('latin1');
  const debugOnly = ['.dev-profile', 'FLUX_DEV_HOME', 'development profile'].filter((m) => text.includes(m));
  check('the app binary has no development-profile code', debugOnly.length === 0, debugOnly.join(', '));
  const homes = [process.env.GITHUB_WORKSPACE, process.env.CARGO_HOME, process.env.HOME, process.env.USERPROFILE]
    .filter((p) => p && p.length > 3)
    .flatMap((p) => [p, p.replace(/\\/g, '/')]);
  const leaked = [...new Set(homes.filter((p) => text.includes(p)))];
  check('the app binary carries no paths of the build machine', leaked.length === 0, leaked.join(', '));
}

/** The third-party notices (scripts/release-tools/notices.mjs) are in the package and complete. */
function notices(file) {
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const covers = ['Node.js', 'tauri ', 'react ', 'fastify ', 'Geist'].filter((name) => !text.includes(name));
  check('the third-party notices are included', text.length > 100000 && covers.length === 0, covers.length ? `missing ${covers.join(', ')}` : `${Math.round(text.length / 1024)} KB`);
}

function interfaceIsClean() {
  const assets = join(root, 'frontend/dist/assets');
  const demoMarkers = ['Fedora-Workstation-Live-x86_64-41.iso', 'Blender-4.3.2-macos-arm64.dmg'];
  const hits = found(assets, '.js').filter((f) => demoMarkers.some((m) => readFileSync(f, 'utf8').includes(m)));
  check('the interface has no demo data', existsSync(assets) && hits.length === 0, hits.map((f) => f.split(/[\\/]/).pop()).join(', '));
}

/** Starts the shipped engine on a scratch home and checks what it says about itself. */
async function engineWorks(binary) {
  const text = readFileSync(binary).toString('latin1');
  const leaked = [process.env.GITHUB_WORKSPACE, process.env.HOME, process.env.USERPROFILE]
    .filter((p) => p && p.length > 3)
    .filter((p) => text.includes(p) || text.includes(p.replace(/\\/g, '/')));
  check('the engine binary carries no paths of the build machine', leaked.length === 0, leaked.join(', '));
  const home = join(scratch, 'home');
  const downloads = join(scratch, 'downloads');
  mkdirSync(home, { recursive: true });
  const port = String(3390 + Math.floor(Math.random() * 90));
  const child = spawn(binary, [], {
    env: {
      // The runner's own environment, without anything FLUX would read as a setting.
      ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(FLUX_|KELEX_|DOWNLOAD_DIR$|PORT$|HOST$)/.test(k))),
      TMPDIR: scratch,
      TEMP: scratch,
      TMP: scratch,
      HOME: home,
      USERPROFILE: home,
      DOWNLOAD_DIR: downloads,
      FLUX_ISOLATED: '1',
      FLUX_PORT: port,
      PORT: port,
      FLUX_TOKEN: randomBytes(32).toString('hex'),
      FLUX_DESKTOP_PIPE: '1',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  const exited = new Promise((done) => child.once('exit', (code, signal) => done({ code, signal })));
  let health = null;
  for (let i = 0; i < 120 && !health; i++) {
    await delay(250);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok) health = await response.json();
    } catch {}
  }
  const reported = health?.version;
  check('the shipped engine starts and answers', !!health, health ? `port ${port}` : output.slice(-400));
  check('the engine reports this version', reported === version, String(reported));
  const folders = output.split('\n').find((line) => line.includes('Data folders')) || '';
  const paths = [...folders.matchAll(/"(downloads|state|tools)":"([^"]+)"/g)].map((m) => m[2].replace(/\\\\/g, '\\'));
  // The same folder can be spelled several ways (/var and /private/var on macOS, short 8.3 names
  // on Windows), so compare against each spelling, without letter case.
  const spell = (p) => p.replace(/\\/g, '/').toLowerCase();
  const scratchNames = [scratch, realpathSync(scratch), realpathSync.native(scratch)].map(spell);
  const inside = (p) => scratchNames.some((s) => spell(p).startsWith(s + '/'));
  check(
    'the engine uses only the scratch folders it was given',
    paths.length >= 2 && paths.every(inside) && folders.includes('"isolated":true'),
    paths.join(', ') || 'no "Data folders" line',
  );
  child.stdin.end();
  const stop = await Promise.race([exited, delay(10000).then(() => null)]);
  check('the engine stops when its desktop pipe closes', stop !== null, stop ? `exit ${stop.code ?? stop.signal}` : 'still running after 10 s');
  if (stop === null) child.kill('SIGKILL');
}

/** An updater package and its signature, when the build made them (the release key was set). */
function updaterPackage(file) {
  const signature = file && existsSync(file + '.sig') ? readFileSync(file + '.sig', 'utf8').trim() : null;
  if (!file || !signature) return null;
  const comment = Buffer.from(signature, 'base64').toString('utf8');
  check('the update signature is bound to this version', comment.includes(`version:${version}`), comment.split('\n').find((l) => l.startsWith('trusted comment')) || '');
  return { file, signature };
}

mkdirSync(out, { recursive: true });
const assets = [];
let update = null;
const name = (suffix) => `FLUX-${version}-${label}${suffix}`;

interfaceIsClean();

if (platform.startsWith('macos')) {
  const app = join(bundle, 'macos', 'FLUX Desktop.app');
  check('the app bundle was built', existsSync(app), app);
  const plist = (key) => run('/usr/libexec/PlistBuddy', ['-c', `Print :${key}`, join(app, 'Contents/Info.plist')]).trim();
  check('identifier is the production one', plist('CFBundleIdentifier') === IDENTIFIER, plist('CFBundleIdentifier'));
  check('Info.plist carries this version', plist('CFBundleShortVersionString') === version, plist('CFBundleShortVersionString'));
  check(`minimum macOS is ${MIN_MACOS}`, plist('LSMinimumSystemVersion') === MIN_MACOS, plist('LSMinimumSystemVersion'));
  const arch = run('lipo', ['-archs', join(app, 'Contents/MacOS/flux-desktop')]).trim();
  check('the app is built for this Mac architecture', arch === (platform === 'macos-arm64' ? 'arm64' : 'x86_64'), arch);
  try {
    run('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'pipe' });
    // codesign -dv writes its details to standard error.
    const info = spawnSync('codesign', ['-dv', app], { encoding: 'utf8' }).stderr;
    check('the code signature verifies', true, /Signature=adhoc/.test(info) ? 'ad-hoc (not notarized)' : (info.match(/Authority=[^\n]*/) || [''])[0]);
  } catch (err) {
    check('the code signature verifies', false, String(err.stderr || err.message).trim());
  }
  binaryIsClean(join(app, 'Contents/MacOS/flux-desktop'));
  check('the browser extension is inside the app', existsSync(join(app, 'Contents/Resources/extension/manifest.json')));
  notices(join(app, 'Contents/Resources/THIRD_PARTY_NOTICES.txt'));
  await engineWorks(join(app, 'Contents/MacOS/flux-engine'));

  const dmg = one(join(bundle, 'dmg'), '.dmg', 'the disk image');
  if (dmg) {
    const mount = join(scratch, 'mount');
    mkdirSync(mount);
    try {
      run('hdiutil', ['attach', '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mount, dmg], { stdio: 'pipe' });
      const inside = readdirSync(mount);
      check('the disk image holds the app and an Applications link', inside.includes('FLUX Desktop.app') && inside.includes('Applications'), inside.join(', '));
    } catch (err) {
      check('the disk image mounts', false, String(err.stderr || err.message).trim());
    } finally {
      try { run('hdiutil', ['detach', mount, '-force'], { stdio: 'pipe' }); } catch {}
    }
    assets.push([dmg, name('.dmg')]);
  }
  const tarball = found(join(bundle, 'macos'), '.app.tar.gz')[0];
  update = updaterPackage(tarball);
  if (update) assets.push([tarball, name('.app.tar.gz')], [tarball + '.sig', name('.app.tar.gz.sig')]);
}

if (platform === 'windows-x64') {
  const exe = join(target, 'release', 'flux-desktop.exe');
  check('the app was built', existsSync(exe), exe);
  binaryIsClean(exe);
  notices(join(root, 'desktop/.sidecar/THIRD_PARTY_NOTICES.txt'));
  await engineWorks(join(target, 'release', 'flux-engine.exe'));
  const setup = one(join(bundle, 'nsis'), '-setup.exe', 'the Windows installer');
  if (setup) {
    check('the installer names this version', setup.includes(`_${version}_`), setup.split(/[\\/]/).pop());
    assets.push([setup, name('-setup.exe')]);
    update = updaterPackage(setup);
    if (update) assets.push([setup + '.sig', name('-setup.exe.sig')]);
  }
}

if (platform === 'linux-x64') {
  const deb = one(join(bundle, 'deb'), '.deb', 'the Debian package');
  if (deb) {
    const field = (f) => run('dpkg-deb', ['-f', deb, f]).trim();
    check('the package carries this version', field('Version') === version, field('Version'));
    const unpacked = join(scratch, 'deb');
    run('dpkg-deb', ['-x', deb, unpacked]);
    const bin = join(unpacked, 'usr/bin');
    check('the package holds the app and its engine', existsSync(join(bin, 'flux-desktop')) && existsSync(join(bin, 'flux-engine')), readdirSync(bin).join(', '));
    binaryIsClean(join(bin, 'flux-desktop'));
    const resources = run('dpkg-deb', ['-c', deb]);
    check('the package holds the third-party notices', /THIRD_PARTY_NOTICES\.txt/.test(resources));
    await engineWorks(join(bin, 'flux-engine'));
    assets.push([deb, `flux_${version}_amd64.deb`]);
  }
  const image = one(join(bundle, 'appimage'), '.AppImage', 'the AppImage');
  if (image) {
    check('the AppImage is executable', (statSync(image).mode & 0o111) !== 0);
    assets.push([image, name('.AppImage')]);
    update = updaterPackage(image);
    if (update) assets.push([image + '.sig', name('.AppImage.sig')]);
  }
}

rmSync(scratch, { recursive: true, force: true });
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed for ${platform}; nothing was collected:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
for (const [from, to] of assets) copyFileSync(from, join(out, to));
// What the release job needs for the update manifest (latest.json), without reading the files.
writeFileSync(join(out, 'platform.json'), JSON.stringify({
  platform,
  version,
  sourceCommit: process.env.GITHUB_SHA || null,
  updater: update ? { target: updater, file: assets.find(([from]) => from === update.file)[1], signature: update.signature } : null,
  checks: passed,
}, null, 2));
console.log(`\nAll ${passed.length} checks passed for ${platform}. Collected in release-assets/${platform}:`);
for (const [, to] of assets) console.log('  ' + to);

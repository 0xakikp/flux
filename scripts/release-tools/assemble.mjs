#!/usr/bin/env node
// Puts a release together from what the platform jobs collected (scripts/release-tools/package.mjs):
// checksums, the update manifest and the release notes. A platform whose build or checks failed
// collected nothing, so it is simply absent here, and the notes say so.
//
//   node scripts/release-tools/assemble.mjs <folder with the downloaded artifacts> <output folder>
//
// The Apple silicon Mac build is required: without it there is no release.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const [from, to] = process.argv.slice(2);
if (!from || !to) {
  console.error('Usage: node scripts/release-tools/assemble.mjs <artifacts folder> <output folder>');
  process.exit(2);
}
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const tag = `v${version}`;
const sourceCommit = process.env.GITHUB_SHA;
const repository = process.env.GITHUB_REPOSITORY || '0xakikp/flux';
const download = (file) => `https://github.com/${repository}/releases/download/${tag}/${encodeURIComponent(file)}`;

const PLATFORMS = [
  ['macos-arm64', 'macOS, Apple silicon (M1 and later)'],
  ['macos-x64', 'macOS, Intel'],
  ['windows-x64', 'Windows 10 and 11, x64'],
  ['linux-x64', 'Linux, x86-64'],
  ['extension', 'FLUX Capture for Brave, Chrome and Edge'],
];

mkdirSync(to, { recursive: true });
const collected = new Map();
for (const [platform] of PLATFORMS) {
  const dir = join(from, `flux-${platform}`);
  if (!existsSync(join(dir, 'platform.json'))) continue;
  const info = JSON.parse(readFileSync(join(dir, 'platform.json'), 'utf8'));
  if (info.version !== version) throw new Error(`${platform} was built as ${info.version}, not ${version}`);
  if (sourceCommit && info.sourceCommit !== sourceCommit) {
    throw new Error(`${platform} was built from ${info.sourceCommit}, not ${sourceCommit}`);
  }
  const files = readdirSync(dir).filter((n) => n !== 'platform.json');
  for (const name of files) copyFileSync(join(dir, name), join(to, name));
  collected.set(platform, { ...info, files });
}
if (!collected.has('macos-arm64')) {
  console.error('The Apple silicon Mac build is missing or failed its checks, so there is no release.');
  process.exit(1);
}

// SHA-256 of every file people download (signatures included), in the format `shasum -c` reads.
const assets = readdirSync(to).filter((n) => statSync(join(to, n)).isFile()).sort();
const sums = assets.map((name) => [createHash('sha256').update(readFileSync(join(to, name))).digest('hex'), name]);
writeFileSync(join(to, 'SHA256SUMS.txt'), sums.map(([hash, name]) => `${hash}  ${name}`).join('\n') + '\n');

// The update manifest FLUX reads from releases/latest (desktop/src-tauri/src/updates.rs). Only
// platforms whose package was signed with the release key appear; the others update by hand.
const notesFile = join(root, 'docs/release-notes', `${version}.md`);
const notes = existsSync(notesFile) ? readFileSync(notesFile, 'utf8').trim() : `FLUX ${version}.`;
const signed = [...collected.values()].filter((c) => c.updater);
if (signed.length) {
  const manifest = {
    version,
    notes: notes.split('\n').find((line) => line.trim() && !line.startsWith('#'))?.trim() || `FLUX ${version}`,
    pub_date: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    platforms: Object.fromEntries(signed.map((c) => [c.updater.target, { signature: c.updater.signature, url: download(c.updater.file) }])),
  };
  writeFileSync(join(to, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n');
}

const size = (name) => `${(statSync(join(to, name)).size / 1048576).toFixed(1)} MB`;
const installers = (platform) => (collected.get(platform)?.files || []).filter((n) => !n.endsWith('.sig') && !n.endsWith('.app.tar.gz'));
const source = sourceCommit ? ['', `[Source revision ${sourceCommit.slice(0, 12)}](https://github.com/${repository}/commit/${sourceCommit})`] : [];
const lines = [notes, ...source, '', '## Downloads', '', '| For | File | Size |', '| --- | --- | --- |'];
for (const [platform, what] of PLATFORMS)
  for (const file of installers(platform)) lines.push(`| ${what} | [${file}](${download(file)}) | ${size(file)} |`);
const missing = PLATFORMS.filter(([platform]) => !collected.has(platform)).map(([, what]) => what);
if (missing.length)
  lines.push('', `Not in this release, because its build or its checks failed: ${missing.join('; ')}.`);
const mac = collected.get('macos-arm64');
const signedMac = mac.checks.some((c) => /code signature verifies/.test(c) && !/ad-hoc/.test(c));
lines.push(
  '',
  '## Installing',
  '',
  '**macOS.** Open the disk image and drag FLUX Desktop to Applications. If you used Kelex before, quit it first: FLUX keeps your downloads, settings and logins where Kelex kept them, and you can delete Kelex.app afterwards.',
);
if (!signedMac)
  lines.push(
    '',
    'This build is not notarized by Apple, so macOS stops it the first time: open FLUX Desktop once, then choose **System Settings › Privacy & Security › Open Anyway** and confirm. You need to do this once per version. [`docs/INSTALLING.md`](https://github.com/' + repository + '/blob/' + tag + '/docs/INSTALLING.md) explains why and how to check the download first.',
  );
lines.push(
  '',
  '**Windows and Linux.** These installers were built and checked automatically (the package holds FLUX and its engine, and the engine starts), but FLUX has not been tested in daily use on Windows or Linux. Windows SmartScreen warns about an unsigned installer: choose More info › Run anyway. FLUX needs aria2, FFmpeg and yt-dlp installed on the system; see [`docs/INSTALLING.md`](https://github.com/' + repository + '/blob/' + tag + '/docs/INSTALLING.md).',
  '',
  '**Browser extension.** Unzip FLUX Capture and load the folder from your browser\'s extensions page with developer mode on; FLUX\'s Settings › Browser walks you through pairing.',
  '',
  '## Checksums',
  '',
  'Check a download with `shasum -a 256 -c SHA256SUMS.txt --ignore-missing` (macOS, Linux) or `Get-FileHash <file>` (Windows).',
  '',
  '```',
  ...sums.map(([hash, name]) => `${hash}  ${name}`),
  '```',
);
if (!signed.length)
  lines.push('', 'App updates are manual for this build. Download new versions from GitHub Releases.');
else
  lines.push('', `Update packages are signed with FLUX's release key for ${signed.map((c) => c.platform).join(', ')}; FLUX checks that signature before it installs an update.`);
writeFileSync(join(to, 'RELEASE_NOTES.md'), lines.join('\n') + '\n');

console.log(`FLUX ${version}: ${assets.length} files from ${collected.size} builds${missing.length ? `; missing: ${missing.join('; ')}` : ''}.`);
for (const [hash, name] of sums) console.log(`  ${hash}  ${name}`);

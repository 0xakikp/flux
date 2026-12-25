#!/usr/bin/env node
// FLUX has one version: the "version" of the root package.json. Every other place that records it
// follows, and this script keeps them equal.
//
//   node scripts/version.mjs            check that every file carries the root version
//   node scripts/version.mjs check v3.0.0   ... and that it is the version a release tag names
//   node scripts/version.mjs set 3.0.1  write a new version everywhere (semantic versioning)
//
// The release workflow runs `check <tag>` before it builds anything, so a tag cannot release a
// different version than the code says. backend/test/version.test.mjs checks the same files.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const at = (path) => join(root, path);
const read = (path) => readFileSync(at(path), 'utf8');

// Semantic versioning 2.0.0 (no build metadata: no FLUX file carries it).
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?$/;

// Only the version lines change, so each file keeps its own layout; the result is read back to
// make sure it says what it should.
const VERSION_LINE = /^(\s*"version": ")[^"]*(",?)$/gm;
const json = (path, nth = [0]) => ({ path, get: () => {
  const d = JSON.parse(read(path));
  return d.version === (nth.length > 1 ? d.packages?.['']?.version : d.version) ? d.version : `${d.version} / ${d.packages?.['']?.version}`;
}, put: (v) => {
  let i = -1;
  const text = read(path).replace(VERSION_LINE, (line, start, end) => (nth.includes(++i) ? start + v + end : line));
  writeFileSync(at(path), text);
} });
const lock = (path) => json(path, [0, 1]);
const plain = (path, pattern, make) => ({ path, get: () => read(path).match(pattern)?.[1], put: (v) => {
  const text = read(path);
  if (!pattern.test(text)) throw new Error(`${path}: the version line was not found`);
  writeFileSync(at(path), text.replace(pattern, make(v)));
} });

// A browser extension's "version" takes only numbers (up to four parts); a pre-release keeps its
// full name in "version_name", which browsers show instead.
const numeric = (v) => v.split('-')[0];
const manifest = {
  path: 'extension/manifest.json',
  get: () => {
    const d = JSON.parse(read('extension/manifest.json'));
    return (d.version_name ?? d.version) === d.version || numeric(d.version_name) === d.version ? d.version_name ?? d.version : `${d.version} / ${d.version_name}`;
  },
  put: (v) => {
    let text = read('extension/manifest.json').replace(/^\s*"version_name": "[^"]*",?\n/m, '');
    text = text.replace(/^(\s*)"version": "[^"]*"(,?)$/m, (_, space, comma) =>
      v === numeric(v) ? `${space}"version": "${v}"${comma}` : `${space}"version": "${numeric(v)}",\n${space}"version_name": "${v}"${comma}`);
    writeFileSync(at('extension/manifest.json'), text);
  },
};

const files = [
  json('package.json'),
  lock('package-lock.json'),
  json('backend/package.json'),
  lock('backend/package-lock.json'),
  plain('backend/src/version.ts', /export const engineVersion = '([^']*)';/, (v) => `export const engineVersion = '${v}';`),
  json('frontend/package.json'),
  lock('frontend/package-lock.json'),
  json('desktop/package.json'),
  lock('desktop/package-lock.json'),
  json('desktop/src-tauri/tauri.conf.json'),
  plain('desktop/src-tauri/Cargo.toml', /^\[package\]\nname = "flux-desktop"\nversion = "([^"]*)"/m, (v) => `[package]\nname = "flux-desktop"\nversion = "${v}"`),
  plain('desktop/src-tauri/Cargo.lock', /^name = "flux-desktop"\nversion = "([^"]*)"/m, (v) => `name = "flux-desktop"\nversion = "${v}"`),
  manifest,
];

const [command = 'check', argument] = process.argv.slice(2);
const canonical = JSON.parse(read('package.json')).version;

if (command === 'set') {
  if (!argument || !SEMVER.test(argument)) {
    console.error(`Give a semantic version, such as 3.0.1 or 3.1.0-rc.1 (not ${argument ?? 'nothing'}).`);
    process.exit(2);
  }
  for (const file of files) file.put(argument);
  const missed = files.filter((f) => f.get() !== argument).map((f) => f.path);
  if (missed.length) {
    console.error(`Could not write ${argument} into: ${missed.join(', ')}`);
    process.exit(1);
  }
  console.log(`FLUX is now version ${argument} in ${files.length} files. Run npm test, then commit.`);
} else if (command === 'check') {
  const wrong = files.map((f) => [f.path, f.get()]).filter(([, v]) => v !== canonical);
  if (!SEMVER.test(canonical)) wrong.unshift(['package.json (not a semantic version)', canonical]);
  if (argument !== undefined) {
    const tagged = argument.replace(/^refs\/tags\//, '').replace(/^v/, '');
    if (tagged !== canonical) wrong.push([`the tag ${argument}`, tagged]);
  }
  if (wrong.length) {
    console.error(`FLUX's version is ${canonical} (package.json), but:`);
    for (const [path, v] of wrong) console.error(`  ${path}: ${v ?? 'no version found'}`);
    console.error('Run node scripts/version.mjs set <version> to write one version everywhere.');
    process.exit(1);
  }
  console.log(`FLUX ${canonical}: all ${files.length} files agree${argument ? `, and so does ${argument}` : ''}.`);
} else {
  console.error('Usage: node scripts/version.mjs [check [tag] | set <version>]');
  process.exit(2);
}

#!/usr/bin/env node
// Writes THIRD_PARTY_NOTICES.txt: the licence of every piece of other people's work that a FLUX
// build ships, with its copyright lines. The app bundles the file (tauri.conf.json resources),
// and permissive licences (MIT, BSD, ISC, Apache-2.0, OFL) ask for exactly this.
//
//   node scripts/release-tools/notices.mjs [output file]   (default desktop/.sidecar/THIRD_PARTY_NOTICES.txt)
//
// What a build ships, and where its licences come from:
// - the Node.js runtime inside the engine: Node's own LICENSE, which covers what Node bundles;
// - the engine's npm packages (production dependencies, bundled into the engine);
// - the interface's npm packages and the Geist fonts;
// - the Rust crates compiled into the app for this platform (cargo metadata);
// - the browser extension's fonts.
// aria2, curl, FFmpeg and yt-dlp are not shipped: FLUX runs the copies on the system (or, for
// yt-dlp, the official release it downloads when asked), so their licences travel with them.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const output = process.argv[2] || join(root, 'desktop/.sidecar/THIRD_PARTY_NOTICES.txt');
const strict = process.env.CI === 'true';

const LICENCE_FILE = /^(licen[cs]e|copying|notice|ofl|unlicense)([-._].*)?$/i;
function licenceTexts(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => LICENCE_FILE.test(name) && statSync(join(dir, name)).isFile())
    .sort()
    .map((name) => readFileSync(join(dir, name), 'utf8').replace(/\r\n/g, '\n').trim());
}

// A package that ships no licence file gets the standard text of the licence it declares (with
// its authors as the copyright holders); where it offers a choice, MIT is used.
const STANDARD = ['MIT', 'Apache-2.0', 'BSD-3-Clause', 'MPL-2.0', 'Zlib', 'ISC'];
const standardText = (id) => readFileSync(join(root, 'scripts/release-tools/licences', `${id}.txt`), 'utf8').trim();
function declared(licence, authors) {
  const ids = String(licence || '').split(/\s+(?:OR|AND|WITH)\s+|[()/]/).map((s) => s.trim()).filter(Boolean);
  const id = ids.includes('MIT') ? 'MIT' : ids.find((x) => STANDARD.includes(x));
  if (!id) return [];
  const holders = authors?.length ? `Copyright (c) ${authors.join(', ')}\n\n` : '';
  return [`${id} (the package carries no licence file; its declared licence is ${licence})\n\n${holders}${standardText(id)}`];
}

const entries = []; // { section, name, version, licence, texts }
const missing = [];
function add(section, name, version, licence, dir, texts = licenceTexts(dir), authors = []) {
  if (!texts.length) texts = declared(licence, authors);
  if (!texts.length) missing.push(`${name}@${version} (${licence || 'no licence field'})`);
  entries.push({ section, name, version, licence: licence || 'see text', texts });
}
const npmAuthors = (dir) => {
  try {
    const author = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).author;
    return author ? [typeof author === 'string' ? author : author.name].filter(Boolean) : [];
  } catch {
    return [];
  }
};

// The Node.js runtime: official builds have LICENSE next to bin/ (Unix) or node.exe (Windows).
const nodeDirs = [join(dirname(process.execPath), '..'), dirname(process.execPath)];
const nodeLicence = nodeDirs.map((d) => join(d, 'LICENSE')).find(existsSync);
add('The Node.js runtime inside FLUX Engine', 'Node.js', process.version.slice(1), 'MIT and others (see text)', null,
  nodeLicence ? [readFileSync(nodeLicence, 'utf8').trim()] : []);

// npm packages: every production package in the lock file, read from node_modules.
function npm(dir, section) {
  const lock = JSON.parse(readFileSync(join(root, dir, 'package-lock.json'), 'utf8'));
  for (const [path, info] of Object.entries(lock.packages)) {
    if (!path || info.dev || info.optional && !existsSync(join(root, dir, path))) continue;
    const name = path.split('node_modules/').pop();
    add(section, name, info.version, info.license, join(root, dir, path), undefined, npmAuthors(join(root, dir, path)));
  }
}
npm('backend', 'npm packages inside FLUX Engine');
npm('frontend', 'npm packages in the interface');

add('Fonts', 'Geist and Geist Mono', 'bundled', 'OFL-1.1', join(root, 'frontend/src/fonts'));
if (existsSync(join(root, 'extension/fonts')) && licenceTexts(join(root, 'extension/fonts')).length)
  add('Fonts', 'Geist (FLUX Capture)', 'bundled', 'OFL-1.1', join(root, 'extension/fonts'));

// Rust crates compiled into the app for this platform: the normal (not build or dev) dependency
// graph from the app crate, as cargo resolves it for the host triple.
const triple = execFileSync('rustc', ['-vV'], { encoding: 'utf8' }).match(/host: (\S+)/)[1];
const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--filter-platform', triple], {
  cwd: join(root, 'desktop/src-tauri'), encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
}));
const byId = new Map(metadata.packages.map((p) => [p.id, p]));
const nodes = new Map(metadata.resolve.nodes.map((n) => [n.id, n]));
const shipped = new Set();
const queue = [metadata.resolve.root];
while (queue.length) {
  const id = queue.pop();
  if (shipped.has(id)) continue;
  shipped.add(id);
  for (const dep of nodes.get(id)?.deps ?? [])
    if (dep.dep_kinds.some((k) => k.kind === null)) queue.push(dep.pkg);
}
for (const id of [...shipped].sort()) {
  const crate = byId.get(id);
  if (!crate.source) continue; // FLUX's own crate
  add(`Rust crates in the app (${triple})`, crate.name, crate.version, crate.license || crate.license_file, dirname(crate.manifest_path), undefined, crate.authors);
}

// One copy of each distinct licence text; every package names the text it is under.
const texts = new Map();
const keyOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12);
for (const entry of entries) entry.keys = entry.texts.map((text) => (texts.set(keyOf(text), text), keyOf(text)));

const lines = [
  'FLUX — third-party notices',
  '',
  'FLUX includes the work of the people and projects below, under the licences that follow.',
  `Generated by scripts/release-tools/notices.mjs for ${triple}, Node.js ${process.version}.`,
  '',
];
let section = '';
for (const entry of entries) {
  if (entry.section !== section) lines.push('', `== ${(section = entry.section)} ==`, '');
  lines.push(`${entry.name} ${entry.version} — ${entry.licence}${entry.keys.length ? ` [text ${entry.keys.join(', ')}]` : ''}`);
}
lines.push('', '', '== Licence texts ==');
for (const [key, text] of texts) lines.push('', `---- text ${key} ----`, '', text);
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, lines.join('\n') + '\n');

console.log(`${entries.length} components, ${texts.size} distinct licence texts → ${output}`);
if (missing.length) {
  console.warn(`No licence text for ${missing.length}: ${missing.join(', ')}`);
  // In a release build every component needs its text.
  if (strict) process.exit(1);
}

// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  arrange,
  escapeStep,
  formatKeys,
  groupStep,
  linksIn,
  moveIndex,
  rowsOf,
  shortcutOf,
  shortcutRows,
  transferScore,
  type Entry,
} from '../src/commandModel.ts';
import { matcher } from '../src/match.ts';
import { menuAccelerators } from '../src/menuModel.ts';
import { readLinks } from '../src/newDownloadModel.ts';
import { transferChoices, commandOrder, type ChoiceEnv } from '../src/transferActions.ts';
import type { Job } from '../src/downloads.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the shortcuts FLUX Command shows are the menu bar accelerators', () => {
  const menu = read('../../desktop/src-tauri/src/menu.rs');
  const built = Object.fromEntries(
    [...menu.matchAll(/\b(?:item|check)\(\s*"([a-z-]+)",\s*"[^"]*",\s*Some\("([^"]+)"\)/g)].map((m) => [m[1], m[2]]),
  );
  assert.deepEqual(built, menuAccelerators);
  // The window's own handler (App.tsx) answers the same keys, so they hold without a menu bar.
  const app = read('../src/App.tsx');
  for (const key of ["'k'", "'f'", "'n'", "','", "'1'", "'2'"]) assert.match(app, new RegExp('key === ' + key));
});

test('shortcuts read as each platform writes them, and only where they work', () => {
  assert.equal(formatKeys('CmdOrCtrl+N', true), '⌘N');
  assert.equal(formatKeys('Alt+CmdOrCtrl+R', true), '⌥⌘R');
  assert.equal(formatKeys('CmdOrCtrl+,', false), 'Ctrl+,');
  assert.equal(formatKeys('Alt+CmdOrCtrl+R', false), 'Ctrl+Alt+R');
  const browser = { mac: true, menuBar: false, desktop: false };
  const macApp = { mac: true, menuBar: true, desktop: true };
  const windows = { mac: false, menuBar: false, desktop: true };
  assert.equal(shortcutOf('new', browser), '⌘N');
  // Show in Finder exists only as a menu bar item; Open is handled by the desktop window.
  assert.equal(shortcutOf('reveal', browser), undefined);
  assert.equal(shortcutOf('reveal', windows), undefined);
  assert.equal(shortcutOf('reveal', macApp), '⌥⌘R');
  assert.equal(shortcutOf('open', browser), undefined);
  assert.equal(shortcutOf('open', windows), 'Ctrl+O');
  assert.equal(shortcutOf('pause-all', macApp), undefined);
  const list = shortcutRows(browser);
  assert.ok(!list.some((r) => r.label.includes('Finder')));
  assert.equal(list.find((r) => r.id === 'keys-new')?.command, 'new');
  assert.equal(list.find((r) => r.id === 'keys-command')?.command, undefined);
  assert.deepEqual([...new Set(list.map((r) => r.section))], ['FLUX', 'Queue', 'FLUX Command']);
});

const e = (id: string, group: string, label: string, order: number, extra: Partial<Entry> = {}): Entry => ({ id, group, label, order, ...extra });
const entries: Entry[] = [
  e('new', 'Actions', 'New download', 0, { keywords: 'add link url' }),
  e('pause-all', 'Actions', 'Pause all', 1),
  e('go-downloads', 'Go to', 'Downloads', 2),
  e('go-studio', 'Go to', 'Media Studio', 3),
  e('theme-light', 'Appearance', 'Theme: Light', 4),
  e('theme-obsidian', 'Appearance', 'Theme: Obsidian', 5),
  e('section-speed', 'Settings', 'Speed', 6, { keywords: 'settings speed limit bandwidth' }),
  e('selection-pause', 'Selection', 'Pause', 0),
  e('job-1', 'Transfers', 'light-novel.pdf', 0, { score: 3 }),
];

test('a query ranks inside each group and puts the group with the best match first', () => {
  const found = arrange(entries, 'light');
  assert.deepEqual(found.map((s) => s.name), ['Transfers', 'Appearance']);
  assert.deepEqual(found[1].items.map((x) => x.id), ['theme-light']);
  // Ties keep the fixed order: Selection before Actions.
  const pause = arrange(entries.filter((x) => !x.score), 'pause');
  assert.deepEqual(pause.map((s) => s.name), ['Selection', 'Actions']);
  // A keyword match counts half of a label match.
  const limit = arrange(entries.filter((x) => !x.score), 'limit');
  assert.deepEqual(limit.map((s) => s.items[0].id), ['section-speed']);
  // With nothing typed, the groups keep their order; a workspace's own group can lead.
  assert.deepEqual(arrange(entries.filter((x) => !x.score), '').map((s) => s.name), ['Selection', 'Actions', 'Go to', 'Settings', 'Appearance']);
  assert.equal(arrange(entries.filter((x) => !x.score), '', { lead: ['Settings'] })[0].name, 'Settings');
});

test('groups are capped with a "Show all" row; a scope shows one group whole', () => {
  const many = Array.from({ length: 12 }, (_, i) => e('job-' + i, 'Transfers', 'report-' + i + '.pdf', i, { score: 1 }));
  const many2 = Array.from({ length: 8 }, (_, i) => e('go-' + i, 'Go to', 'Place ' + i, i));
  const sections = arrange([...many, ...many2], '');
  const transfers = sections.find((s) => s.name === 'Transfers')!;
  assert.equal(transfers.items.length, 6);
  assert.equal(transfers.total, 12);
  assert.equal(sections.find((s) => s.name === 'Go to')!.items.length, 5);
  const rows = rowsOf(sections);
  assert.equal(rows.filter((r) => r.kind === 'more').length, 2);
  // Go to comes before Transfers when nothing is typed; each capped group ends with its row.
  assert.deepEqual(rows[5], { kind: 'more', group: 'Go to', total: 8, id: 'more:Go to' });
  assert.deepEqual(rows.at(-1), { kind: 'more', group: 'Transfers', total: 12, id: 'more:Transfers' });
  const scoped = arrange([...many, ...many2], '', { scope: 'Transfers' });
  assert.deepEqual(scoped.map((s) => [s.name, s.items.length]), [['Transfers', 12]]);
  assert.equal(arrange([...many, ...many2], '', { whole: true }).find((s) => s.name === 'Go to')!.items.length, 8);
});

test('the keys move through the results', () => {
  assert.equal(moveIndex('ArrowDown', 4, 5), 0);
  assert.equal(moveIndex('ArrowUp', 0, 5), 4);
  assert.equal(moveIndex('PageDown', 1, 20, 8), 9);
  assert.equal(moveIndex('PageDown', 15, 20, 8), 19);
  assert.equal(moveIndex('PageUp', 3, 20, 8), 0);
  assert.equal(moveIndex('Home', 7, 20), 0);
  assert.equal(moveIndex('End', 2, 20), 19);
  assert.equal(moveIndex('ArrowDown', 0, 0), undefined);
  assert.equal(moveIndex('a', 0, 3), undefined);
  const rows = rowsOf(arrange(entries.filter((x) => !x.score), ''));
  // Selection(1) · Actions(2) · Go to(2) · Settings(1) · Appearance(2)
  assert.equal(groupStep(rows, 0, false), 1);
  assert.equal(groupStep(rows, 2, false), 3);
  assert.equal(groupStep(rows, 7, false), 0);
  assert.equal(groupStep(rows, 0, true), 6);
  assert.deepEqual([escapeStep('x', 'Transfers'), escapeStep('', 'Transfers'), escapeStep('', undefined)], ['clear', 'leave', 'close']);
});

test('transfers are found by name, then status, then address', () => {
  const score = matcher('paused');
  assert.ok(
    transferScore({ filename: 'paused-report.pdf', url: 'https://example.test/a', status: 'Downloading' }, score) >
      transferScore({ filename: 'report.pdf', url: 'https://example.test/a', status: 'Paused' }, score),
  );
  const host = matcher('example');
  assert.equal(transferScore({ filename: 'report.pdf', url: 'https://example.test/a', status: 'Completed' }, host), 1);
  assert.equal(transferScore({ filename: 'example.pdf', url: 'https://other.test/', status: 'Completed' }, host), 3);
});

test('only a link, or several, offers Add as a download', () => {
  assert.equal(linksIn('https://example.test/file.zip', readLinks), 1);
  assert.equal(linksIn('magnet:?xt=urn:btih:abc https://example.test/b.iso', readLinks), 2);
  assert.equal(linksIn('example.test/file.zip', readLinks), 0);
  assert.equal(linksIn('https://example.test/a notalink', readLinks), 0);
  assert.equal(linksIn('theme', readLinks), 0);
});

const job = (over: Partial<Job>): Job =>
  ({ id: 'a', filename: 'report.pdf', url: 'https://example.test/report.pdf', type: 'http', status: 'completed', progress: 100, size: 1, downloaded: 1, speed: 0, connections: 0, eta: '', createdAt: '', category: 'Documents', outputPath: '/dl/report.pdf', ...over }) as Job;
const env: ChoiceEnv = { desktop: true, mac: true, kind: (j) => (/\.(mp4|mp3)$/.test(j.filename) ? (j.filename.endsWith('.mp3') ? 'Audio' : 'Videos') : 'Files') };
const ids = (j: Job, targets: Job[] = [j], over: Partial<ChoiceEnv> = {}) => transferChoices(j, targets, { ...env, ...over }).map((c) => c.id);

test('a transfer offers the actions that apply to it, as its context menu does', () => {
  assert.deepEqual(ids(job({})), ['open', 'reveal', 'activity', 'details', 'review', 'again', 'copy-link', 'copy-path', 'copy-log', 'remove']);
  // Outside the desktop app nothing opens or shows a file.
  assert.ok(!ids(job({}), undefined, { desktop: false }).some((id) => id === 'open' || id === 'reveal'));
  // Programs are shown in their folder, never opened.
  assert.deepEqual(ids(job({ outputPath: '/dl/setup.pkg', filename: 'setup.pkg' })).slice(0, 2), ['reveal', 'activity']);
  assert.equal(transferChoices(job({}), [job({})], { ...env, mac: false })[1].label, 'Show in folder');
  const moving = ids(job({ status: 'downloading', outputPath: undefined }));
  assert.ok(moving.includes('pause') && !moving.includes('again') && !moving.includes('open'));
  const failed = ids(job({ status: 'error', error: 'HTTP 404', outputPath: undefined }));
  assert.ok(failed.includes('retry') && failed.includes('copy-error'));
  assert.ok(ids(job({ status: 'queued' })).includes('next'));
  assert.ok(ids(job({ type: 'magnet', status: 'seeding', filename: 'linux.iso' })).includes('limits'));
  assert.ok(ids(job({ filename: 'clip.mp4', outputPath: '/dl/clip.mp4' })).includes('studio'));
  const convert = ids(job({ type: 'convert', status: 'converting', outputPath: undefined }));
  assert.ok(!convert.includes('pause') && !convert.includes('again') && !convert.includes('remove'));
});

test('several selected transfers offer only what applies to a selection, with counts', () => {
  const a = job({ id: 'a', status: 'downloading' });
  const b = job({ id: 'b', status: 'downloading' });
  const c = job({ id: 'c', status: 'paused' });
  const d = job({ id: 'd', type: 'convert', status: 'converting' });
  const choices = transferChoices(a, [a, b, c, d], env);
  assert.deepEqual(choices.map((x) => x.label), ['Pause (2)', 'Resume (1)', 'Copy source links', 'Remove selected…']);
  assert.ok(choices.find((x) => x.id === 'pause')!.bulk);
  assert.deepEqual(choices.find((x) => x.id === 'remove')!.targets.map((j) => j.id), ['a', 'b', 'c']);
  // FLUX Command orders every choice.
  for (const choice of [...transferChoices(job({}), [job({})], env), ...choices]) assert.ok(commandOrder.includes(choice.id), choice.id);
});

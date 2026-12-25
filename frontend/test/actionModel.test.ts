// Run with: node --test frontend/test/*.test.ts
// One list of transfer actions for Flow rows, Table rows, the inspector, the row menu and the menu
// bar: the same labels, order, enabled states and keys everywhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  actionEnabled,
  actionGroup,
  actionLabel,
  actionOrder,
  actionShortcut,
  rowActions,
  transferActions,
  type TransferFacts,
} from '../src/actionModel.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const mac = { desktop: true, mac: true };
const windows = { desktop: true, mac: false };
const web = { desktop: false, mac: true };
const job = (facts: Partial<TransferFacts>): TransferFacts => ({
  status: 'downloading',
  type: 'http',
  url: 'https://example.com/file.zip',
  outputPath: undefined,
  media: false,
  ...facts,
});
const finishedVideo = job({ status: 'completed', outputPath: '/x/clip.mp4', media: true });

test('each state offers its actions in the one order', () => {
  assert.deepEqual(transferActions(job({}), mac), ['pause', 'copy-link', 'remove']);
  assert.deepEqual(transferActions(job({ status: 'queued' }), mac), ['pause', 'copy-link', 'remove']);
  assert.deepEqual(transferActions(job({ status: 'paused' }), mac), ['resume', 'copy-link', 'remove']);
  assert.deepEqual(transferActions(job({ status: 'error' }), mac), ['retry', 'copy-link', 'remove']);
  assert.deepEqual(transferActions(finishedVideo, mac), ['open', 'reveal', 'copy-link', 'again', 'studio', 'remove']);
  // A program is never opened from FLUX, only shown in its folder.
  assert.deepEqual(transferActions(job({ status: 'completed', outputPath: '/x/setup.dmg' }), mac), ['reveal', 'copy-link', 'again', 'remove']);
  // Only the desktop app opens files or shows them in their folder.
  assert.deepEqual(transferActions(finishedVideo, web), ['copy-link', 'again', 'studio', 'remove']);
  // A Media Studio export has no state action of its own and is not downloaded again.
  assert.deepEqual(transferActions(job({ type: 'convert', status: 'converting', url: '/x/in.mov' }), mac), ['remove']);
  // An imported torrent has no link to copy.
  assert.deepEqual(transferActions(job({ type: 'torrent', url: '/x/a.torrent' }), mac), ['pause', 'remove']);
  for (const each of [job({}), finishedVideo, job({ status: 'error' }), job({ status: 'paused', type: 'magnet', url: 'magnet:?xt=1' })]) {
    const list = transferActions(each, mac);
    assert.deepEqual(list, actionOrder.filter((id) => list.includes(id)));
    assert.equal(list.at(-1), 'remove');
  }
});

test('rows show the primary group, in the same order as the menu and the inspector', () => {
  assert.deepEqual(rowActions(finishedVideo, mac), ['open', 'reveal']);
  assert.deepEqual(rowActions(job({ status: 'error' }), mac), ['retry']);
  assert.deepEqual(rowActions(job({}), web), ['pause']);
  for (const id of actionOrder) assert.ok(['primary', 'secondary', 'danger'].includes(actionGroup[id]));
  // Groups follow each other in the order: primary, then secondary, then Remove.
  const rank = { primary: 0, secondary: 1, danger: 2 };
  const ranks = actionOrder.map((id) => rank[actionGroup[id]]);
  assert.deepEqual(ranks, [...ranks].sort());
});

test('labels and keys follow the platform', () => {
  assert.equal(actionLabel('reveal', mac), 'Show in Finder');
  assert.equal(actionLabel('reveal', windows), 'Show in folder');
  assert.equal(actionLabel('remove', mac), 'Remove…');
  assert.equal(actionLabel('studio', mac), 'Open in Media Studio');
  assert.equal(actionShortcut('pause', mac), 'Space');
  assert.equal(actionShortcut('open', mac), '⌘O');
  assert.equal(actionShortcut('open', windows), 'Ctrl+O');
  assert.equal(actionShortcut('open', web), undefined);
  assert.equal(actionShortcut('reveal', windows), undefined);
  assert.equal(actionShortcut('remove', mac), '⌘⌫');
  assert.equal(actionShortcut('copy-link', mac), undefined);
});

test('enabled states: a busy row waits, a conversion cannot be removed', () => {
  assert.equal(actionEnabled('pause', { status: 'downloading' }, true), false);
  assert.equal(actionEnabled('pause', { status: 'downloading' }), true);
  assert.equal(actionEnabled('remove', { status: 'converting' }), false);
  assert.equal(actionEnabled('remove', { status: 'completed' }), true);
  assert.equal(actionEnabled('open', { status: 'completed' }, true), true);
});

test('the menu bar says and keys what the model says', () => {
  const menu = read('../../desktop/src-tauri/src/menu.rs');
  const item = (id: string) => new RegExp('item\\("' + id + '", "([^"]+)", Some\\("([^"]+)"\\)\\)').exec(menu);
  const open = item('open');
  const reveal = item('reveal');
  assert.ok(open && reveal);
  assert.equal(open[1], actionLabel('open', mac));
  assert.equal(reveal[1], actionLabel('reveal', mac));
  const keys = (accelerator: string) =>
    accelerator.replace('Alt+', '⌥').replace('CmdOrCtrl+', '⌘').replace('Shift+', '⇧');
  assert.equal(keys(open[2]), actionShortcut('open', mac));
  assert.equal(keys(reveal[2]), actionShortcut('reveal', mac));
});

test('rows, the inspector, the menu and FLUX Command take their actions from the model', () => {
  for (const file of ['Flow.tsx', 'QueueRow.tsx', 'Inspector.tsx', 'App.tsx', 'commands.tsx', 'CommandPalette.tsx']) {
    const source = read('../src/' + file);
    for (const label of ['Show in folder', 'Show in Finder', 'Copy source link', 'Copy link', 'Download again', 'Open in Media Studio', 'Remove…', 'Remove'])
      for (const spelled of ["'" + label + "'", '>' + label + '<', '"' + label + '"'])
        assert.ok(!source.includes(spelled), file + ' spells out ' + spelled);
  }
  // The keys the model advertises are handled: Space and ⌘⌫ on a focused row, ⌘O on the app.
  const app = read('../src/App.tsx');
  assert.match(app, /event\.key === ' ' && plain/);
  assert.match(app, /event\.key\.toLowerCase\(\) === 'o'/);
  assert.match(app, /\(event\.metaKey \|\| event\.ctrlKey\) &&\s*\(event\.key === 'Backspace' \|\| event\.key === 'Delete'\)/);
});

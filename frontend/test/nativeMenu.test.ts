// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { menuItems, menuState, type MenuFacts } from '../src/menuModel.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the menu bar sends exactly the ids the app handles', () => {
  const menu = read('../../desktop/src-tauri/src/menu.rs');
  const built = [...menu.matchAll(/\b(?:item|check)\(\s*"([a-z-]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...built].sort(), [...menuItems].sort());
  // Themes and densities in the menu are the ones the app has.
  const themes = [...read('../src/theme.ts').matchAll(/\{ id: '([a-z]+)'/g)].map((m) => 'theme-' + m[1]);
  const densities = [...read('../src/layout-model.ts').matchAll(/^ {2}([a-z]+): \{ rowHeight/gm)].map((m) => 'density-' + m[1]);
  assert.deepEqual(menuItems.filter((id) => id.startsWith('theme-')), themes);
  assert.deepEqual(menuItems.filter((id) => id.startsWith('density-')), densities);
  // Every other id is a FLUX Command entry, or one of the few the menu handles itself.
  const commands = read('../src/commands.tsx');
  const own = new Set(['open', 'reveal', 'select-all', 'command']);
  for (const id of menuItems.filter((id) => !/^(theme|density)-/.test(id) && !own.has(id)))
    assert.match(commands, new RegExp("id: '" + id + "'"), id);
});

const facts: MenuFacts = {
  blocked: false,
  workspace: 'Downloads',
  theme: 'graphite',
  density: 'balanced',
  presentation: 'table',
  graphs: true,
  pane: false,
  transfers: 3,
  pausable: true,
  resumable: false,
  failed: 0,
  open: true,
  reveal: true,
};

test('items that would do nothing are disabled', () => {
  const { enabled } = menuState(facts);
  assert.equal(enabled['pause-all'], true);
  assert.equal(enabled['resume-all'], false);
  assert.equal(enabled['retry-failed'], false);
  assert.equal(enabled.open, true);
  assert.equal(menuState({ ...facts, open: false }).enabled.open, false);
  assert.equal(menuState({ ...facts, transfers: 0 }).enabled.select, false);
  // With a dialog open only text editing applies.
  const blocked = menuState({ ...facts, blocked: true }).enabled;
  assert.deepEqual(Object.keys(blocked).filter((id) => blocked[id]), ['select-all']);
});

test('checks follow the workspace, the theme, the density, the presentation and the panes', () => {
  const { checked } = menuState(facts);
  assert.equal(checked['go-downloads'], true);
  assert.equal(checked['go-studio'], false);
  assert.equal(checked['theme-graphite'], true);
  assert.equal(checked['theme-light'], false);
  assert.equal(checked['density-balanced'], true);
  assert.equal(checked.graphs, true);
  assert.equal(checked.pane, false);
  assert.equal(checked['presentation-table'], true);
  assert.equal(checked['presentation-flow'], false);
  const flow = menuState({ ...facts, presentation: 'flow' }).checked;
  assert.deepEqual([flow['presentation-flow'], flow['presentation-table']], [true, false]);
  const custom = menuState({ ...facts, density: 'custom' }).checked;
  assert.equal(Object.keys(custom).some((id) => id.startsWith('density-') && custom[id]), false);
});

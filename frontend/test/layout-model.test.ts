// Run with: node --test frontend/test/*.test.ts (Node 22.18+ strips TypeScript types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  defaults,
  densities,
  densityOf,
  legacyStorageKey,
  loadLayout,
  migrateV2,
  moveColumn,
  renamedStorageKey,
  reviewPrefix,
  storageKey,
  v2Defaults,
  v2StorageKey,
} from '../src/layout-model.ts';

const store = (entries: Record<string, unknown>) => (key: string) =>
  key in entries ? (typeof entries[key] === 'string' ? (entries[key] as string) : JSON.stringify(entries[key])) : null;

test('fresh install gets balanced density and the new column set', () => {
  const layout = loadLayout(store({}));
  assert.equal(layout.rowHeight, densities.balanced.rowHeight);
  assert.equal(layout.listFont, densities.balanced.listFont);
  assert.equal(densityOf(layout), 'balanced');
  assert.deepEqual(layout.columns, ['name', 'received', 'progress', 'status', 'speed', 'eta']);
  assert.equal(layout.thumbnails, false);
});

test('v1 values left at their shipped defaults move to the new defaults', () => {
  const layout = loadLayout(
    store({
      [legacyStorageKey]: {
        rowHeight: 45,
        listFont: 12.5,
        thumbnails: true,
        chartHeight: 114,
        columns: ['name', 'status', 'received', 'progress', 'speed'],
        columnWeights: { name: 0.35, status: 0.16, received: 0.17, progress: 0.17, speed: 0.15, actions: 0 },
        graphsOpen: true,
        hiddenCharts: ['history'],
        paneOpen: false,
        showTor: false,
      },
    }),
  );
  assert.equal(layout.rowHeight, defaults.rowHeight);
  assert.equal(layout.thumbnails, false);
  assert.equal(layout.chartHeight, defaults.chartHeight);
  assert.deepEqual(layout.columns, defaults.columns);
  assert.deepEqual(layout.columnWeights, defaults.columnWeights);
  // Choices that were never about density carry over untouched.
  assert.equal(layout.graphsOpen, true);
  assert.deepEqual(layout.hiddenCharts, ['history']);
  assert.equal(layout.paneOpen, false);
  assert.equal(layout.showTor, false);
});

test('customized v1 row size, font, thumbnails, columns and widths are preserved', () => {
  const weights = { name: 0.5, status: 0.1, received: 0.15, progress: 0.15, speed: 0.1, actions: 0 };
  const layout = loadLayout(
    store({
      [legacyStorageKey]: {
        rowHeight: 58,
        listFont: 14,
        thumbnails: false,
        chartHeight: 180,
        columns: ['name', 'speed', 'progress', 'status', 'received'],
        columnWeights: weights,
        hiddenColumns: ['speed', 'name'],
        padding: 24,
      },
    }),
  );
  assert.equal(layout.rowHeight, 58);
  assert.equal(layout.listFont, 14);
  assert.equal(densityOf(layout), 'custom');
  assert.equal(layout.chartHeight, 180);
  assert.equal(layout.padding, 24);
  // The user's order is kept and the new column is appended.
  assert.deepEqual(layout.columns, ['name', 'speed', 'progress', 'status', 'received', 'eta']);
  assert.equal(layout.columnWeights.name, 0.5);
  assert.equal(layout.columnWeights.eta, defaults.columnWeights.eta);
  // The name column can never be hidden.
  assert.deepEqual(layout.hiddenColumns, ['speed']);
});

test('v1 thumbnails explicitly turned off stay off; customized row heights above the new range are clamped', () => {
  const layout = loadLayout(store({ [legacyStorageKey]: { thumbnails: false, rowHeight: 90 } }));
  assert.equal(layout.thumbnails, false);
  assert.equal(layout.rowHeight, 74);
});

test('v2 is preferred over v1 when both exist', () => {
  const layout = loadLayout(
    store({ [v2StorageKey]: { rowHeight: 30, listFont: 12.5 }, [legacyStorageKey]: { rowHeight: 60 } }),
  );
  // v2's compact pair is the person's choice and stays exactly as it was.
  assert.equal(layout.rowHeight, 30);
  assert.equal(layout.listFont, 12.5);
});

test('corrupt or hostile stored values fall back safely', () => {
  for (const raw of ['not json', '[]', 'null', '42', JSON.stringify({ rowHeight: 'big', columns: 'x' })]) {
    const layout = loadLayout(store({ [storageKey]: raw }));
    assert.equal(layout.rowHeight, defaults.rowHeight);
    assert.deepEqual(layout.columns, defaults.columns);
  }
  const layout = loadLayout(
    store({ [storageKey]: { columns: ['name', '__proto__', 'eta', 'eta'], columnWeights: { name: -4 } } }),
  );
  assert.deepEqual(layout.columns, ['name', 'eta', 'received', 'progress', 'status', 'speed']);
  assert.equal(layout.columnWeights.name, 0);
});

test('pre-v1 column shares and collapsed pane are honoured', () => {
  const layout = loadLayout(
    store({ 'kelex.activityPane': 'collapsed', 'kelex.queue.columns.v1': [0.4, 0.15, 0.15, 0.15, 0.15] }),
  );
  assert.equal(layout.paneOpen, false);
  assert.equal(layout.columnWeights.name, 0.4);
  assert.equal(layout.columnWeights.eta, defaults.columnWeights.eta);
});

test('layouts saved before the FLUX rename are read, and the FLUX key wins', () => {
  assert.equal(storageKey, 'flux.workspace.v3');
  assert.equal(v2StorageKey, 'flux.workspace.v2');
  assert.equal(renamedStorageKey, 'kelex.workspace.v2');
  assert.equal(legacyStorageKey, 'kelex.workspace.v1');
  const renamed = loadLayout(store({ [renamedStorageKey]: { rowHeight: 46, listFont: 13.5 } }));
  assert.equal(renamed.rowHeight, 46);
  assert.equal(renamed.listFont, 13.5);
  const both = loadLayout(
    store({
      [v2StorageKey]: { rowHeight: 30, listFont: 12.5 },
      [renamedStorageKey]: { rowHeight: 46, listFont: 13.5 },
      [legacyStorageKey]: { rowHeight: 60 },
    }),
  );
  assert.equal(both.rowHeight, 30);
  const corruptCurrent = loadLayout(
    store({ [v2StorageKey]: 'not json', [renamedStorageKey]: { rowHeight: 46, listFont: 13.5 } }),
  );
  assert.equal(corruptCurrent.rowHeight, 46);
  // A v3 layout wins over every older one.
  const current = loadLayout(
    store({ [storageKey]: { rowHeight: 50, presentation: 'flow' }, [v2StorageKey]: { rowHeight: 30, listFont: 12.5 } }),
  );
  assert.equal(current.rowHeight, 50);
  assert.equal(current.presentation, 'flow');
});

// A v2 layout as the last release before Direction D wrote it: every field customized.
const customizedV2 = {
  version: 2,
  charts: ['storage', 'network', 'overview', 'history'],
  columns: ['name', 'status', 'progress', 'received', 'speed', 'eta'],
  hiddenCharts: ['history'],
  hiddenColumns: ['eta'],
  chartWeights: { network: 0.4, overview: 0.2, history: 0.2, storage: 0.2 },
  columnWeights: { name: 0.5, received: 0.1, progress: 0.15, status: 0.1, speed: 0.1, eta: 0.05, actions: 0 },
  chartHeight: 150,
  graphsOpen: true,
  rowHeight: 42,
  listFont: 14,
  thumbnails: true,
  stackMetrics: false,
  fullWidth: true,
  padding: 30,
  paneHeight: 240,
  speedWidth: 40,
  studioShare: 0.55,
  paneOpen: true,
  showTor: false,
  showFolder: false,
  showDisk: true,
};

test('a fresh install opens in Flow, with the inspector on the right and the sidebar shown', () => {
  const layout = loadLayout(store({}));
  assert.equal(layout.version, 3);
  assert.equal(layout.presentation, 'flow');
  assert.equal(layout.inspectorDock, 'right');
  assert.equal(layout.sidebarCollapsed, false);
  assert.equal(layout.sidebarHidden, false);
  assert.deepEqual(layout.foldedGroups, []);
  assert.equal(layout.paneOpen, true);
  assert.equal(layout.studioShare, 0);
});

test('an upgrade from v2 opens in Table, with the inspector where the activity pane was, and keeps every customization', () => {
  const layout = loadLayout(store({ [v2StorageKey]: customizedV2 }));
  assert.equal(layout.version, 3);
  assert.equal(layout.presentation, 'table');
  assert.equal(layout.inspectorDock, 'bottom');
  assert.equal(layout.sidebarHidden, false);
  for (const [key, value] of Object.entries(customizedV2)) if (key !== 'version') assert.deepEqual(layout[key as keyof typeof layout], value, key);
  assert.equal(densityOf(layout), 'custom');
  // A closed activity pane stays closed.
  assert.equal(loadLayout(store({ [v2StorageKey]: { ...customizedV2, paneOpen: false } })).paneOpen, false);
  // migrateV2 itself only adds the presentation and the dock to a customized layout.
  assert.deepEqual(migrateV2(customizedV2), { ...customizedV2, version: 3, presentation: 'table', inspectorDock: 'bottom' });
});

test('v2 values still at their shipped defaults take the new ones; anything else stays', () => {
  const untouched = loadLayout(
    store({ [v2StorageKey]: { version: 2, rowHeight: v2Defaults.rowHeight, listFont: v2Defaults.listFont, studioShare: v2Defaults.studioShare } }),
  );
  assert.equal(untouched.rowHeight, densities.balanced.rowHeight);
  assert.equal(untouched.listFont, densities.balanced.listFont);
  assert.equal(densityOf(untouched), 'balanced');
  assert.equal(untouched.studioShare, 0);
  assert.equal(untouched.presentation, 'table');
  // Only the pair is a default: the same row height with a chosen text size is kept.
  const chosenFont = loadLayout(store({ [v2StorageKey]: { rowHeight: 38, listFont: 14 } }));
  assert.equal(chosenFont.rowHeight, 38);
  assert.equal(chosenFont.listFont, 14);
  // v2's other density presets were chosen, so they stay as they were.
  const relaxed = loadLayout(store({ [v2StorageKey]: { rowHeight: 46, listFont: 13.5 } }));
  assert.equal(relaxed.rowHeight, 46);
  assert.equal(relaxed.listFont, 13.5);
});

test('upgrades from v1 and from before v1 also open in Table', () => {
  const v1 = loadLayout(store({ [legacyStorageKey]: { rowHeight: 58, listFont: 14, paneOpen: true } }));
  assert.equal(v1.presentation, 'table');
  assert.equal(v1.inspectorDock, 'bottom');
  assert.equal(v1.rowHeight, 58);
  // v1's shipped density moves to v3's default through v2's.
  const v1Defaulted = loadLayout(store({ [legacyStorageKey]: { rowHeight: 45, listFont: 12.5 } }));
  assert.equal(densityOf(v1Defaulted), 'balanced');
  const older = loadLayout(store({ 'kelex.activityPane': 'collapsed' }));
  assert.equal(older.presentation, 'table');
  assert.equal(older.paneOpen, false);
});

test('Direction D review settings are the starting values of a first v3 layout, and are only read', () => {
  const entries: Record<string, unknown> = {
    [v2StorageKey]: customizedV2,
    // Review builds stored each value as JSON.
    [reviewPrefix + 'presentation']: JSON.stringify('flow'),
    [reviewPrefix + 'dock']: JSON.stringify('collapsed'),
    [reviewPrefix + 'sidebar']: true,
    [reviewPrefix + 'sideHidden']: false,
    [reviewPrefix + 'folded']: ['finished', 'bogus', 'next'],
  };
  const read = store(entries);
  const asked: string[] = [];
  const layout = loadLayout((key) => {
    asked.push(key);
    return read(key);
  });
  assert.equal(layout.presentation, 'flow');
  assert.equal(layout.inspectorDock, 'collapsed');
  assert.equal(layout.sidebarCollapsed, true);
  assert.equal(layout.sidebarHidden, false);
  assert.deepEqual(layout.foldedGroups, ['finished', 'next']);
  // The v2 customizations still carry over beside them.
  assert.equal(layout.rowHeight, 42);
  assert.deepEqual(layout.columns, customizedV2.columns);
  assert.ok(asked.includes(reviewPrefix + 'dock'));
  // Invalid review values are ignored, and a fresh install with them still starts from them.
  const fresh = loadLayout(store({ [reviewPrefix + 'presentation']: JSON.stringify('table'), [reviewPrefix + 'dock']: JSON.stringify('sideways'), [reviewPrefix + 'sidebar']: 'not json' }));
  assert.equal(fresh.presentation, 'table');
  assert.equal(fresh.inspectorDock, 'right');
  assert.equal(fresh.sidebarCollapsed, false);
  // Once a v3 layout exists, review settings no longer apply: the person's later choice wins.
  const later = loadLayout(store({ [storageKey]: { presentation: 'table' }, [reviewPrefix + 'presentation']: JSON.stringify('flow') }));
  assert.equal(later.presentation, 'table');
});

test('the presentation, dock, sidebar and folded groups are remembered and validated', () => {
  const saved = { ...defaults, presentation: 'table', inspectorDock: 'collapsed', sidebarCollapsed: true, sidebarHidden: true, foldedGroups: ['finished'] };
  const layout = loadLayout(store({ [storageKey]: saved }));
  assert.equal(layout.presentation, 'table');
  assert.equal(layout.inspectorDock, 'collapsed');
  assert.equal(layout.sidebarCollapsed, true);
  assert.equal(layout.sidebarHidden, true);
  assert.deepEqual(layout.foldedGroups, ['finished']);
  const hostile = loadLayout(
    store({ [storageKey]: { presentation: 'grid', inspectorDock: 7, sidebarHidden: 'yes', foldedGroups: 'finished' } }),
  );
  assert.equal(hostile.presentation, 'flow');
  assert.equal(hostile.inspectorDock, 'right');
  assert.equal(hostile.sidebarHidden, false);
  assert.deepEqual(hostile.foldedGroups, []);
});

test('a column moves next to its target and hidden columns keep their places', () => {
  const order = defaults.columns;
  assert.deepEqual(moveColumn(order, 'eta', 'received', false), ['name', 'eta', 'received', 'progress', 'status', 'speed']);
  assert.deepEqual(moveColumn(order, 'name', 'progress', true), ['received', 'progress', 'name', 'status', 'speed', 'eta']);
  // With Progress hidden, moving Status left past Size leaves Progress where it was.
  assert.deepEqual(moveColumn(order, 'status', 'received', false), ['name', 'status', 'received', 'progress', 'speed', 'eta']);
  assert.equal(moveColumn(order, 'speed', 'speed', true), order);
});

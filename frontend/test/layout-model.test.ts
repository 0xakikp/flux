// Run with: node --test frontend/test/*.test.ts (Node 22.18+ strips TypeScript types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  defaults,
  densities,
  densityOf,
  legacyStorageKey,
  loadLayout,
  moveColumn,
  renamedStorageKey,
  storageKey,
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
    store({ [storageKey]: { rowHeight: 30, listFont: 12.5 }, [legacyStorageKey]: { rowHeight: 60 } }),
  );
  assert.equal(densityOf(layout), 'compact');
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
  assert.equal(storageKey, 'flux.workspace.v2');
  assert.equal(renamedStorageKey, 'kelex.workspace.v2');
  assert.equal(legacyStorageKey, 'kelex.workspace.v1');
  const renamed = loadLayout(store({ [renamedStorageKey]: { rowHeight: 46, listFont: 13.5 } }));
  assert.equal(densityOf(renamed), 'relaxed');
  const both = loadLayout(
    store({
      [storageKey]: { rowHeight: 30, listFont: 12.5 },
      [renamedStorageKey]: { rowHeight: 46, listFont: 13.5 },
      [legacyStorageKey]: { rowHeight: 60 },
    }),
  );
  assert.equal(densityOf(both), 'compact');
  const corruptCurrent = loadLayout(
    store({ [storageKey]: 'not json', [renamedStorageKey]: { rowHeight: 46, listFont: 13.5 } }),
  );
  assert.equal(densityOf(corruptCurrent), 'relaxed');
});

test('a column moves next to its target and hidden columns keep their places', () => {
  const order = defaults.columns;
  assert.deepEqual(moveColumn(order, 'eta', 'received', false), ['name', 'eta', 'received', 'progress', 'status', 'speed']);
  assert.deepEqual(moveColumn(order, 'name', 'progress', true), ['received', 'progress', 'name', 'status', 'speed', 'eta']);
  // With Progress hidden, moving Status left past Size leaves Progress where it was.
  assert.deepEqual(moveColumn(order, 'status', 'received', false), ['name', 'status', 'received', 'progress', 'speed', 'eta']);
  assert.equal(moveColumn(order, 'speed', 'speed', true), order);
});

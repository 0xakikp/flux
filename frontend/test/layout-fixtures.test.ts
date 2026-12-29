// Run with: node --test frontend/test/*.test.ts
// Synthetic stored layouts in the shapes earlier releases wrote, loaded with the current loader.
// Kelex 2.3.5 (main, 359679e) wrote its whole layout object under kelex.workspace.v1, every key
// and no version; development builds wrote v2. No real layout is read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  defaults,
  densityOf,
  legacyStorageKey,
  loadLayout,
  renamedStorageKey,
  reviewPrefix,
  storageKey,
  v2StorageKey,
} from '../src/layout-model.ts';

const store = (entries: Record<string, unknown>) => (key: string) =>
  key in entries ? (typeof entries[key] === 'string' ? (entries[key] as string) : JSON.stringify(entries[key])) : null;

// What 2.3.5 writes before anything is changed.
const v1Shipped = {
  charts: ['network', 'overview', 'history', 'storage'],
  columns: ['name', 'status', 'received', 'progress', 'speed'],
  hiddenCharts: [],
  hiddenColumns: [],
  chartWeights: { network: 0.38, overview: 0.23, history: 0.21, storage: 0.18 },
  columnWeights: { name: 0.35, status: 0.16, received: 0.17, progress: 0.17, speed: 0.15, actions: 0 },
  chartHeight: 114,
  graphsOpen: false,
  rowHeight: 45,
  listFont: 12.5,
  thumbnails: true,
  stackMetrics: true,
  fullWidth: false,
  padding: 0,
  paneHeight: 0,
  speedWidth: 29,
  studioShare: 0.65,
  paneOpen: true,
  showTor: true,
  showFolder: true,
  showDisk: true,
};

test('v1 as 2.3.5 writes it, untouched: the v3 defaults, opened in Table with the inspector below', () => {
  const layout = loadLayout(store({ [legacyStorageKey]: v1Shipped }));
  assert.deepEqual({ ...layout, presentation: 'flow', inspectorDock: 'right' }, defaults);
  assert.equal(layout.presentation, 'table');
  assert.equal(layout.inspectorDock, 'bottom');
});

// 2.3.5's row slider ran from 34 to 74 px in 1 px steps, so 38 px was a choice there, not v2's default.
for (const [rowHeight, listFont] of [
  [38, 12.5],
  [38, 13],
  [37, 12.5],
  [39, 13],
] as const)
  test(`v1 with a chosen row height of ${rowHeight} px and ${listFont} px text keeps both`, () => {
    const layout = loadLayout(store({ [legacyStorageKey]: { ...v1Shipped, rowHeight, listFont } }));
    assert.equal(layout.rowHeight, rowHeight, 'row height');
    // 12.5 px was v1's default text, so it moves to v3's; any other size was chosen.
    assert.equal(layout.listFont, listFont === 12.5 ? defaults.listFont : listFont, 'text size');
  });

test('v1 text of 13 px chosen with the default row height keeps the text', () => {
  const layout = loadLayout(store({ [legacyStorageKey]: { ...v1Shipped, listFont: 13 } }));
  assert.equal(layout.listFont, 13);
  assert.equal(layout.rowHeight, defaults.rowHeight);
});

test('v1 text below the 11 px floor is raised; other v1 values at the ends of their ranges are kept', () => {
  const layout = loadLayout(
    store({
      [legacyStorageKey]: {
        ...v1Shipped,
        listFont: 10,
        rowHeight: 34,
        chartHeight: 240,
        padding: 72,
        paneHeight: 1200,
        speedWidth: 72,
        studioShare: 0.3,
      },
    }),
  );
  assert.equal(layout.listFont, 11);
  assert.equal(layout.rowHeight, 34);
  assert.equal(layout.chartHeight, 240);
  assert.equal(layout.padding, 72);
  assert.equal(layout.paneHeight, 1200);
  assert.equal(layout.speedWidth, 72);
  assert.equal(layout.studioShare, 0.3);
});

test('a customised v1 order, hidden columns and charts, and weights survive', () => {
  const weights = { name: 0.4, status: 0.1, received: 0.2, progress: 0.2, speed: 0.1, actions: 0 };
  const layout = loadLayout(
    store({
      [legacyStorageKey]: {
        ...v1Shipped,
        columns: ['name', 'speed', 'status', 'received', 'progress'],
        hiddenColumns: ['received'],
        hiddenCharts: ['storage', 'history'],
        charts: ['history', 'storage', 'network', 'overview'],
        columnWeights: weights,
        graphsOpen: true,
        thumbnails: false,
      },
    }),
  );
  assert.deepEqual(layout.columns, ['name', 'speed', 'status', 'received', 'progress', 'eta']);
  assert.deepEqual(layout.hiddenColumns, ['received']);
  assert.deepEqual(layout.hiddenCharts, ['storage', 'history']);
  assert.deepEqual(layout.charts, ['history', 'storage', 'network', 'overview']);
  assert.equal(layout.columnWeights.name, 0.4);
  assert.equal(layout.graphsOpen, true);
  assert.equal(layout.thumbnails, false);
});

test('v2 as a development build writes it (every key, version 2), untouched: the v3 defaults', () => {
  const v2 = { ...defaults, version: 2, rowHeight: 38, listFont: 13, studioShare: 0.65 } as Record<string, unknown>;
  for (const key of ['presentation', 'inspectorDock', 'sidebarCollapsed', 'sidebarHidden', 'foldedGroups']) delete v2[key];
  for (const key of [v2StorageKey, renamedStorageKey]) {
    const layout = loadLayout(store({ [key]: v2 }));
    assert.deepEqual({ ...layout, presentation: 'flow', inspectorDock: 'right' }, defaults, key);
    assert.equal(densityOf(layout), 'balanced', key);
  }
});

test('corrupt, partial and hostile stored values never throw and stay in range', () => {
  const bad = [
    '',
    '{',
    '{"rowHeight":',
    'undefined',
    'NaN',
    '"string"',
    'true',
    '[1,2]',
    '{"columns":null,"columnWeights":[1,2],"chartWeights":"x"}',
    '{"rowHeight":1e309}',
    '{"rowHeight":-1e309,"listFont":-0,"padding":1e9,"paneHeight":-5,"studioShare":-1}',
    '{"__proto__":{"rowHeight":70},"constructor":{"prototype":{"x":1}}}',
    '{"columnWeights":{"name":0,"received":0,"progress":0,"status":0,"speed":0,"eta":0,"actions":0}}',
    '{"hiddenColumns":["name","received","progress","status","speed","eta"]}',
    '{"foldedGroups":["motion","attention","next","finished","motion"]}',
    '{"columns":["eta","eta","name",7,null,{}],"charts":["storage","nope"]}',
    '{"unknownKey":1,"version":99}',
  ];
  for (const raw of bad)
    for (const key of [storageKey, v2StorageKey, renamedStorageKey, legacyStorageKey]) {
      const layout = loadLayout(store({ [key]: raw }));
      const where = key + ' ' + raw;
      assert.ok(Number.isFinite(layout.rowHeight) && layout.rowHeight >= 26 && layout.rowHeight <= 74, where);
      assert.ok(layout.listFont >= 11 && layout.listFont <= 17, where);
      assert.ok(layout.padding >= 0 && layout.padding <= 72, where);
      assert.equal(layout.columns.length, 6, where);
      assert.ok(!layout.hiddenColumns.includes('name'), where);
      assert.ok(Object.values(layout.columnWeights).some((v) => v > 0), where);
      assert.equal(({} as Record<string, unknown>).rowHeight, undefined, 'no prototype pollution');
    }
  // A storage that throws (private mode, blocked) gives the defaults.
  assert.deepEqual(
    loadLayout(() => {
      throw new Error('SecurityError');
    }),
    defaults,
  );
});

test('numbers too large for JSON never reach the layout', () => {
  const layout = loadLayout(store({ [storageKey]: '{"rowHeight":1e309,"listFont":-1e309}' }));
  assert.equal(layout.rowHeight, defaults.rowHeight);
  assert.equal(layout.listFont, defaults.listFont);
});

test('review build settings apply over a v1 layout, which keeps its own row height', () => {
  const layout = loadLayout(
    store({
      [legacyStorageKey]: { ...v1Shipped, rowHeight: 58 },
      [reviewPrefix + 'presentation']: '"flow"',
      [reviewPrefix + 'dock']: '"right"',
      [reviewPrefix + 'folded']: '["finished"]',
    }),
  );
  assert.equal(layout.presentation, 'flow');
  assert.equal(layout.inspectorDock, 'right');
  assert.equal(layout.rowHeight, 58);
  assert.deepEqual(layout.foldedGroups, ['finished']);
});

// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  comparator,
  defaultSort,
  etaSeconds,
  menuSorts,
  nextSort,
  parseSort,
  sameSort,
  sortName,
  sortValue,
  type Sort,
  type Sortable,
} from '../src/sortModel.ts';

const job = (over: Partial<Sortable> & { filename: string }): Sortable => ({
  status: 'completed',
  size: 0,
  downloaded: 0,
  progress: 0,
  speed: 0,
  eta: '',
  createdAt: '2026-12-01T00:00:00.000Z',
  ...over,
});
const names = (list: Sortable[], sort: Sort) => [...list].sort(comparator(sort)).map((j) => j.filename);

test('a header click starts a column in its natural direction and the next click flips it', () => {
  assert.deepEqual(nextSort(defaultSort, 'name'), { key: 'name', descending: false });
  assert.deepEqual(nextSort({ key: 'name', descending: false }, 'name'), { key: 'name', descending: true });
  assert.deepEqual(nextSort({ key: 'name', descending: true }, 'size'), { key: 'size', descending: true });
  assert.deepEqual(nextSort(defaultSort, 'eta'), { key: 'eta', descending: false });
});

test('names sort as people read them, numbers by value', () => {
  const list = [job({ filename: 'part 10.zip' }), job({ filename: 'Part 2.zip' }), job({ filename: 'alpha.iso' })];
  assert.deepEqual(names(list, { key: 'name', descending: false }), ['alpha.iso', 'Part 2.zip', 'part 10.zip']);
  assert.deepEqual(names(list, { key: 'name', descending: true }), ['part 10.zip', 'Part 2.zip', 'alpha.iso']);
});

test('an unknown size, speed or time left sorts last in both directions', () => {
  const list = [
    job({ filename: 'unknown', size: 0 }),
    job({ filename: 'small', size: 10 }),
    job({ filename: 'large', size: 1000 }),
  ];
  assert.deepEqual(names(list, { key: 'size', descending: true }), ['large', 'small', 'unknown']);
  assert.deepEqual(names(list, { key: 'size', descending: false }), ['small', 'large', 'unknown']);

  const moving = [
    job({ filename: 'done', status: 'completed', speed: 0 }),
    job({ filename: 'slow', status: 'downloading', speed: 0.5, eta: '1h2m' }),
    job({ filename: 'fast', status: 'downloading', speed: 9, eta: '46s' }),
  ];
  assert.deepEqual(names(moving, { key: 'speed', descending: true }), ['fast', 'slow', 'done']);
  assert.deepEqual(names(moving, { key: 'speed', descending: false }), ['slow', 'fast', 'done']);
  assert.deepEqual(names(moving, { key: 'eta', descending: false }), ['fast', 'slow', 'done']);
  assert.deepEqual(names(moving, { key: 'eta', descending: true }), ['slow', 'fast', 'done']);
});

test('status sorts in lifecycle order, not alphabetically', () => {
  const list = ['completed', 'error', 'queued', 'downloading', 'paused'].map((status) => job({ filename: status, status }));
  assert.deepEqual(names(list, { key: 'status', descending: false }), ['downloading', 'queued', 'paused', 'error', 'completed']);
});

test('a transfer waiting for its network keeps its place while the engine checks', () => {
  const list = [
    job({ filename: 'moving', status: 'downloading', speed: 2, eta: '30s', createdAt: '2026-12-01T00:00:01.000Z' }),
    job({ filename: 'queued', status: 'queued', createdAt: '2026-12-01T00:00:02.000Z' }),
    job({ filename: 'paused', status: 'paused', createdAt: '2026-12-01T00:00:03.000Z' }),
  ];
  // Between checks the engine reports it queued; during a check, downloading at 0 B/s.
  const between = job({ filename: 'waiting', status: 'queued', waiting: 'network', createdAt: '2026-12-01T00:00:04.000Z' });
  const checking = { ...between, status: 'downloading', speed: 0, eta: '—' };
  for (const sort of [
    { key: 'status', descending: false },
    { key: 'status', descending: true },
    { key: 'speed', descending: false },
    { key: 'speed', descending: true },
    { key: 'eta', descending: false },
  ] as Sort[]) {
    assert.deepEqual(names([...list, checking], sort), names([...list, between], sort), JSON.stringify(sort));
  }
  assert.deepEqual(names([...list, between], { key: 'status', descending: false }), ['moving', 'queued', 'waiting', 'paused']);
  assert.equal(etaSeconds({ ...checking, eta: '20s' }), null);
});

test('ties keep newest first, so equal rows never trade places', () => {
  const list = [
    job({ filename: 'older', progress: 50, createdAt: '2026-12-01T00:00:00.000Z' }),
    job({ filename: 'newer', progress: 50, createdAt: '2026-12-02T00:00:00.000Z' }),
  ];
  assert.deepEqual(names(list, { key: 'progress', descending: true }), ['newer', 'older']);
  assert.deepEqual(names(list, { key: 'progress', descending: false }), ['newer', 'older']);
  assert.deepEqual(names(list, { key: 'added', descending: false }), ['older', 'newer']);
});

test('time left reads aria2 and yt-dlp estimates only while a transfer moves', () => {
  assert.equal(etaSeconds({ status: 'downloading', eta: '7m46s' }), 466);
  assert.equal(etaSeconds({ status: 'downloading', eta: '466s' }), 466);
  assert.equal(etaSeconds({ status: 'downloading', eta: '1h' }), 3600);
  assert.equal(etaSeconds({ status: 'paused', eta: '7m46s' }), null);
  assert.equal(etaSeconds({ status: 'downloading', eta: 'Retrying' }), null);
  assert.equal(etaSeconds({ status: 'downloading', eta: '' }), null);
});

test('the filter menu values read back, and anything unknown falls back to newest first', () => {
  for (const sort of menuSorts) assert.ok(sameSort(parseSort(sortValue(sort)), sort));
  assert.deepEqual(parseSort('speed:desc'), { key: 'speed', descending: true });
  assert.deepEqual(parseSort('newest'), defaultSort);
  assert.deepEqual(parseSort('toString:asc'), defaultSort);
  assert.equal(sortName(defaultSort), 'Newest first');
});

// Run with: node --test frontend/test/*.test.ts
// The live charts draw only the engine's readings: one point each, nothing padded, and a curve
// between them that never leaves the range of the two readings it joins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartCeiling, chartPoints, monotoneSegments } from '../src/chart.ts';

const box = { width: 300, height: 40, slots: 90, inset: { top: 4, right: 3, bottom: 1.5, left: 1 } };

test('one point per reading, newest at the right edge, none invented', () => {
  const readings = [0.2, 0.9, 0.4];
  const points = chartPoints(readings, 1, box);
  assert.equal(points.length, readings.length);
  assert.deepEqual(points.map((p) => p.value), readings);
  assert.equal(points.at(-1)!.x, box.width - box.inset.right);
  // Fewer readings than the width holds fill it from the right, one slot apart.
  const step = (box.width - box.inset.left - box.inset.right) / (box.slots - 1);
  assert.ok(Math.abs(points[1].x - points[0].x - step) < 1e-9);
  assert.ok(points[0].x > box.inset.left);
  assert.deepEqual(chartPoints([], 1, box), []);
  // A longer history keeps only what the width holds.
  assert.equal(chartPoints(new Array(200).fill(1), 1, box).length, box.slots);
});

test('a reading maps to its height on the scale, zero on the baseline', () => {
  const [zero, half, full] = chartPoints([0, 0.5, 1], 1, box);
  const base = box.height - box.inset.bottom;
  assert.equal(zero.y, base);
  assert.equal(full.y, box.inset.top);
  assert.ok(Math.abs(half.y - (base + box.inset.top) / 2) < 1e-9);
});

test('the scale is a round number above the peak, with a floor', () => {
  assert.equal(chartCeiling(0, 0.05), 0.05);
  assert.equal(chartCeiling(0.01, 0.05), 0.05);
  assert.equal(chartCeiling(0.9, 0.05), 1.25);
  assert.equal(chartCeiling(1, 0.05), 1.25);
  assert.equal(chartCeiling(3.6, 0.05), 5);
  assert.equal(chartCeiling(42, 0.05), 50);
  for (const peak of [0.07, 0.33, 0.88, 1.7, 9.1, 120]) {
    const top = chartCeiling(peak, 0.05);
    assert.ok(top >= peak * 1.15 - 1e-9, String(peak));
    assert.ok(top <= peak * 1.15 * 1.34, String(peak));
  }
});

test('the curve between two readings stays between them', () => {
  const readings = [0, 2, 1.9, 0.1, 0.1, 3, 0, 2.2, 2.4, 2.3];
  const points = chartPoints(readings, chartCeiling(3, 0), { ...box, slots: readings.length });
  const segments = monotoneSegments(points);
  assert.equal(segments.length, points.length - 1);
  segments.forEach(([c1x, c1y, c2x, c2y, x, y], k) => {
    const p = points[k];
    assert.equal(x, points[k + 1].x);
    assert.equal(y, points[k + 1].y);
    const low = Math.min(p.y, y) - 1e-9;
    const high = Math.max(p.y, y) + 1e-9;
    for (let i = 0; i <= 50; i++) {
      const t = i / 50;
      const u = 1 - t;
      const cy = u * u * u * p.y + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y;
      const cx = u * u * u * p.x + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x;
      assert.ok(cy >= low && cy <= high, `segment ${k} leaves its readings at t=${t}`);
      assert.ok(cx >= p.x - 1e-9 && cx <= x + 1e-9);
    }
  });
  assert.deepEqual(monotoneSegments(points.slice(0, 1)), []);
});

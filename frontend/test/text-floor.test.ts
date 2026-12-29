// Run with: node --test frontend/test/*.test.ts
// No text under 11 px (AGENTS.md), at any list text size the person can choose. Every font size in
// the stylesheets is worked out at its smallest: the list text at the bottom of its range, tokens
// from index.css, and max() floors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { listFontRange } from '../src/layout-model.ts';

const src = new URL('../src/', import.meta.url);
const sheets = readdirSync(src).filter((name) => name.endsWith('.css'));
const read = (name: string) => readFileSync(new URL(name, src), 'utf8');
const tokens = Object.fromEntries([...read('index.css').matchAll(/--(text-[a-z0-9]+):\s*([\d.]+)px;/g)].map((m) => [m[1], Number(m[2])]));

/** The smallest size `value` can take, in px; null for sizes relative to the parent (inherit, em). */
function smallest(value: string): number | null {
  const v = value.trim();
  const floor = /^max\(\s*([\d.]+)px\s*,(.*)\)$/.exec(v);
  if (floor) return Math.max(Number(floor[1]), smallest(floor[2]) ?? 0);
  const clamped = /^clamp\(\s*([\d.]+)px\s*,/.exec(v);
  if (clamped) return Number(clamped[1]);
  const list = /^calc\(\s*var\(--list-font\)\s*([+-])\s*([\d.]+)px\s*\)$/.exec(v);
  if (list) return listFontRange[0] + (list[1] === '+' ? 1 : -1) * Number(list[2]);
  if (v === 'var(--list-font)') return listFontRange[0];
  const token = /^var\(--(text-[a-z0-9]+)(?:,\s*([\d.]+)px)?\)$/.exec(v);
  if (token) return tokens[token[1]] ?? Number(token[2]);
  const px = /^([\d.]+)px$/.exec(v);
  if (px) return Number(px[1]);
  return null;
}

test('every font size is at least 11 px, also at the smallest list text', () => {
  assert.equal(listFontRange[0], 11);
  const small: string[] = [];
  let checked = 0;
  for (const name of sheets) {
    const css = read(name);
    const sizes = [
      ...[...css.matchAll(/font-size:\s*([^;]+);/g)].map((m) => m[1]),
      // The font shorthand: its size is the part before the line height or the family.
      ...[...css.matchAll(/\bfont:\s*(?:\d{3}|var\(--weight-[a-z]+\)\s)?\s*([^\s/;]+(?:\([^)]*\))?)[\s/][^;]*;/g)].map((m) => m[1]),
    ];
    for (const value of sizes) {
      // `font-size: 0` hides a label that an icon replaces in a narrow window.
      if (value.trim() === '0' || value.trim() === 'inherit') continue;
      const px = smallest(value);
      if (px === null) continue;
      checked++;
      if (px < 11) small.push(name + ': ' + value + ' → ' + px + ' px');
    }
  }
  assert.ok(checked > 200, 'read ' + checked + ' sizes');
  assert.deepEqual(small, []);
});

test('text set from the list size is floored where the list size can make it smaller', () => {
  for (const name of sheets)
    for (const m of read(name).matchAll(/font-size:\s*([^;]*var\(--list-font\)\s*-[^;]*);/g))
      assert.match(m[1], /^max\(11px,/, name + ': ' + m[1]);
});

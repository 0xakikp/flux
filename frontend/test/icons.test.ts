// Run with: node --test frontend/test/*.test.ts
// Icons use one grid of sizes with one stroke per size, both set in index.css. A component picks
// only the step (size={12|14|16|20|24}); it never sets a stroke of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const src = new URL('../src/', import.meta.url);
const read = (name: string) => readFileSync(new URL(name, src), 'utf8');
const components = readdirSync(src).filter((name) => name.endsWith('.tsx'));
const css = read('index.css');
const tokens = Object.fromEntries([...css.matchAll(/--(icon-[a-z-]+):\s*([\d.]+)(px)?;/g)].map((m) => [m[1], Number(m[2])]));
const steps = ['xs', 'sm', 'md', 'lg', 'xl'].map((step) => tokens['icon-' + step]);

test('every icon size is a step of the grid in index.css', () => {
  assert.deepEqual(steps, [12, 14, 16, 20, 24]);
  const off: string[] = [];
  for (const name of components) {
    for (const m of read(name).matchAll(/<([A-Za-z.]+)\b[^<>]*?\bsize=\{(\d+)\}/g)) {
      // The FLUX mark is a drawing, not an icon.
      if (m[1].startsWith('Flux')) continue;
      if (!steps.includes(Number(m[2]))) off.push(name + ': <' + m[1] + ' size={' + m[2] + '}>');
    }
  }
  assert.deepEqual(off, []);
});

test('icons take their stroke from the grid, never from a prop', () => {
  const own: string[] = [];
  for (const name of components)
    for (const m of read(name).matchAll(/<([A-Z]\w*)\b[^<>]*?\b(strokeWidth|absoluteStrokeWidth)=\{/g)) own.push(name + ': ' + m[1]);
  assert.deepEqual(own, []);
});

test('each step has a size rule and one stroke, and the strokes draw a line of about the same weight', () => {
  const names = ['xs', 'sm', 'md', 'lg', 'xl'];
  names.forEach((step, i) => {
    const px = steps[i];
    const rule = new RegExp("svg\\.lucide\\[width='" + px + "'\\]\\s*\\{([^}]*)\\}").exec(css);
    assert.ok(rule, 'rule for ' + px);
    assert.match(rule[1], new RegExp('width: var\\(--icon-' + step + '\\)'));
    assert.match(rule[1], new RegExp('stroke-width: var\\(--icon-stroke-' + step + '\\)'));
    // Lucide draws on a 24-unit grid: the line on screen is stroke × size / 24.
    const drawn = (tokens['icon-stroke-' + step] * px) / 24;
    assert.ok(drawn >= 1.1 && drawn <= 1.3, step + ' draws ' + drawn.toFixed(2) + ' px');
  });
});

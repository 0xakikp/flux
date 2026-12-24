// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matcher } from '../src/match.ts';

test('the palette ranks a prefix over a word start over a substring', () => {
  const score = matcher('light');
  assert.equal(score('Light theme'), 3);
  assert.equal(score('Theme: Light'), 2);
  assert.equal(score('Twilight'), 1);
  assert.equal(score('Obsidian'), 0);
});

test('punctuation and case do not matter', () => {
  assert.equal(matcher('theme light')('Theme: Light'), 3);
  assert.equal(matcher('REPORT-009')('report-00991.zip'), 3);
  assert.equal(matcher('arm64 iso')('ubuntu-24.04.1-desktop-arm64.iso'), 2);
});

test('every word must appear when the phrase does not', () => {
  assert.equal(matcher('ubuntu iso')('ubuntu-24.04.1-desktop-arm64.iso'), 0.5);
  assert.equal(matcher('ubuntu dmg')('ubuntu-24.04.1-desktop-arm64.iso'), 0);
});

test('an empty query matches everything, and regex characters are plain text', () => {
  assert.equal(matcher('  ')('anything'), 1);
  assert.equal(matcher('(2)')('wallpapers-pack-2026 (2).zip'), 2);
  assert.equal(matcher('.*')('file.txt'), 1);
});

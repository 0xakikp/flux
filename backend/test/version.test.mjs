import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

test('every FLUX package reports the same version', async () => {
  const { engineVersion } = await import('../dist/version.js');
  const expected = json('../package.json').version;
  assert.equal(engineVersion, expected, 'backend/src/version.ts');
  for (const path of ['../../package.json', '../../desktop/package.json', '../../frontend/package.json', '../../extension/manifest.json', '../../desktop/src-tauri/tauri.conf.json'])
    assert.equal(json(path).version, expected, path);
  const cargo = readFileSync(new URL('../../desktop/src-tauri/Cargo.toml', import.meta.url), 'utf8');
  assert.match(cargo, new RegExp(`^version = "${expected.replace(/\./g, '\\.')}"`, 'm'), 'Cargo.toml');
});

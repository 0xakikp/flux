// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canOpen, isProgram, programTypes } from '../src/openable.ts';

test('the app and the desktop shell refuse the same file types', () => {
  const shell = readFileSync(new URL('../../desktop/src-tauri/src/main.rs', import.meta.url), 'utf8');
  const list = shell.match(/const PROGRAM_TYPES: &\[&str\] = &\[([^\]]*)\]/);
  assert.ok(list, 'PROGRAM_TYPES is in main.rs');
  const rust = [...list[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...rust].sort(), [...programTypes].sort());
  assert.equal(new Set(programTypes).size, programTypes.length, 'no duplicates');
});

test('programs, scripts and installers are not offered to open', () => {
  for (const path of ['/d/Setup.EXE', '/d/install.sh', '/d/Thing.app', 'C:\\d\\run.bat', '/d/x.tar.gz.pkg'])
    assert.equal(isProgram(path), true, path);
  for (const path of ['/d/movie.mkv', '/d/paper.pdf', '/d/archive.tar.gz', '/d/.profile', '/d/README', '/d.app/notes.txt'])
    assert.equal(isProgram(path), false, path);
  assert.equal(canOpen({ status: 'completed', outputPath: '/d/movie.mkv' }), true);
  assert.equal(canOpen({ status: 'completed', outputPath: '/d/setup.exe' }), false);
  assert.equal(canOpen({ status: 'downloading', outputPath: '/d/movie.mkv' }), false);
  assert.equal(canOpen({ status: 'completed' }), false);
});

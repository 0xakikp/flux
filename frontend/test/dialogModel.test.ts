// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limitMeaning, limitTiming, versionsText } from '../src/explore/dialogModel.ts';

test('a torrent limit says what it means as typed', () => {
  assert.equal(limitMeaning(''), 'Engine default: the limit set in Settings › Speed');
  assert.equal(limitMeaning('  '), 'Engine default: the limit set in Settings › Speed');
  assert.equal(limitMeaning('0'), 'Unlimited');
  assert.equal(limitMeaning('512'), '512 KiB/s');
  assert.equal(limitMeaning('12.345'), '12.35 KiB/s');
  assert.equal(limitMeaning('1024'), '1 MiB/s');
  assert.equal(limitMeaning('2560'), '2.5 MiB/s');
  // Not a number, or below zero: no meaning, so the dialog can say so.
  assert.equal(limitMeaning('-1'), null);
  assert.equal(limitMeaning('fast'), null);
  assert.equal(limitMeaning('Infinity'), null);
});

test('the dialog says when new limits take effect, from the torrent status', () => {
  assert.match(limitTiming('downloading'), /pause and resume/);
  assert.match(limitTiming('seeding'), /pause and resume/);
  assert.match(limitTiming('completed'), /next time it starts/);
  assert.match(limitTiming('paused'), /starts or resumes/);
  assert.match(limitTiming('queued'), /starts or resumes/);
});

test('About copies the versions as plain lines, naming what is missing', () => {
  assert.equal(
    versionsText('1.4.0', [
      ['aria2', '1.37.0'],
      ['FFmpeg', null],
      ['yt-dlp', ''],
    ]),
    'FLUX 1.4.0\naria2: 1.37.0\nFFmpeg: Not installed\nyt-dlp: Not installed',
  );
});

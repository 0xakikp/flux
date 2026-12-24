// Run after npm run build. The CLI lists only qualities the source reported.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offeredQualities, qualityPattern } from '../dist/cli/qualities.js';

test('the CLI lists the qualities the source reports, highest first', () => {
  const formats = [
    { resolution: 'audio only', vcodec: 'none', acodec: 'opus' },
    { resolution: '640x360', vcodec: 'avc1', acodec: 'none' },
    { resolution: '1920x1080', vcodec: 'vp9', acodec: 'none' },
    { resolution: '1280x720', vcodec: 'avc1', acodec: 'mp4a' },
    { resolution: '1280x720', vcodec: 'vp9', acodec: 'none' },
    { resolution: '320x180', vcodec: 'none', acodec: 'none' },
  ];
  assert.deepEqual(offeredQualities(formats), ['1080p', '720p', '360p', 'audio']);
  assert.deepEqual(offeredQualities([]), []);
  assert.deepEqual(offeredQualities(undefined), []);
});

test('--quality accepts what the engine understands, nothing else', () => {
  for (const ok of ['best', 'audio', '720p', '1080', 'BEST']) assert.ok(qualityPattern.test(ok), ok);
  for (const bad of ['', 'hd', '4k', '720px', '1', 'best; rm']) assert.ok(!qualityPattern.test(bad), bad);
});

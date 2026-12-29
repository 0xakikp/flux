// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boundaryValue,
  firstKept,
  frameAt,
  framesBetween,
  inAtPlayhead,
  lastKept,
  minClip,
  modKey,
  outAtPlayhead,
  parseTime,
  rulerLabel,
  stepFrom,
  stepRate,
  stillEncoding,
  trimIn,
  trimOut,
  allowedFormats,
  canExport,
  cannotPlay,
  channelsLabel,
  clipValid,
  codecName,
  cropBox,
  effectiveScale,
  encoderSetting,
  exportBody,
  exportsOf,
  framingFor,
  isTrimmed,
  outputSize,
  presetActive,
  presetPlan,
  presets,
  presetsFor,
  resample,
  resolutionFor,
  rulerStep,
  rulerTicks,
  scaledSize,
  scaleOptions,
  selectedFormat,
  shortPath,
  thumbTimes,
  time,
  timecode,
  toolFits,
  trimValue,
  type Format,
  type Plan,
  type QualityTable,
  type Source,
} from '../src/studioModel.ts';

const video: Source = { id: 'v', name: 'clip.mp4', duration: 14, width: 1280, height: 720, video: 'h264', audio: 'aac' };
const audio: Source = { id: 'a', name: 'talk.mp3', duration: 95, width: 0, height: 0, video: null, audio: 'mp3' };
const formats: Format[] = [
  { id: 'mp4', type: 'video', video: 'libx264', audio: 'aac' },
  { id: 'webm', type: 'video', video: 'libvpx-vp9', audio: 'libopus' },
  { id: 'mov', type: 'video', video: 'libx264', audio: 'aac' },
  { id: 'mp3', type: 'audio', video: null, audio: 'libmp3lame' },
  { id: 'opus', type: 'audio', video: null, audio: 'libopus' },
  { id: 'flac', type: 'audio', video: null, audio: 'flac' },
];
const table: QualityTable = {
  high: { crf: 18, mpeg4: 2, audioBitrate: '256k' },
  medium: { crf: 23, mpeg4: 4, audioBitrate: '192k' },
  low: { crf: 28, mpeg4: 8, audioBitrate: '96k' },
};
const plan = (over: Partial<Plan> = {}): Plan => ({
  tool: 'Convert',
  format: 'mp4',
  quality: 'medium',
  start: '0',
  end: '14',
  crop: { ratio: '9:16', zoom: 1, x: 0.5, y: 0.5 },
  scale: null,
  ...over,
});

test('times read as the timeline shows them', () => {
  assert.equal(time(75.9), '1:15');
  assert.equal(time(3725), '1:02:05');
  assert.equal(timecode(3.245), '0:03.25');
  assert.equal(timecode(59.999), '1:00.00');
  assert.equal(timecode(-1), '0:00.00');
});

test('tools fit the source: cutting needs audio, reframing needs video', () => {
  assert.ok(toolFits('Reframe', video) && toolFits('Audio cutter', video));
  assert.ok(!toolFits('Reframe', audio) && toolFits('Audio cutter', audio) && toolFits('Convert', audio));
  assert.ok(!toolFits('Audio cutter', { video: 'h264', audio: null }));
  assert.ok(toolFits('Reframe'));
  assert.deepEqual(allowedFormats(formats, 'Reframe', video).map((f) => f.id), ['mp4', 'webm', 'mov']);
  assert.deepEqual(allowedFormats(formats, 'Convert', audio).map((f) => f.id), ['mp3', 'opus', 'flac']);
  assert.equal(selectedFormat(allowedFormats(formats, 'Audio cutter', video), 'mp4'), 'mp3');
});

test('the crop box is the engine’s crop', () => {
  // encodingArgs: unit = 2·floor(min(w/p, h/q)/zoom/2), offsets rounded to even.
  assert.deepEqual(cropBox(video, { ratio: '9:16', zoom: 1, x: 0.5, y: 0.5 }), {
    p: 9,
    q: 16,
    unit: 44,
    width: 396,
    height: 704,
    left: 442,
    top: 8,
  });
  const box = cropBox(video, { ratio: '1:1', zoom: 1.5, x: 1, y: 0 });
  assert.deepEqual([box.width, box.height, box.left, box.top], [480, 480, 800, 0]);
  // Dragging a corner to a size and place gives back that crop, within the engine's rounding.
  const framing = framingFor(video, '1:1', 466, 100, 50);
  const back = cropBox(video, { ratio: '1:1', ...framing });
  assert.ok(back.width <= 466 && back.width > 460, String(back.width));
  assert.ok(Math.abs(back.left - 100) <= 4 && Math.abs(back.top - 50) <= 4, back.left + ',' + back.top);
  assert.equal(framingFor(video, '16:9', 5000, 0, 0).zoom, 1);
  assert.equal(framingFor(video, '16:9', 10, 0, 0).zoom, 4);
});

test('trim ranges: valid, trimmed, and stored as the fields hold them', () => {
  assert.ok(clipValid('0', '14', 14));
  assert.ok(!clipValid('5', '5', 14) && !clipValid('', '3', 14) && !clipValid('1', '14.5', 14));
  assert.ok(!isTrimmed('0', '14', 14) && isTrimmed('0.5', '14', 14) && isTrimmed('0', '13', 14));
  assert.ok(!isTrimmed('3', '2', 14));
  assert.equal(trimValue(3.14159, 14), '3.14');
  assert.equal(trimValue(13.998, 14), '14');
  assert.equal(trimValue(-2, 14), '0');
});

test('output sizes never upscale and match FFmpeg’s -2 rounding', () => {
  assert.deepEqual(scaleOptions(1920, 1080), [720, 480, 360]);
  assert.deepEqual(scaleOptions(396, 704), [360]);
  assert.equal(resolutionFor(1920, 1080, 720), '-2:720');
  assert.equal(resolutionFor(1080, 1920, 720), '720:-2');
  // The engine test exports 320 × 180 at -2:120 and FFmpeg writes 214 × 120.
  assert.deepEqual(scaledSize(320, 180, 120), { width: 214, height: 120 });
  assert.deepEqual(scaledSize(1080, 1920, 720), { width: 720, height: 1280 });
  assert.deepEqual(scaledSize(1280, 720, null), { width: 1280, height: 720 });
  const big: Source = { ...video, width: 1920, height: 1080 };
  assert.equal(effectiveScale(big, plan({ scale: 720 }), 'video'), 720);
  assert.equal(effectiveScale(big, plan({ scale: 1080 }), 'video'), null);
  assert.equal(effectiveScale(big, plan({ scale: 720 }), 'audio'), null);
  assert.deepEqual(outputSize(big, plan({ tool: 'Reframe', scale: 360 }), 'video'), { width: 360, height: 640 });
});

test('an export sends the trimmed range, the crop and a smaller size', () => {
  const big: Source = { ...video, width: 1920, height: 1080 };
  assert.deepEqual(exportBody(big, plan({ start: '2', end: '9', scale: 720 }), formats, 'webm'), {
    sourceId: 'v',
    outputFormat: 'webm',
    quality: 'medium',
    start: 2,
    end: 9,
    resolution: '-2:720',
  });
  // The whole file is sent without a range; a size the output cannot take is dropped.
  assert.deepEqual(exportBody(video, plan({ scale: 1080 }), formats, 'mp4'), {
    sourceId: 'v',
    outputFormat: 'mp4',
    quality: 'medium',
  });
  assert.deepEqual(exportBody(big, plan({ tool: 'Reframe', scale: 360 }), formats, 'mp4').resolution, '360:-2');
  assert.equal(exportBody(big, plan({ scale: 720 }), formats, 'mp3').resolution, undefined);
  // The cutter always sends its range, and Reframe its crop.
  assert.deepEqual(exportBody(video, plan({ tool: 'Audio cutter', start: '2', end: '9' }), formats, 'mp3'), {
    sourceId: 'v',
    outputFormat: 'mp3',
    quality: 'medium',
    start: 2,
    end: 9,
  });
  assert.deepEqual(exportBody(video, plan({ tool: 'Reframe' }), formats, 'mp4').crop, { ratio: '9:16', zoom: 1, x: 0.5, y: 0.5 });
  // The range is on every tool, so a range the Studio cannot send blocks the export.
  assert.ok(!canExport(video, plan({ start: '9', end: '2' }), 'mp4'));
  assert.ok(!canExport(video, plan({ tool: 'Audio cutter', start: '9', end: '2' }), 'mp3'));
  assert.ok(!canExport(audio, plan({ tool: 'Reframe' }), 'mp4'));
  assert.ok(!canExport(undefined, plan(), 'mp4'));
  assert.ok(canExport(video, plan(), 'mp4'));
});

test('presets set real parameters, follow the tool and read as chosen only while they hold', () => {
  assert.deepEqual(presetsFor(audio, formats, 'Audio cutter').map((p) => p.id), ['podcast', 'voice', 'lossless']);
  assert.deepEqual(presetsFor(video, formats, 'Reframe').map((p) => p.id), ['vertical', 'square', 'portrait']);
  assert.deepEqual(
    presetsFor(video, formats, 'Convert').map((p) => p.id),
    ['web', 'master', 'compact', 'podcast', 'voice', 'lossless'],
  );
  assert.ok(presetsFor(audio, formats, 'Convert').every((p) => p.kind === 'audio'));
  const vertical = presets.find((p) => p.id === 'vertical')!;
  // 1280 × 720 crops to 396 × 704 at 9:16: too small for 1080, so no scaling.
  const small = presetPlan(vertical, plan(), video);
  assert.deepEqual([small.tool, small.format, small.quality, small.crop.ratio, small.scale], ['Reframe', 'mp4', 'high', '9:16', null]);
  const uhd: Source = { ...video, width: 3840, height: 2160 };
  assert.equal(presetPlan(vertical, plan(), uhd).scale, 1080);
  const chosen = presetPlan(vertical, plan(), uhd);
  assert.ok(presetActive(vertical, chosen, uhd));
  assert.ok(!presetActive(vertical, { ...chosen, quality: 'low' }, uhd));
  assert.ok(!presetActive(vertical, { ...chosen, crop: { ...chosen.crop, ratio: '4:5' } }, uhd));
  // Audio presets keep Convert or the cutter, and leave Reframe for the cutter.
  const podcast = presets.find((p) => p.id === 'podcast')!;
  assert.equal(presetPlan(podcast, plan(), video).tool, 'Convert');
  assert.equal(presetPlan(podcast, plan({ tool: 'Reframe' }), video).tool, 'Audio cutter');
  const lossless = presets.find((p) => p.id === 'lossless')!;
  assert.ok(presetActive(lossless, plan({ format: 'flac', quality: 'high' }), audio));
});

test('the summary uses the engine’s encoders and quality table', () => {
  assert.equal(encoderSetting('libx264', 'medium', table), 'CRF 23');
  assert.equal(encoderSetting('libvpx-vp9', 'low', table), 'CRF 28');
  assert.equal(encoderSetting('mpeg4', 'high', table), 'q 2');
  assert.equal(encoderSetting('aac', 'high', table), '256 kb/s');
  assert.equal(encoderSetting('flac', 'high', table), 'lossless');
  assert.equal(encoderSetting('aac', 'high'), '');
  assert.equal(codecName('h264'), 'H.264');
  assert.equal(codecName('pcm_s24le'), 'PCM');
  assert.equal(codecName('dnxhd'), 'DNXHD');
  assert.equal(channelsLabel(2, 'stereo'), 'stereo');
  assert.equal(channelsLabel(6, '5.1(side)'), '5.1');
  assert.equal(channelsLabel(3, null), '3 channels');
  assert.equal(channelsLabel(null, null), '');
});

test('waveform levels fold to the width drawn', () => {
  assert.deepEqual(resample([0.1, 0.9, 0.3, 0.4], 2), [0.9, 0.4]);
  assert.deepEqual(resample([0.2, 0.4, 0.6, 0.8], 2, 'mean'), [0.30000000000000004, 0.7]);
  // Fewer levels than bars: each bar shows its own level.
  assert.deepEqual(resample([0.5, 1], 4), [0.5, 0.5, 1, 1]);
  assert.deepEqual(resample([], 4), []);
});

test('the ruler, thumbnails, queue and paths', () => {
  assert.equal(rulerStep(14, 1100), 1);
  assert.equal(rulerStep(14, 1000), 2);
  assert.equal(rulerStep(95, 1000), 10);
  assert.equal(rulerStep(3600, 1000), 300);
  assert.deepEqual(rulerTicks(2, 400, 72).ticks, [0, 0.5, 1, 1.5, 2]);
  assert.deepEqual(thumbTimes(4, 8), [1, 3, 5, 7]);
  assert.ok(thumbTimes(3, 0.2).every((t) => t >= 0 && t <= 0.1));
  const jobs = [
    { id: '1', type: 'http', createdAt: '2026-12-24T10:00:00Z' },
    { id: '2', type: 'convert', createdAt: '2026-12-24T10:01:00Z' },
    { id: '3', type: 'convert', createdAt: '2026-12-24T10:05:00Z' },
  ];
  assert.deepEqual(exportsOf(jobs).map((j) => j.id), ['3', '2']);
  assert.equal(shortPath('/tmp/x/converted'), '/tmp/x/converted');
  assert.equal(shortPath('/private/tmp/scratch/a/very/long/downloads/converted'), '…/downloads/converted');
});

test('the trim steps and snaps by the source’s own frames', () => {
  const ntsc = 30000 / 1001;
  assert.equal(stepRate({ video: 'h264', fps: ntsc }), ntsc);
  // No frame rate to go by: hundredths, never an assumed 30 or 25.
  assert.equal(stepRate({ video: 'h264', fps: null }), 100);
  assert.equal(stepRate({ video: null, fps: null }), 100);
  // The frame showing at a time, and steps that land just inside the next frame.
  assert.equal(frameAt(1, ntsc), 29);
  const next = stepFrom(1, ntsc, 6, 1);
  assert.equal(frameAt(next, ntsc), 30);
  assert.ok(next > 30 / ntsc && next < 31 / ntsc);
  assert.equal(frameAt(stepFrom(next, ntsc, 6, -1), ntsc), 29);
  // A second ahead: the frame showing a second later (30 frames are 1.001 s); never past the last
  // frame or before the first.
  assert.equal(frameAt(stepFrom(next, ntsc, 6, 0, 1), ntsc), 60);
  assert.equal(frameAt(stepFrom(1.5, ntsc, 6, 0, 1), ntsc), 74);
  assert.equal(frameAt(stepFrom(5.99, ntsc, 6, 5), ntsc), 179);
  assert.equal(frameAt(stepFrom(0, ntsc, 6, -3), ntsc), 0);
  // The minimum clip is a tenth of a second in whole frames.
  assert.equal(minClip(ntsc, 6), 3 / ntsc);
  assert.equal(minClip(25, 6), 0.12);
  assert.equal(minClip(100, 0.05), 0.05);
  // Boundaries are stored in milliseconds, rounded down, so the cut never starts after its frame.
  assert.equal(boundaryValue(15 / ntsc, 6), '0.5');
  assert.equal(boundaryValue(2 / ntsc, 6), '0.066');
  assert.equal(boundaryValue(6, 6), '6');
  // I and O: the frame showing becomes the first and the last one kept.
  const trim = { start: 0, end: 6 };
  const start = inAtPlayhead(stepFrom(2, ntsc, 6), trim, ntsc, 6);
  assert.equal(start, 59 / ntsc);
  const end = outAtPlayhead(stepFrom(4, ntsc, 6), { start, end: 6 }, ntsc, 6);
  assert.equal(end, 120 / ntsc);
  assert.equal(framesBetween(start, end, ntsc), 61);
  assert.equal(frameAt(firstKept({ start: Number(boundaryValue(start, 6)), end }, ntsc), ntsc), 59);
  assert.equal(frameAt(lastKept({ start, end: Number(boundaryValue(end, 6)) }, ntsc), ntsc), 119);
  // The handles never cross: each keeps the minimum clip from the other.
  assert.equal(trimIn(5, { start: 0, end: 2 }, ntsc, 6), 2 - 3 / ntsc + 1e-9);
  assert.equal(trimOut(0, { start: 1, end: 6 }, ntsc, 6), 1 + 3 / ntsc - 1e-9);
  // Half a frame from the end is the end.
  assert.equal(trimOut(5.99, { start: 0, end: 4 }, ntsc, 6), 6);
});

test('trim fields read seconds, minutes and hours', () => {
  assert.equal(parseTime('83.5'), 83.5);
  assert.equal(parseTime('1:23.5'), 83.5);
  assert.equal(parseTime('1:02:03.25'), 3723.25);
  assert.equal(parseTime(' 0,5 '), 0.5);
  assert.equal(parseTime('0:00.50'), 0.5);
  for (const bad of ['', 'abc', '1:2:3:4', '1.5:20', '-2', '.', '1:']) assert.equal(parseTime(bad), null, bad);
  assert.equal(modKey('MacIntel'), '⌘');
  assert.equal(modKey('Win32'), 'Ctrl+');
});

test('the ruler never lets labels meet or run off the end, and fills in minor ticks', () => {
  assert.equal(rulerLabel(2.7, 0.5), '0:02.7');
  assert.equal(rulerLabel(0.95, 0.05), '0:00.95');
  assert.equal(rulerLabel(3725, 300), '1:02:05');
  for (const [duration, width] of [
    [6, 300],
    [6, 1040],
    [3725, 520],
    [0.4, 900],
    [7200, 1600],
  ]) {
    const { step, ticks, labelled, minor } = rulerTicks(duration, width);
    const shown = ticks.filter((_, i) => labelled[i]);
    for (let i = 1; i < shown.length; i++) {
      const gap = ((shown[i] - shown[i - 1]) / duration) * width;
      assert.ok(gap >= 7 + rulerLabel(shown[i - 1], step).length * 6.7, duration + ' s at ' + width + ' px');
    }
    const last = shown[shown.length - 1];
    assert.ok((last / duration) * width + 7 + rulerLabel(last, step).length * 6.7 <= width + 0.5);
    for (let i = 1; i < minor.length; i++) assert.ok(((minor[i] - minor[i - 1]) / duration) * width >= 5.9);
  }
  assert.deepEqual(rulerTicks(2, 400, 72).minor.slice(0, 4), [0.05, 0.1, 0.15, 0.2]);
});

test('only a source the window cannot decode turns playback into frames', () => {
  const refusal = (name: string) => Object.assign(new Error(name), { name });
  assert.equal(cannotPlay(refusal('NotSupportedError')), true);
  // A play() interrupted by a pause or frame step while it waited for data, or by a new source.
  assert.equal(cannotPlay(refusal('AbortError')), false);
  // Playback the window does not allow before a gesture: the source itself plays.
  assert.equal(cannotPlay(refusal('NotAllowedError')), false);
  assert.equal(cannotPlay(undefined), false);
  assert.equal(cannotPlay('NotSupportedError'), false);
});

test('a refused Stop is news only while the export is still encoding', async () => {
  // The export ended a moment after the refusal (it was saved as Stop crossed its end): not news.
  let status: string | undefined = 'converting';
  setTimeout(() => (status = 'completed'), 30);
  assert.equal(await stillEncoding(() => status, 1000, 10), false);
  // Already ended, or gone from the list: not news, and no wait.
  const started = Date.now();
  assert.equal(await stillEncoding(() => 'error', 1000, 10), false);
  assert.equal(await stillEncoding(() => undefined, 1000, 10), false);
  assert.ok(Date.now() - started < 100);
  // Still encoding after the wait: the refusal is shown.
  assert.equal(await stillEncoding(() => 'converting', 50, 10), true);
});

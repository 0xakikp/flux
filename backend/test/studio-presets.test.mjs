// Build the backend first. Media Studio's presets, trim accuracy, Stop, and its error states,
// with real FFmpeg and ffprobe on tiny lavfi fixtures and a disposable FLUX engine. The export
// bodies come from the interface's own model (frontend/src/studioModel.ts), so what is tested is
// exactly what the Studio sends.
import './isolation-guard.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { authEnv } from './auth-env.mjs';
import { scratchDir } from './scratch.mjs';
import {
  exportEstimate,
  exportFailure,
  spaceProblem,
  spareBytes,
  studioMessages,
  toolReason,
} from '../dist/services/media-studio.js';
import {
  boundaryValue,
  exportBody,
  outputSize,
  presetPlan,
  presets,
  stepRate,
} from '../../frontend/src/studioModel.ts';

test('export failures read as sentences, without paths or logins, and the disk check refuses in time', () => {
  // FFmpeg's component prefixes go, the engine's paths become the file's name.
  assert.equal(
    toolReason('[aac @ 0x7fb2c0004c80] Too many bits\n/tmp/flux-media-x/input: Invalid data found when processing input\n', {
      '/tmp/flux-media-x/input': 'Harbour walk.mp4',
    }),
    'Too many bits Harbour walk.mp4: Invalid data found when processing input',
  );
  // A proxy login in a tool's output never reaches the message.
  const leaked = exportFailure('Error opening input http://alice:hunter22@10.0.0.2:8080/a.mp4: Connection refused', 1);
  assert.ok(!leaked.includes('hunter22') && !leaked.includes('alice'), leaked);
  assert.match(leaked, /^FFmpeg could not finish this export: .*\*\*\*@10\.0\.0\.2.*export again\.$/);
  assert.equal(exportFailure('av_interleaved_write_frame(): No space left on device\n', 1), studioMessages.diskFull);
  assert.match(exportFailure('', 255), /stopped \(code 255\) without saying why/);
  // PCM is exact; compressed formats take at most twice the source's rate.
  const info = { size: 1_000_000, duration: 10, bitRate: 800_000, sampleRate: 48000, channels: 2 };
  assert.equal(exportEstimate(info, 'wav', 3), 48000 * 2 * 2 * 3);
  assert.equal(exportEstimate(info, 'mp4', 3), (2 * 800_000 * 3) / 8);
  assert.equal(spaceProblem(spareBytes + 600_000, 600_000), null);
  assert.match(spaceProblem(spareBytes + 599_999, 600_000), /^Not enough disk space: 65 MB is free where exports are saved\./);
});

test(
  'every preset exports valid media at the trimmed length, and Stop and the error states hold',
  { timeout: 240000 },
  async (t) => {
    const dir = await scratchDir('flux-studio-presets-');
    const ff = (args) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args]);
    const probe = (path) =>
      JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-of', 'json', '-show_streams', '-show_format', path]));
    // Four seconds at NTSC's 30000/1001, stereo AAC at 48 kHz: frame times that are not round.
    const clip = join(dir, 'Harbour walk.mp4');
    ff([
      '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30000/1001:d=4',
      '-f', 'lavfi', '-i', 'sine=f=330:d=4:sample_rate=48000',
      '-ac', '2', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip,
    ]);
    // Larger than 720 on its short side, so Compact WebM scales it.
    const wide = join(dir, 'Wide shot.mp4');
    ff(['-f', 'lavfi', '-i', 'testsrc2=s=1600x900:r=10:d=1', '-f', 'lavfi', '-i', 'sine=d=1', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', wide]);
    // Long and large enough to still be encoding when it is stopped.
    const long = join(dir, 'Long take.mp4');
    ff(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=20', '-c:v', 'libx264', '-preset', 'ultrafast', long]);
    // A working folder an engine killed mid-export left behind: the next engine removes it.
    await mkdir(join(dir, 'converted', '.flux-export-left'), { recursive: true });
    await writeFile(join(dir, 'converted', '.flux-export-left', 'output.mp4'), 'partial');

    const socket = createServer();
    socket.listen(0, '127.0.0.1');
    await once(socket, 'listening');
    const port = socket.address().port;
    await new Promise((r) => socket.close(r));
    const api = 'http://127.0.0.1:' + port + '/api/v1';
    const child = spawn(process.execPath, ['backend/dist/index.js'], {
      env: { ...process.env, ...authEnv, HOME: dir, DOWNLOAD_DIR: dir, PORT: String(port), HOST: '127.0.0.1' },
      stdio: 'ignore',
    });
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        const stopped = once(child, 'exit');
        child.kill();
        await stopped;
      }
    });
    for (let i = 0; i < 80 && !(await fetch(api + '/health').then((r) => r.ok).catch(() => false)); i++)
      await delay(100);
    async function call(path, method = 'GET', body) {
      const r = await fetch(api + path, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: r.status, body: await r.json() };
    }
    async function request(path, method, body) {
      const r = await call(path, method, body);
      assert.ok(r.status < 300, path + ' ' + JSON.stringify(r.body));
      return r.body;
    }
    async function load(name, bytes) {
      return fetch(api + '/convert/source?name=' + encodeURIComponent(name), {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: bytes,
      }).then(async (r) => ({ status: r.status, body: await r.json() }));
    }
    async function settled(job) {
      for (let i = 0; i < 600; i++) {
        const j = await request('/downloads/' + job.id);
        if (j.status !== 'converting') return j;
        await delay(50);
      }
      throw Error('Timed out waiting for ' + job.id);
    }
    assert.deepEqual(await readdir(join(dir, 'converted')), [], 'the partial folder of an earlier engine');

    const { formats } = await request('/convert/formats');
    const src = (await load('Harbour walk.mp4', await readFile(clip))).body;
    assert.ok(Math.abs(src.fps - 30000 / 1001) < 1e-9, 'the exact frame rate, not a rounded one: ' + src.fps);
    const rate = stepRate(src);
    // Frames 15 to 104 kept: 90 frames, 3.003 s, as the trim fields hold the boundaries.
    const start = boundaryValue(15 / rate, src.duration),
      end = boundaryValue(105 / rate, src.duration);
    const length = 90 / rate;
    const base = {
      tool: 'Convert',
      format: 'mp4',
      quality: 'medium',
      start,
      end,
      crop: { ratio: '9:16', zoom: 1, x: 0.5, y: 0.5 },
      scale: null,
    };
    const codecNames = { libx264: 'h264', 'libvpx-vp9': 'vp9', mpeg4: 'mpeg4', aac: 'aac', libopus: 'opus', libmp3lame: 'mp3', flac: 'flac', pcm_s16le: 'pcm_s16le', pcm_s16be: 'pcm_s16be' };
    const containers = {
      mp4: ['mov,mp4,m4a,3gp,3g2,mj2', 'isom'],
      mov: ['mov,mp4,m4a,3gp,3g2,mj2', 'qt  '],
      m4a: ['mov,mp4,m4a,3gp,3g2,mj2', 'M4A '],
      webm: ['matroska,webm'],
      mp3: ['mp3'],
      opus: ['ogg'],
      flac: ['flac'],
      wav: ['wav'],
    };
    async function check(preset, source, plan, expectedLength) {
      const body = exportBody(source, plan, formats, plan.format);
      const job = await settled(await request('/convert', 'POST', body));
      assert.equal(job.status, 'completed', preset.id + ': ' + job.error);
      const info = probe(job.outputPath);
      const [name, brand] = containers[plan.format];
      assert.equal(info.format.format_name, name, preset.id + ' container');
      if (brand) assert.equal(info.format.tags?.major_brand, brand, preset.id + ' brand');
      const format = formats.find((f) => f.id === plan.format);
      const video = info.streams.find((s) => s.codec_type === 'video');
      const audio = info.streams.find((s) => s.codec_type === 'audio');
      assert.equal(audio?.codec_name, codecNames[format.audio], preset.id + ' audio codec');
      if (format.type === 'video') {
        assert.equal(video?.codec_name, codecNames[format.video], preset.id + ' video codec');
        const size = outputSize(source, plan, 'video');
        assert.deepEqual([video.width, video.height], [size.width, size.height], preset.id + ' size');
        if (plan.tool === 'Reframe') {
          const [p, q] = plan.crop.ratio.split(':').map(Number);
          assert.equal(video.width * q, video.height * p, preset.id + ' crop ratio');
        }
      } else assert.equal(video, undefined, preset.id + ' has no picture');
      const seconds = Number(info.format.duration);
      // Within one frame of the trim (and the picture alone within a frame when its stream says).
      // MP3 codes 1152 samples at a time, and its encoder delay and end padding span up to two of
      // those frames; FFmpeg builds that write no gapless header (Ubuntu's 6.1) count them in the
      // length, so an MP3 may be up to two MP3 frames longer.
      const mp3Padding = audio?.codec_name === 'mp3' ? (2 * 1152) / Number(audio.sample_rate) : 0;
      assert.ok(Math.abs(seconds - expectedLength) <= 1 / rate + mp3Padding + 1e-6, preset.id + ': ' + seconds + ' s for ' + expectedLength);
      if (video?.nb_frames) assert.ok(Math.abs(Number(video.nb_frames) - Math.round(expectedLength * rate)) <= 1, preset.id + ' frames ' + video.nb_frames);
      return { job, info, seconds };
    }
    const results = {};
    for (const preset of presets) {
      const plan = presetPlan(preset, base, src);
      results[preset.id] = await check(preset, src, plan, length);
    }
    assert.equal(Object.keys(results).length, presets.length);
    // The measured lengths, for the test report.
    t.diagnostic(
      'trim ' + length.toFixed(4) + ' s: ' +
        Object.entries(results).map(([id, r]) => id + ' ' + r.seconds.toFixed(4)).join(', '),
    );

    // Compact WebM brings a source larger than 720 down to 720, as the inspector says.
    const big = (await load('Wide shot.mp4', await readFile(wide))).body;
    const compact = presets.find((p) => p.id === 'compact');
    const compactPlan = presetPlan(compact, { ...base, start: '0', end: String(big.duration) }, big);
    assert.equal(compactPlan.scale, 720);
    const scaled = await check(compact, big, compactPlan, big.duration);
    assert.deepEqual([scaled.info.streams[0].width, scaled.info.streams[0].height], [1280, 720]);

    // A name already taken: the second export is saved beside the first, which is left alone.
    const web = presets.find((p) => p.id === 'web');
    const first = results.web.job;
    const before = await readFile(first.outputPath);
    const again = await settled(await request('/convert', 'POST', exportBody(src, presetPlan(web, base, src), formats, 'mp4')));
    assert.equal(again.status, 'completed');
    assert.equal(again.filename, first.filename.replace(/\.mp4$/, ' (1).mp4'));
    assert.deepEqual(await readFile(first.outputPath), before);
    const log = await request('/downloads/' + again.id + '/logs');
    assert.ok(JSON.stringify(log).includes('was already in the converted folder'), JSON.stringify(log).slice(0, 400));

    // Stop: FFmpeg's process group ends, the partial file goes, and exporting again works.
    const takes = (await load('Long take.mp4', await readFile(long))).body;
    const running = await request('/convert', 'POST', { sourceId: takes.id, outputFormat: 'webm', quality: 'high' });
    for (let i = 0; i < 100 && (await request('/downloads/' + running.id)).progress <= 0; i++) await delay(50);
    const encoders = () =>
      execFileSync('ps', ['-axo', 'pid=,command=']).toString().split('\n').filter((l) => l.includes('ffmpeg') && l.includes(dir));
    assert.ok(encoders().length > 0, 'FFmpeg is encoding');
    assert.equal((await call('/downloads/' + running.id + '/cancel', 'POST')).status, 200);
    const stopped = await settled(running);
    assert.equal(stopped.error, 'Cancelled by user');
    for (let i = 0; i < 40 && encoders().length; i++) await delay(100);
    assert.deepEqual(encoders(), [], 'no FFmpeg left from the stopped export');
    const left = await readdir(join(dir, 'converted'));
    assert.ok(!left.some((n) => n.startsWith('.flux-export-') || n.startsWith('Long take')), left.join(', '));
    const retried = await settled(await request('/convert', 'POST', { sourceId: takes.id, outputFormat: 'mp4', start: 0, end: 1 }));
    assert.equal(retried.status, 'completed', retried.error);

    // An unreadable file: a clear reason, the file's name and no engine path.
    const broken = await load('Broken.mp4', Buffer.alloc(4096, 7));
    assert.equal(broken.status, 400);
    assert.match(broken.body.message, /^FFmpeg cannot read Broken\.mp4: the file is damaged, or not an audio or video format it knows.*Choose another file\.$/);
    assert.ok(!/flux-media-|\/input/.test(broken.body.message), broken.body.message);

    // A source that was moved after it was opened: frames, exports and opening it again say so.
    const mp3 = results.podcast.job;
    const moved = await request('/convert/source/download', 'POST', { id: mp3.id });
    await rename(mp3.outputPath, mp3.outputPath + '.moved');
    const exported = await call('/convert', 'POST', { sourceId: moved.id, outputFormat: 'wav' });
    assert.equal(exported.status, 400);
    assert.equal(exported.body.message, studioMessages.missing);
    const reopened = await call('/convert/source/download', 'POST', { id: mp3.id });
    assert.equal(reopened.status, 400);
    assert.equal(reopened.body.message, studioMessages.missing);
    await rename(mp3.outputPath + '.moved', mp3.outputPath);

    // FFmpeg failing on the source mid-export: its reason, with the file's name, and the record says so.
    const spoiledJob = await settled(await request('/convert', 'POST', { sourceId: src.id, outputFormat: 'mp4', start: 0, end: 1 }));
    const spoiledSource = await request('/convert/source/download', 'POST', { id: spoiledJob.id });
    await writeFile(spoiledJob.outputPath, Buffer.alloc((await stat(spoiledJob.outputPath)).size, 3));
    const failed = await settled(await request('/convert', 'POST', { sourceId: spoiledSource.id, outputFormat: 'mp3' }));
    assert.equal(failed.status, 'error');
    assert.match(failed.error, /^FFmpeg could not finish this export: .+\. Change the settings and export again\.$/);
    assert.ok(!failed.error.includes(dir), failed.error);

    // A source the engine has forgotten (after a restart) reads as such, and GET tells.
    assert.equal((await call('/convert/source/' + src.id)).status, 200);
    await request('/convert/source/' + src.id, 'DELETE');
    const gone = await call('/convert/source/' + src.id);
    assert.equal(gone.status, 404);
    assert.match(gone.body.message, /no longer has this source open.*Open it again\./);
  },
);

// Build the backend first. Media Studio's timeline and inspector data: the waveform, source
// metadata, timeline thumbnails, the encoder catalog, output sizes and stopping an export.
// Uses real FFmpeg and ffprobe, synthetic media and a disposable FLUX engine.
import './isolation-guard.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { authEnv } from './auth-env.mjs';
import { scratchDir } from './scratch.mjs';
import { PeakReducer, foldLevels } from '../dist/utils/peaks.js';

const samples = (...values) => {
  const buffer = Buffer.alloc(values.length * 2);
  values.forEach((v, i) => buffer.writeInt16LE(v, i * 2));
  return buffer;
};

test('waveform buckets hold the peak and rms of their samples, across split chunks', () => {
  const reducer = new PeakReducer(4, 2);
  const bytes = samples(0, 16384, -32768, 8192);
  // Chunks that split samples in half.
  for (const [from, to] of [
    [0, 3],
    [3, 5],
    [5, 8],
  ])
    reducer.push(bytes.subarray(from, to));
  const { peak, rms, frames } = reducer.result();
  assert.equal(frames, 4);
  assert.deepEqual(peak, [0.5, 1]);
  assert.deepEqual(rms, [0.3536, 0.7289]);
  // Samples past the expected total (a duration read short) fold into the last bucket.
  const long = new PeakReducer(2, 2);
  long.push(samples(100, 200, 32767));
  assert.equal(long.result().peak[1], 1);
  // Interleaved channels share a frame: the louder channel sets the peak, and both the rms.
  const stereo = new PeakReducer(2, 2, 2);
  stereo.push(samples(16384, -8192, 0, 32767));
  assert.deepEqual(stereo.result().peak, [0.5, 1]);
  assert.deepEqual(stereo.result().rms, [0.3953, 0.7071]);
  // Folding keeps the largest peak and the rms of all the samples merged.
  assert.deepEqual(foldLevels({ peak: [0.5, 1, 0.25, 0], rms: [0.3, 0.4, 0, 0] }, 2), {
    peak: [1, 0.25],
    rms: [0.3536, 0],
  });
  assert.deepEqual(foldLevels({ peak: [0.5], rms: [0.3] }, 4), { peak: [0.5], rms: [0.3] });
  // Buckets that receive nothing stay silent.
  const short = new PeakReducer(10, 5);
  short.push(samples(32767));
  assert.deepEqual(short.result().peak.slice(1), [0, 0, 0, 0]);
});

test('a waveform decode that runs out of time says so', { timeout: 60000 }, async () => {
  const { probe, waveform } = await import('../dist/services/media-studio.js');
  const dir = await scratchDir('flux-studio-wave-');
  const path = join(dir, 'tone.m4a');
  execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=2', '-c:a', 'aac', path]);
  const info = await probe(path, 'tone.m4a');
  const levels = await waveform(path, info);
  assert.equal(levels.points, 4000);
  assert.ok(Math.abs(levels.frames - 16000) < 200, 'two seconds at 8 kHz, got ' + levels.frames);
  // FFmpeg stopped by the time limit, not a decoding failure.
  await assert.rejects(waveform(path, info, undefined, 1), /took longer than 0 s, so there is no waveform/);
  // Stopped because the engine is closing: not reported as a time limit.
  const closing = new AbortController();
  closing.abort();
  await assert.rejects(waveform(path, info, closing.signal), (err) => !/took longer/.test(err.message));
});

test(
  'Media Studio serves waveforms, metadata, thumbnails, sizes and stops exports',
  { timeout: 120000 },
  async (t) => {
    const dir = await scratchDir('flux-studio-media-');
    const ff = (args) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args]);
    const probe = (path) =>
      JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-of', 'json', '-show_streams', '-show_format', path]));
    // Two seconds of silence, then two of a 440 Hz tone at 0.8 of full scale, in stereo.
    const clip = join(dir, 'Tone study.mp4');
    ff([
      '-f',
      'lavfi',
      '-i',
      'testsrc=s=320x180:r=25:d=4',
      '-f',
      'lavfi',
      '-i',
      "aevalsrc='if(lt(t,2),0,0.8*sin(2*PI*440*t))|if(lt(t,2),0,0.8*sin(2*PI*440*t))':s=44100:d=4",
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-shortest',
      clip,
    ]);
    // A longer, larger clip so an export is still running when it is stopped.
    const long = join(dir, 'Long take.mp4');
    ff(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=20', '-c:v', 'libx264', '-preset', 'ultrafast', long]);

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
    async function request(path, method = 'GET', body) {
      const r = await fetch(api + path, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const result = await r.json();
      assert.ok(r.ok, path + ' ' + JSON.stringify(result));
      return result;
    }
    async function load(name, path) {
      const r = await fetch(api + '/convert/source?name=' + encodeURIComponent(name), {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: await readFile(path),
      });
      assert.equal(r.status, 201);
      return r.json();
    }
    async function settled(job) {
      for (let i = 0; i < 300; i++) {
        const j = await request('/downloads/' + job.id);
        if (j.status !== 'converting') return j;
        await delay(50);
      }
      throw Error('Timed out waiting for ' + job.id);
    }

    // Metadata comes straight from ffprobe.
    const src = await load('Tone study.mp4', clip);
    const file = probe(clip);
    assert.equal(src.size, (await readFile(clip)).length);
    assert.equal(src.fps, 25);
    assert.equal(src.sampleRate, 44100);
    assert.equal(src.channels, 2);
    assert.equal(src.channelLayout, 'stereo');
    assert.equal(src.bitRate, Number(file.format.bit_rate));
    assert.equal(src.container, file.format.format_long_name);

    // The waveform is the decoded audio: silent, then a tone whose rms is peak / √2.
    const wave = await request('/convert/source/' + src.id + '/waveform?points=40');
    assert.equal(wave.peak.length, 40);
    assert.equal(wave.rms.length, 40);
    assert.ok(Math.abs(wave.duration - src.duration) < 0.001);
    for (let i = 0; i < 19; i++) assert.ok(wave.peak[i] < 0.01, 'silent bucket ' + i + ': ' + wave.peak[i]);
    for (let i = 21; i < 39; i++) {
      assert.ok(wave.peak[i] > 0.72 && wave.peak[i] < 0.9, 'tone bucket ' + i + ': ' + wave.peak[i]);
      assert.ok(Math.abs(wave.rms[i] / wave.peak[i] - Math.SQRT1_2) < 0.05, 'sine rms ' + i);
    }
    assert.deepEqual(await request('/convert/source/' + src.id + '/waveform?points=40'), wave);
    // Every size folds from one decode at full resolution.
    const fine = await request('/convert/source/' + src.id + '/waveform?points=4000');
    assert.equal(fine.peak.length, 4000);
    for (let i = 0; i < 40; i++)
      assert.equal(wave.peak[i], Math.max(...fine.peak.slice(i * 100, i * 100 + 100)), 'folded peak ' + i);
    for (const points of ['8', '4001', '1.5', 'many'])
      assert.equal((await fetch(api + '/convert/source/' + src.id + '/waveform?points=' + points)).status, 400);
    const silent = await load('Long take.mp4', long);
    assert.equal(silent.audio, null);
    assert.equal(silent.sampleRate, null);
    assert.equal((await fetch(api + '/convert/source/' + silent.id + '/waveform')).status, 400);

    // Timeline thumbnails: a narrower frame on request, within bounds.
    const thumb = await fetch(api + '/convert/source/' + src.id + '/frame?at=1&width=160');
    assert.equal(thumb.status, 200);
    const thumbPath = join(dir, 'thumb.jpg');
    await writeFile(thumbPath, Buffer.from(await thumb.arrayBuffer()));
    const thumbVideo = probe(thumbPath).streams[0];
    assert.deepEqual([thumbVideo.width, thumbVideo.height], [160, 90]);
    for (const width of ['20', '2000', '100.5'])
      assert.equal((await fetch(api + '/convert/source/' + src.id + '/frame?at=1&width=' + width)).status, 400);

    // The catalog names the encoders and what each quality means to them.
    const catalog = await request('/convert/formats');
    assert.deepEqual(catalog.qualities.medium, { crf: 23, mpeg4: 4, audioBitrate: '192k' });
    assert.deepEqual(catalog.qualities.high.crf, 18);
    const mp4 = catalog.formats.find((f) => f.id === 'mp4');
    assert.deepEqual(mp4, { id: 'mp4', type: 'video', video: 'libx264', audio: 'aac' });
    assert.equal(catalog.formats.find((f) => f.id === 'mp3').video, null);

    // An output size scales after the crop, with an even width as the inspector predicts.
    const sized = await settled(
      await request('/convert', 'POST', { sourceId: src.id, outputFormat: 'mp4', resolution: '-2:120' }),
    );
    assert.equal(sized.status, 'completed', sized.error);
    const sizedVideo = probe(sized.outputPath).streams.find((s) => s.codec_type === 'video');
    assert.deepEqual([sizedVideo.width, sizedVideo.height], [214, 120]);
    // A trim applies to a video export too.
    const trimmed = await settled(
      await request('/convert', 'POST', { sourceId: src.id, outputFormat: 'mp4', start: 1, end: 3 }),
    );
    assert.equal(trimmed.status, 'completed', trimmed.error);
    assert.ok(Math.abs(Number(probe(trimmed.outputPath).format.duration) - 2) < 0.15);

    // Stop: FFmpeg ends, nothing is published and the record says so.
    const running = await request('/convert', 'POST', { sourceId: silent.id, outputFormat: 'webm', quality: 'high' });
    assert.equal(running.status, 'converting');
    assert.deepEqual(await request('/downloads/' + running.id + '/cancel', 'POST'), { success: true });
    const stopped = await settled(running);
    assert.equal(stopped.status, 'error');
    assert.equal(stopped.error, 'Cancelled by user');
    await delay(400);
    assert.equal((await request('/downloads/' + running.id)).status, 'error');
    const converted = await readdir(join(dir, 'converted'));
    assert.ok(!converted.some((name) => name.startsWith('Long take')), converted.join(', '));
    assert.ok(!converted.some((name) => name.startsWith('.flux-export-')), converted.join(', '));
    // Only an export that is still encoding can be stopped.
    assert.equal((await fetch(api + '/downloads/' + running.id + '/cancel', { method: 'POST' })).status, 404);
    assert.equal((await fetch(api + '/downloads/' + sized.id + '/cancel', { method: 'POST' })).status, 404);
    assert.equal((await request('/downloads/' + sized.id)).status, 'completed');
  },
);

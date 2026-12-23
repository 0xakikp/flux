// Build the backend first. Uses actual FFmpeg, ffprobe and a disposable FLUX engine.
import test from 'node:test';
import { authEnv } from './auth-env.mjs';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

test(
  'Media Studio exports, trims, frames, preserves names and sources',
  { timeout: 100000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'flux-media-test-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const source = join(dir, 'Field study.mp4');
    const ff = (args) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', ...args]);
    ff([
      '-f',
      'lavfi',
      '-i',
      'color=red:s=320x180:r=12:d=2',
      '-f',
      'lavfi',
      '-i',
      'sine=duration=2:frequency=300',
      '-vf',
      'drawbox=x=160:y=0:w=160:h=180:color=blue:t=fill',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      '-shortest',
      source,
    ]);
    const original = await readFile(source);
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
    for (
      let i = 0;
      i < 80 &&
      !(await fetch(api + '/health')
        .then((r) => r.ok)
        .catch(() => false));
      i++
    )
      await delay(100);
    async function request(path, method = 'GET', body) {
      const r = await fetch(api + path, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const result = await r.json();
      assert.ok(r.ok, JSON.stringify(result));
      return result;
    }
    async function load(name, bytes) {
      const r = await fetch(api + '/convert/source?name=' + encodeURIComponent(name), {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: bytes,
      });
      assert.equal(r.status, 201);
      return r.json();
    }
    const src = await load('Field study.mp4', original);
    assert.deepEqual(
      [src.width, src.height, src.duration, src.video, src.audio],
      [320, 180, 2, 'h264', 'aac'],
    );
    const frame = await fetch(api + '/convert/source/' + src.id + '/frame?at=0.5');
    assert.equal(frame.status, 200);
    assert.equal(Buffer.from(await frame.arrayBuffer()).readUInt16BE(0), 0xffd8);
    async function finished(job) {
      for (let i = 0; i < 160; i++) {
        const j = await request('/downloads/' + job.id);
        if (j.status === 'error') throw Error(j.error);
        if (j.status === 'completed') {
          assert.ok(j.size > 0 && j.progress === 100 && j.downloaded === j.size);
          return j;
        }
        await delay(60);
      }
      throw Error('Timed out waiting for ' + job.id);
    }
    function inspect(path) {
      return JSON.parse(
        execFileSync('ffprobe', ['-v', 'error', '-of', 'json', '-show_streams', '-show_format', path]),
      );
    }
    const all = await request('/convert/formats');
    assert.ok(all.formats.length >= 12);
    let mp3;
    for (const { id, type } of all.formats) {
      const job = await finished(
        await request('/convert', 'POST', { sourceId: src.id, outputFormat: id }),
      );
      assert.equal(job.filename, 'Field study.' + id);
      const info = inspect(job.outputPath);
      assert.equal(
        info.streams.some((s) => s.codec_type === 'video'),
        type === 'video',
      );
      assert.ok(info.streams.some((s) => s.codec_type === 'audio'));
      if (id === 'mp3') mp3 = job;
    }
    const audio = await request('/convert/source/download', 'POST', { id: mp3.id });
    const trimmed = await finished(
      await request('/convert', 'POST', {
        sourceId: audio.id,
        outputFormat: 'mp3',
        start: 0.4,
        end: 1.4,
      }),
    );
    assert.ok(Math.abs(Number(inspect(trimmed.outputPath).format.duration) - 1) < 0.1);
    const crops = await Promise.all(
      [0, 1].map((x) =>
        request('/convert', 'POST', {
          sourceId: src.id,
          outputFormat: 'mp4',
          crop: { ratio: '9:16', zoom: 1.2, x, y: 0.5 },
        }),
      ),
    );
    await request('/convert/source/' + src.id, 'DELETE');
    const outputs = await Promise.all(crops.map(finished));
    assert.notEqual(outputs[0].filename, outputs[1].filename);
    for (const [i, file] of outputs.entries()) {
      const video = inspect(file.outputPath).streams.find((s) => s.codec_type === 'video');
      assert.equal(video.width * 16, video.height * 9);
      const pixels = ff([
        '-i',
        file.outputPath,
        '-frames:v',
        '1',
        '-vf',
        'scale=1:1',
        '-pix_fmt',
        'rgb24',
        '-f',
        'rawvideo',
        'pipe:1',
      ]);
      assert.ok(pixels[i === 0 ? 0 : 2] > 200 && pixels[i === 0 ? 2 : 0] < 30);
    }
    // Phone cameras often store portrait orientation in the display matrix.
    const portraitPath = join(dir, 'Phone recording.mov');
    ff(['-display_rotation', '90', '-i', source, '-map', '0:v', '-c', 'copy', portraitPath]);
    const portrait = await load('Phone recording.mov', await readFile(portraitPath));
    assert.deepEqual([portrait.width, portrait.height, portrait.audio], [180, 320, null]);
    const square = await finished(
      await request('/convert', 'POST', {
        sourceId: portrait.id,
        outputFormat: 'mp4',
        crop: { ratio: '1:1', zoom: 1, x: 0.5, y: 1 },
      }),
    );
    const squareVideo = inspect(square.outputPath).streams[0];
    assert.equal(squareVideo.width, 180);
    assert.equal(squareVideo.height, 180);
    assert.ok(!squareVideo.side_data_list?.some((s) => Number(s.rotation)));
    const invalid = await fetch(api + '/convert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceId: audio.id, outputFormat: 'mp3', start: 2, end: 1 }),
    });
    assert.equal(invalid.status, 400);
    assert.equal((await fetch(api + '/convert/source/' + src.id + '/frame')).status, 404);
    assert.deepEqual(await readFile(source), original);
  },
);

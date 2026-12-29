// Build the backend first. Stop crossing the end of a Media Studio export: a Stop the engine
// answers with success always ends in a stopped export with nothing saved, and an export that is
// saved was never reported as stopped. Uses real FFmpeg, a synthetic clip and a disposable engine.
import './isolation-guard.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { authEnv } from './auth-env.mjs';
import { scratchDir } from './scratch.mjs';

test('a Stop as an export finishes is either honoured or refused, never answered and then overtaken', { timeout: 120000 }, async (t) => {
  const dir = await scratchDir('flux-studio-stop-');
  // A short clip encodes in a moment, so FFmpeg's last progress report comes just before it exits.
  const clip = join(dir, 'Short take.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-f', 'lavfi', '-i', 'testsrc=s=320x180:r=25:d=3', '-c:v', 'libx264', '-preset', 'ultrafast', clip]);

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
  for (let i = 0; i < 80 && !(await fetch(api + '/health').then((r) => r.ok).catch(() => false)); i++) await delay(100);
  const call = async (path, method = 'GET', body) => {
    const r = await fetch(api + path, {
      method,
      headers: body && !(body instanceof Buffer) ? { 'Content-Type': 'application/json' } : body ? { 'Content-Type': 'application/octet-stream' } : undefined,
      body: body instanceof Buffer ? body : body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const source = await call('/convert/source?name=' + encodeURIComponent('Short take.mp4'), 'POST', await readFile(clip));
  assert.ok(source.status < 300, JSON.stringify(source.body));

  // Progress messages as the app hears them.
  const { ticket } = (await call('/auth/ticket')).body;
  const ws = new WebSocket('ws://127.0.0.1:' + port + '/ws/progress?t=' + ticket);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  t.after(() => ws.close());
  const heard = new Map();
  const listeners = new Set();
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    if (message.type !== 'download.progress' || !message.data?.id) return;
    heard.set(message.data.id, message.data);
    for (const listener of listeners) listener(message.data);
  });

  let crossed = 0;
  for (let round = 0; round < 12; round++) {
    const started = await call('/convert', 'POST', { sourceId: source.body.id, outputFormat: 'mp4', quality: 'low' });
    assert.ok(started.status < 300, JSON.stringify(started.body));
    const id = started.body.id;
    // From FFmpeg's last report on, Stop is sent again and again until the export has ended.
    const answers = [];
    let ended = false;
    await new Promise((resolve) => {
      const late = (job) => {
        if (job.id !== id) return;
        if (job.status !== 'converting') ended = true;
        if (job.progress < 90 || answers.length) return;
        listeners.delete(late);
        void (async () => {
          while (!ended && answers.length < 400) answers.push((await call('/downloads/' + id + '/cancel', 'POST')).status);
          resolve();
        })();
      };
      listeners.add(late);
      const known = heard.get(id);
      if (known) late(known);
    });
    // Let the export finish whatever it was doing, then read how it ended.
    await delay(400);
    const final = (await call('/downloads/' + id)).body;
    const saved = (await readdir(join(dir, 'converted'))).filter((name) => final.outputPath && final.outputPath.endsWith(name));
    if (answers.includes(200)) {
      crossed++;
      assert.equal(final.status, 'error', 'a Stop answered with success ended as ' + final.status + ' (answers ' + answers.join(',') + ')');
      assert.equal(final.error, 'Cancelled by user');
      assert.equal(final.outputPath, undefined);
    } else {
      assert.ok(answers.every((code) => code === 404), answers.join(','));
      assert.equal(final.status, 'completed', final.error);
      assert.equal(saved.length, 1);
    }
  }
  // Nothing half-made is left in the folder exports are saved to.
  assert.deepEqual((await readdir(join(dir, 'converted'))).filter((name) => name.startsWith('.flux-export-')), []);
  t.diagnostic(crossed + ' of 12 Stops arrived while FFmpeg finished and were honoured');
});

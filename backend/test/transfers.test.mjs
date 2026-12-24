// Run after npm run build. Tests use independent loopback servers and a temporary download folder.
import { test } from 'node:test';
import { authEnv } from './auth-env.mjs';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile, rename, rm, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}
async function until(read, accept, message, ms = 35000) {
  const start = Date.now();
  let value;
  while (Date.now() - start < ms) {
    value = await read();
    if (accept(value)) return value;
    await delay(100);
  }
  throw new Error(message + ': ' + JSON.stringify(value));
}
test('file and media transfers through the real queue', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'flux-integration-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const buffer = Buffer.alloc(8 * 1024 * 1024);
  for (let i = 0; i < buffer.length; i++) buffer[i] = i % 251;
  const ranges = [];
  let inFlight = 0, peakRanges = 0;
  let flaky = true;
  let lastCookie;
  const source = http.createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/attachment' || path === '/get-name') {
      if (path === '/get-name' && req.method === 'HEAD') {res.writeHead(405).end();return;}
      res.writeHead(200, {'Content-Disposition': "attachment; filename*=UTF-8''R%C3%A9sum%C3%A9%20guide.pdf",'Content-Type':'application/pdf'}).end('named attachment');
      return;
    }
    if (path === '/redirect') {
      res.writeHead(302, { Location: '/guide.pdf' }).end();
      return;
    }
    if (path === '/missing' || (path === '/repair.pdf' && flaky)) {
      res.writeHead(404).end();
      return;
    }
    if (path === '/single.pdf' && !(req.headers['user-agent'] || '').startsWith('curl/')) {
      res.writeHead(403).end();
      return;
    }
    if (path === '/private.pdf') {
      lastCookie = req.headers.cookie;
      if (lastCookie !== 'fixture=yes' || req.headers.referer !== 'https://fixture.example/' ||
          req.headers['user-agent'] !== 'FLUX integration fixture') {
        res.writeHead(403).end();
        return;
      }
    }
    if (path.startsWith('/stream/')) {
      const data = await readFile(join(dir, path)).catch(() => null);
      if (!data) {
        res.writeHead(404).end();
        return;
      }
      res
        .writeHead(200, {
          'Content-Type': path.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : path.endsWith('.mpd') ? 'application/dash+xml' : 'application/octet-stream',
        })
        .end(data);
      return;
    }
    if (!['/slow.bin','/parallel.bin'].includes(path)) {
      res.end('flux test file');
      return;
    }
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    let pos = range ? +range[1] : 0;
    const end = range?.[2] ? +range[2] + 1 : buffer.length;
    if (range) {
      ranges.push(pos);
      res.setHeader('Content-Range', 'bytes ' + pos + '-' + (end - 1) + '/' + buffer.length);
    }
    res.writeHead(range ? 206 : 200, { 'Accept-Ranges': 'bytes', 'Content-Length': end - pos });
    if (req.method==='HEAD') {res.end(); return;}
    if(path==='/parallel.bin') {
      peakRanges=Math.max(peakRanges,++inFlight);
      res.on('close',()=>{inFlight--;});
    }
    const timer = setInterval(() => {
      const next = Math.min(pos + 65536, end);
      res.write(buffer.subarray(pos, next));
      pos = next;
      if (pos === end) res.end();
    }, 28);
    res.on('close', () => clearInterval(timer));
  });
  const sourcePort = await listen(source);
  t.after(() => {
    source.closeAllConnections();
    source.close();
  });
  const base = 'http://127.0.0.1:' + sourcePort;
  const probe = http.createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  const engine = spawn(process.execPath, [new URL('../dist/index.js', import.meta.url).pathname], {
    env: {
      ...process.env,
      ...authEnv,
      // A temporary HOME, so the engine never touches the real ~/.flux.
      HOME: join(dir, 'home'),
      PORT: String(port),
      HOST: '127.0.0.1',
      DOWNLOAD_DIR: join(dir, 'downloads'),
      NODE_ENV: 'production',
      // Legacy KELEX_ names on purpose: they must keep working after the FLUX rename.
      KELEX_MAX_RETRIES: '0',
      KELEX_TOR_DEFAULT: 'false',
      KELEX_DEFAULT_BROWSER: '',
    },
    stdio: 'ignore',
  });
  t.after(async () => {
    if (engine.exitCode === null && engine.signalCode === null) {
      const exited = once(engine, 'exit');
      engine.kill();
      await exited;
    }
  });
  const root = 'http://127.0.0.1:' + port;
  await until(
    () =>
      fetch(root + '/health')
        .then((r) => r.ok)
        .catch(() => false),
    Boolean,
    'Engine did not start',
    6000,
  );
  async function api(path, method = 'GET', body) {
    const res = await fetch(root + '/api/v1/downloads' + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body && JSON.stringify(body),
    });
    const result = await res.json();
    assert.ok(res.ok, JSON.stringify(result));
    return result;
  }
  const add = (path, opts = {}) => api('', 'POST', { url: base + path, ...opts });
  const finish = async (id) => {
    const job = await until(
      () => api('/' + id),
      (j) => ['completed', 'error'].includes(j.status),
      'Transfer did not finish',
    );
    assert.equal(job.status, 'completed', job.error);
    return job;
  };

  await t.test('duplicate, queued pause, resume and signed URL filenames', async () => {
    const job = await add('/guide.pdf?token=fixture');
    assert.equal(job.filename, 'guide.pdf');
    await api('/' + job.id + '/pause', 'POST');
    assert.equal((await add('/guide.pdf?token=fixture')).duplicate, true);
    assert.equal((await api('/' + job.id)).status, 'paused');
    await api('/' + job.id + '/resume', 'POST');
    assert.equal(await readFile((await finish(job.id)).outputPath, 'utf8'), 'flux test file');
    const other = await finish((await add('/guide.pdf?token=different')).id);
    assert.notEqual(other.outputPath, (await api('/' + job.id)).outputPath);
  });
  await t.test('bandwidth profile uses parallel byte ranges and preserves the file',async()=>{
    async function settings(highThroughput) {
      const res=await fetch(root+'/api/v1/system/speed-limit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({limit:'off',highThroughput})});
      assert.equal((await res.json()).highThroughput,highThroughput);
    }
    await settings(true);
    const fast=await finish((await add('/parallel.bin')).id);
    assert.deepEqual(await readFile(fast.outputPath),buffer);
    assert.ok(peakRanges>1,'Peak simultaneous requests: '+peakRanges);
    await settings(false);
    assert.equal((await (await fetch(root+'/api/v1/system/config')).json()).highThroughput,false);
  });
  await t.test('pause an active transfer and resume its partial file', async () => {
    const job = await add('/slow.bin');
    await until(
      () => api('/' + job.id),
      (j) => j.downloaded > 0 && j.status === 'downloading',
      'No progress',
    );
    await api('/' + job.id + '/pause', 'POST');
    await delay(700);
    assert.equal((await api('/' + job.id)).status, 'paused');
    await api('/' + job.id + '/resume', 'POST');
    const done = await finish(job.id);
    assert.deepEqual(await readFile(done.outputPath), buffer);
    assert.ok(
      ranges.some((offset) => offset > 0),
      'expected HTTP range resume',
    );
    // The list leaves the speed history out; the transfer's own record keeps what it measured.
    const { downloads } = await api('');
    assert.ok(downloads.length > 0);
    for (const listed of downloads) assert.ok(!('speedHistory' in listed) && !('uploadHistory' in listed), 'history in the list');
    const record = await api('/' + job.id);
    assert.ok(record.speedHistory.length > 0, 'the record keeps its speed samples');
  });
  await t.test(
    'browser user agent, cookies and referer reach the source and cookies stay out of queue snapshots',
    async () => {
      const job = await add('/private.pdf', {
        referer: 'https://fixture.example/',
        userAgent: 'FLUX integration fixture',
        browserCookies: [{ name: 'fixture', value: 'yes', secure: false, path: '/private.pdf' }],
      });
      await finish(job.id);
      assert.equal(lastCookie, 'fixture=yes');
      assert.doesNotMatch(JSON.stringify(await api('')), /"value":"yes"|fixture=yes/);
      assert.equal(
        await readFile((await finish((await add('/redirect')).id)).outputPath, 'utf8'),
        'flux test file',
      );
    },
  );
  await t.test('fall back to a single connection when segmented transport is refused', async () => {
    const done = await finish((await add('/single.pdf')).id);
    assert.equal(done.connections, 1);
    assert.equal(await readFile(done.outputPath, 'utf8'), 'flux test file');
  });
  await t.test('retry a failed link after the source recovers', async () => {
    const job = await add('/repair.pdf');
    await until(
      () => api('/' + job.id),
      (j) => j.status === 'error',
      'Expected HTTP error',
    );
    flaky = false;
    await api('/' + job.id + '/retry', 'POST');
    await finish(job.id);
  });
  await t.test('batch actions respect selected IDs, live statuses and explicit disk deletion', async () => {
    const batch = (action, ids, deleteFileIds = []) => api('/batch', 'POST', { action, ids, deleteFileIds });
    const keep = await finish((await add('/keep-selection.pdf')).id);
    const erase = await finish((await add('/delete-selection.pdf')).id);
    const other = await finish((await add('/outside-selection.pdf')).id);
    const retry = await batch('retry', [keep.id, keep.id]);
    assert.equal(retry.updated.length, 0);
    assert.equal(retry.skipped.length, 1);
    const invalid = await fetch(root + '/api/v1/downloads/batch', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'remove', ids: [keep.id], deleteFileIds: [other.id] }),
    });
    assert.equal(invalid.status, 400);

    const result = await batch('remove', [keep.id, erase.id, keep.id, 'already-gone'], [erase.id]);
    assert.deepEqual(result.updated, [keep.id, erase.id]);
    assert.deepEqual(result.skipped.map(x => x.id), ['already-gone']);
    assert.ok((await stat(keep.outputPath)).isFile());
    await assert.rejects(stat(erase.outputPath), { code: 'ENOENT' });
    assert.equal((await api('/' + other.id)).status, 'completed');
    // A folder at the saved path is never recursively deleted.
    await rename(other.outputPath, other.outputPath + '.saved');
    await mkdir(other.outputPath);
    const refused = await batch('remove', [other.id], [other.id]);
    assert.deepEqual(refused.updated, []);
    assert.match(refused.skipped[0].reason, /folder/i);
    assert.equal((await api('/' + other.id)).status, 'completed');
    assert.deepEqual((await batch('remove', [other.id])).updated, [other.id]);
    assert.ok((await stat(other.outputPath)).isDirectory());

    const active = await add('/slow.bin');
    assert.deepEqual((await batch('pause', [active.id])).updated, [active.id]);
    assert.deepEqual((await batch('resume', [active.id])).updated, [active.id]);
    const partial = await until(() => api('/' + active.id), j => j.downloaded > 0, 'Waiting for partial file');
    assert.deepEqual((await batch('remove', [active.id])).updated, [active.id]);
    assert.ok((await stat(partial.outputPath)).size > 0);
    assert.equal((await api('')).downloads.some(j => j.id === active.id), false);

    const failed = await add('/missing');
    await until(() => api('/' + failed.id), j => j.status === 'error', 'Waiting for failed transfer');
    assert.deepEqual((await batch('retry', [failed.id])).updated, [failed.id]);
    await batch('remove', [failed.id]);
  });

  await t.test('reject an untrusted certificate through both file transports', async () => {
    const key = join(dir, 'key.pem'),
      cert = join(dir, 'cert.pem');
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=localhost',
        '-keyout',
        key,
        '-out',
        cert,
      ],
      { stdio: 'ignore' },
    );
    const server = https.createServer(
      { key: await readFile(key), cert: await readFile(cert) },
      (_, res) => res.end('unexpected'),
    );
    const tlsPort = await listen(server);
    try {
      const job = await api('', 'POST', { url: 'https://localhost:' + tlsPort + '/untrusted.pdf' });
      const failed = await until(
        () => api('/' + job.id),
        (j) => j.status === 'error',
        'Expected certificate failure',
      );
      assert.match(failed.error, /certificate|ssl/i);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
  await t.test('preview and save the server filename for an extensionless attachment', async () => {
    const info = await api('/inspect','POST',{url:base+'/attachment'});
    assert.equal(info.kind,'file');
    assert.equal(info.filename,'Résumé guide.pdf');
    const job=await finish((await add('/attachment')).id);
    assert.equal(job.filename,info.filename);
    assert.equal(await readFile(job.outputPath,'utf8'),'named attachment');
    const getOnly=await finish((await add('/get-name')).id);
    assert.match(getOnly.filename,/^Résumé guide(?: \(2\))?\.pdf$/);
    assert.equal(await readFile(getOnly.outputPath,'utf8'),'named attachment');
  });
  await t.test('inspect HLS and DASH, select a real rendition, mux audio, protect duplicate names and extract MP3', async () => {
    const streamDir = join(dir, 'stream');
    await mkdir(streamDir);
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=s=160x120:r=12',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440',
      '-t',
      '2',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      '-f',
      'hls',
      '-hls_time',
      '1',
      join(streamDir, 'test.m3u8'),
    ]);
    // Advertise two real variants and verify the chosen track and the collision-safe final filenames.
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      join(streamDir, 'test.m3u8'),
      '-vf',
      'scale=96:72',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      '-f',
      'hls',
      join(streamDir, 'low.m3u8'),
    ]);
    await writeFile(
      join(streamDir, 'Studio.m3u8'),
      '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=64000,RESOLUTION=96x72\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=128000,RESOLUTION=160x120\ntest.m3u8\n',
    );
    const url = base + '/stream/Studio.m3u8';
    const info = await api('/inspect', 'POST', { url });
    assert.deepEqual(
      info.qualities.map((q) => parseInt(q.label)),
      [120, 72],
    );
    const low = info.qualities[1];
    for (const n of [1, 2]) {
      const initial = await api('', 'POST', {
        url,
        type: 'youtube',
        filename: info.filename,
        sourceFormat: low.value,
        force: true,
      });
      assert.equal(initial.filename, info.filename);
      const video = await finish(initial.id);
      const streams = JSON.parse(
        execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', video.outputPath]),
      ).streams;
      assert.equal(streams.find((s) => s.codec_type === 'video').height, 72);
      assert.ok(streams.some((s) => s.codec_type === 'audio'));
      assert.equal(video.filename, info.filename + (n === 2 ? ' (2)' : '') + '.mp4');
      const { logs } = await api('/' + initial.id + '/logs');
      assert.ok(logs.some((l) => l.includes('Downloading ' + info.filename)));
    }
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      join(streamDir, 'test.m3u8'),
      '-map',
      '0:v',
      '-map',
      '0:a',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      '-f',
      'dash',
      join(streamDir, 'Lecture.mpd'),
    ]);
    const dashUrl = base + '/stream/Lecture.mpd';
    const dashInfo = await api('/inspect', 'POST', { url: dashUrl });
    const dashChoice = dashInfo.qualities.find((q) => parseInt(q.label) === 120);
    assert.ok(
      dashChoice?.value.includes('+bestaudio'),
      'DASH has separate audio and video representations',
    );
    const dash = await finish(
      (await api('', 'POST', { url: dashUrl, type: 'youtube', sourceFormat: dashChoice.value })).id,
    );
    const dashTracks = JSON.parse(
      execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', dash.outputPath]),
    ).streams;
    assert.deepEqual(dashTracks.map((s) => s.codec_type).sort(), ['audio', 'video']);
    assert.equal(dashTracks.find((s) => s.codec_type === 'video').height, 120);
    for (const [quality, format] of [
      ['720p', 'mp4'],
      ['audio', 'mp3'],
    ]) {
      const job = await add('/stream/test.m3u8', { quality, format });
      assert.equal(job.type, 'youtube');
      const saved = await finish(job.id);
      assert.ok(saved.filename.endsWith('.' + format), saved.filename);
      assert.ok(saved.size > 0);
      if (format === 'mp4') {
        const preview = root + '/api/v1/files/thumbnail/' + job.id;
        const first = await fetch(preview);
        assert.equal(first.headers.get('content-type'), 'image/jpeg');
        const original = Buffer.from(await first.arrayBuffer());
        assert.equal(original.readUInt16BE(), 0xffd8);
        await unlink((await api('/' + job.id)).thumbnailPath);
        const regenerated = await Promise.all([fetch(preview), fetch(preview)]);
        for (const response of regenerated) {
          assert.equal(response.status, 200);
          assert.deepEqual(Buffer.from(await response.arrayBuffer()), original);
        }
      }
      const media = JSON.parse(
        execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', saved.outputPath]),
      );
      assert.ok(media.streams.some((s) => s.codec_type === (format === 'mp3' ? 'audio' : 'video')));
    }
  });
});

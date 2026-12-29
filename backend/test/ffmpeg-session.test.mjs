// Run after npm run build. A browser session or a site login never reaches FFmpeg's command line,
// which every account on the Mac can read with ps. yt-dlp would put a stream's cookies (-cookies)
// and headers (-headers) there when it hands the stream to FFmpeg, so for a transfer with a session
// or a login FLUX asks yt-dlp for its own HLS and DASH downloader, refuses live streams (which only
// FFmpeg records) with the reason, and gives yt-dlp a guard as its FFmpeg that runs the real one for
// local work only (utils/ffmpeg-guard.ts). Synthetic cookies only; every source is on loopback.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmod, lstat, mkdir, readdir, readFile, readlink, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { scratchDir } from './scratch.mjs';
import { listen, startEngine, until } from './net-fixtures.mjs';
import { ffmpegGuard, guardScript, GUARD_REFUSED } from '../dist/utils/ffmpeg-guard.js';
import { extractorContext } from '../dist/services/source-info.js';

const SESSION = 'session-cookie-not-real-5521';
const cookies = [{ name: 'sid', value: SESSION, path: '/', secure: false }];

/** A stand-in FFmpeg that records its arguments, in a folder whose name needs quoting. */
async function recordingFfmpeg(dir) {
  const bin = join(dir, "it's here");
  await mkdir(bin, { recursive: true });
  const record = join(dir, 'ran.txt');
  const real = join(bin, 'ffmpeg');
  await writeFile(real, `#!/bin/sh\nprintf '%s\\n' "$@" > ${JSON.stringify(record)}\n`);
  await chmod(real, 0o755);
  const guard = join(dir, 'guard');
  await writeFile(guard, guardScript(real));
  await chmod(guard, 0o700);
  return { guard, record };
}

test('the guard runs FFmpeg for local work and refuses network input, cookies and Cookie or Authorization headers', async () => {
  const dir = await scratchDir('flux-guard-');
  const { guard, record } = await recordingFfmpeg(dir);
  const run = async (args) => {
    await writeFile(record, '');
    const result = spawnSync(guard, args, { encoding: 'utf8' });
    return { code: result.status, stderr: result.stderr, ran: (await readFile(record, 'utf8')).trim() };
  };
  // The version check, a merge and a conversion still work. Every input is confined to local
  // protocols, including inputs that would themselves reference other resources.
  for (const args of [
    ['-version'],
    ['-y', '-loglevel', 'repeat+info', '-i', 'file:/tmp/a.f137.mp4', '-i', 'file:/tmp/a.f140.m4a', '-c', 'copy', 'file:/tmp/a.temp.mp4'],
    ['-i', '/tmp/clip.webm', '-headers', 'User-Agent: x', '-c:v', 'libx264', '/tmp/clip.mp4'],
  ]) {
    const result = await run(args);
    assert.equal(result.code, 0, args.join(' '));
    assert.equal(result.ran, args.flatMap((arg) => arg === '-i' ? ['-protocol_whitelist', 'file,pipe', arg] : [arg]).join('\n'));
    assert.equal(result.stderr, '');
  }
  // Anything that would read from the network, or carries a session, never reaches it.
  for (const args of [
    ['-i', 'https://cdn.example.test/live.m3u8', '-c', 'copy', 'out.mp4'],
    ['-i', 'HTTP://cdn.example.test/a.m3u8', 'out.mp4'],
    ['-i', 'rtmp://cdn.example.test/live', 'out.flv'],
    ['-cookies', 'sid=' + SESSION + '; path=/; domain=cdn.example.test;\r\n', '-i', 'file:/tmp/a.mp4', 'out.mp4'],
    ['-headers', 'User-Agent: x\r\ncookie: sid=' + SESSION + '\r\n', '-i', '/tmp/a.mp4', 'out.mp4'],
    ['-headers', 'Authorization: Bearer ' + SESSION + '\r\n', '-i', '/tmp/a.mp4', 'out.mp4'],
  ]) {
    const result = await run(args);
    assert.equal(result.code, 1, args.join(' '));
    assert.equal(result.ran, '', 'the real FFmpeg did not run: ' + args.join(' '));
    assert.match(result.stderr, new RegExp(GUARD_REFUSED));
  }
});

test('the guard folder is owner-only, made once, and links the real ffprobe', async () => {
  const dir = await scratchDir('flux-guard-dir-');
  const tools = join(dir, 'tools');
  await mkdir(tools);
  for (const name of ['ffmpeg', 'ffprobe']) {
    await writeFile(join(tools, name), '#!/bin/sh\nexit 0\n');
    await chmod(join(tools, name), 0o755);
  }
  const before = process.env.TMPDIR;
  process.env.TMPDIR = dir;
  try {
    const folder = await ffmpegGuard(join(tools, 'ffmpeg'), join(tools, 'ffprobe'));
    assert.equal(await ffmpegGuard(join(tools, 'ffmpeg'), join(tools, 'ffprobe')), folder, 'made once');
    assert.match(folder, /flux-run-\d+-[A-Za-z0-9]+\/ffmpeg-guard-\d+$/);
    assert.equal((await stat(folder)).mode & 0o777, 0o700);
    assert.equal((await stat(join(folder, 'ffmpeg'))).mode & 0o777, 0o700);
    assert.ok((await lstat(join(folder, 'ffprobe'))).isSymbolicLink());
    assert.equal(await readlink(join(folder, 'ffprobe')), join(tools, 'ffprobe'));
    assert.match(await readFile(join(folder, 'ffmpeg'), 'utf8'), new RegExp("exec '" + join(tools, 'ffmpeg') + "'"));
  } finally {
    process.env.TMPDIR = before;
  }
});

test('yt-dlp is told about a session or a login it was given', () => {
  assert.equal(extractorContext({ url: 'https://media.example.test/a' }).secret, false);
  assert.equal(extractorContext({ url: 'https://media.example.test/a' }, '/tmp/jar/cookies.txt').secret, true);
  assert.equal(extractorContext({ url: 'https://media.example.test/a', cookiesFromBrowser: 'chrome' }).secret, true);
  // Not a browser name (an old cookie string): yt-dlp gets nothing from it.
  assert.equal(extractorContext({ url: 'https://media.example.test/a', cookiesFromBrowser: 'a=b' }).secret, false);
});

/**
 * A stand-in yt-dlp that records its arguments and then, as yt-dlp does for a stream only FFmpeg can
 * read, runs the FFmpeg it was given with the stream's cookies and address. The stand-in FFmpeg
 * records that it ran.
 */
async function handOffTools(dir) {
  const bin = join(dir, 'bin');
  const records = join(dir, 'records');
  await mkdir(bin);
  await mkdir(records);
  const ytdlp = `#!${process.execPath}
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const argv = process.argv.slice(2);
fs.writeFileSync(path.join(${JSON.stringify(records)}, 'yt-dlp-' + process.pid + '.json'), JSON.stringify({ argv }));
const at = argv.indexOf('--ffmpeg-location');
let ffmpeg = argv[at + 1];
if (!ffmpeg.endsWith('/ffmpeg')) ffmpeg = fs.statSync(ffmpeg).isDirectory() ? path.join(ffmpeg, 'ffmpeg') : ffmpeg;
const r = spawnSync(ffmpeg, ['-cookies', 'sid=${SESSION}; path=/;\\r\\n', '-i', 'http://127.0.0.1:9/hls/live.m3u8', '-c', 'copy', 'out.mp4'], { encoding: 'utf8' });
process.stderr.write(r.stderr || '');
process.stderr.write('ERROR: ffmpeg exited with code ' + r.status + '\\n');
process.exit(1);
`;
  const ffmpeg = `#!${process.execPath}
require('fs').writeFileSync(${JSON.stringify(join(records, 'ffmpeg-ran'))}, process.argv.slice(2).join(' '));
process.exit(1);
`;
  await writeFile(join(bin, 'yt-dlp'), ytdlp);
  await writeFile(join(bin, 'ffmpeg'), ffmpeg);
  await writeFile(join(bin, 'ffprobe'), '#!/bin/sh\nexit 0\n');
  for (const name of ['yt-dlp', 'ffmpeg', 'ffprobe']) await chmod(join(bin, name), 0o755);
  return { bin, records };
}

test('a transfer with a browser session gives yt-dlp the guard, and a stream only FFmpeg could read fails with the reason', async (t) => {
  const dir = await scratchDir('flux-handoff-');
  const tools = await handOffTools(dir);
  const tmp = join(dir, 'tmp');
  await mkdir(tmp);
  const engine = await startEngine(t, {
    HOME: join(dir, 'home'), DOWNLOAD_DIR: join(dir, 'downloads'), TMPDIR: tmp,
    FLUX_TOOL_DIR: tools.bin, FLUX_MAX_RETRIES: '2', FLUX_NETWORK_WAIT: '0',
  });
  const add = await engine.call('/downloads', 'POST', { url: 'http://127.0.0.1:9/hls/watch', type: 'youtube', browserCookies: cookies });
  assert.equal(add.status, 201, add.raw);
  const job = await until(async () => (await engine.call('/downloads/' + add.body.id)).body, (j) => j.status === 'error', 'The transfer did not fail', 20000);
  assert.match(job.error, /can only be downloaded by FFmpeg/);
  assert.match(job.error, /does not give a browser session or site login to FFmpeg/);
  assert.equal(job.retries ?? 0, 0, 'a refusal is final, not retried');

  const runs = await Promise.all((await readdir(tools.records)).filter((n) => n.startsWith('yt-dlp-')).map(async (n) => JSON.parse(await readFile(join(tools.records, n), 'utf8'))));
  assert.equal(runs.length, 1);
  const argv = runs[0].argv;
  const location = argv[argv.indexOf('--ffmpeg-location') + 1];
  assert.match(location, new RegExp('^' + tmp + '/flux-run-\\d+-[A-Za-z0-9]+/ffmpeg-guard-\\d+$'), 'the guard, in the private folder');
  assert.deepEqual(argv.slice(argv.indexOf('--downloader'), argv.indexOf('--downloader') + 2), ['--downloader', 'dash,m3u8:native']);
  assert.deepEqual(argv.slice(argv.indexOf('--match-filters'), argv.indexOf('--match-filters') + 2), ['--match-filters', '!is_live']);
  await assert.rejects(readFile(join(tools.records, 'ffmpeg-ran')), 'the real FFmpeg never ran with the cookies');
  assert.ok(!engine.output().includes(SESSION), 'the engine log does not repeat the cookie');

  // Without a session yt-dlp gets FFmpeg itself, as before.
  const plain = await engine.call('/downloads', 'POST', { url: 'http://127.0.0.1:9/hls/plain', type: 'youtube' });
  await until(async () => (await engine.call('/downloads/' + plain.body.id)).body, (j) => j.status === 'error', 'The plain transfer did not fail', 20000);
  const all = await Promise.all((await readdir(tools.records)).filter((n) => n.startsWith('yt-dlp-')).map(async (n) => JSON.parse(await readFile(join(tools.records, n), 'utf8'))));
  const second = all.find((r) => !r.argv.includes('--match-filters'));
  assert.ok(second, 'the plain transfer ran');
  assert.equal(second.argv[second.argv.indexOf('--ffmpeg-location') + 1], join(tools.bin, 'ffmpeg'));
  assert.ok(!second.argv.includes('--downloader'));
});

/** HLS that needs the session cookie: a live playlist (no end tag) and a finished one. */
async function sessionSource(t, dir) {
  execFileSync('ffmpeg', [
    '-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'testsrc=size=96x54:rate=5', '-t', '2',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-f', 'mpegts', join(dir, 'segment.ts'),
  ]);
  const segment = await readFile(join(dir, 'segment.ts'));
  const requests = [];
  let sequence = 0;
  const server = http.createServer((req, res) => {
    const cookie = req.headers.cookie ?? '';
    requests.push({ path: req.url, cookie });
    if (!cookie.includes('sid=' + SESSION)) return res.writeHead(403).end();
    if (req.url.startsWith('/live.m3u8')) {
      sequence += 1;
      const lines = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:2', '#EXT-X-MEDIA-SEQUENCE:' + sequence];
      for (let i = 0; i < 3; i++) lines.push('#EXTINF:2.0,', 'segment.ts?n=' + (sequence + i));
      return res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' }).end(lines.join('\n') + '\n');
    }
    if (req.url.startsWith('/vod.m3u8')) {
      const lines = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:2', '#EXT-X-PLAYLIST-TYPE:VOD', '#EXT-X-MEDIA-SEQUENCE:0'];
      for (let i = 0; i < 2; i++) lines.push('#EXTINF:2.0,', 'segment.ts?v=' + i);
      lines.push('#EXT-X-ENDLIST');
      return res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' }).end(lines.join('\n') + '\n');
    }
    if (req.url.startsWith('/segment.ts')) return res.writeHead(200, { 'Content-Type': 'video/mp2t' }).end(segment);
    res.writeHead(404).end();
  });
  const port = await listen(server);
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return { port, requests };
}

/** The command lines of every process below `root`, sampled until stopped. */
function watchTools(root) {
  const seen = new Set();
  let stopped = false;
  const loop = (async () => {
    while (!stopped) {
      try {
        const parents = new Map();
        for (const line of execFileSync('ps', ['-ax', '-o', 'pid=,ppid='], { encoding: 'utf8' }).split('\n')) {
          const [pid, ppid] = line.trim().split(/\s+/).map(Number);
          if (pid) parents.set(pid, ppid);
        }
        for (const pid of parents.keys()) {
          let below = false;
          for (let p = parents.get(pid), hops = 0; p && hops < 20; p = parents.get(p), hops++) if (p === root) below = true;
          if (!below) continue;
          try {
            const args = execFileSync('ps', ['-ww', '-o', 'args=', '-p', String(pid)], { encoding: 'utf8' }).trim();
            if (args) seen.add(args);
          } catch {
            /* ended */
          }
        }
      } catch {
        /* ps can fail while processes come and go */
      }
      await delay(30);
    }
  })();
  return {
    seen: () => [...seen],
    stop: async () => {
      stopped = true;
      await loop;
    },
  };
}

test('with the real yt-dlp and FFmpeg, a session stream is downloaded without FFmpeg seeing it, and a live one is refused with the reason', async (t) => {
  for (const tool of ['yt-dlp', 'ffmpeg']) {
    try {
      execFileSync(tool, [tool === 'ffmpeg' ? '-version' : '--version'], { stdio: 'ignore' });
    } catch {
      t.skip(tool + ' is not installed');
      return;
    }
  }
  const dir = await scratchDir('flux-session-real-');
  const tmp = join(dir, 'tmp');
  await mkdir(tmp);
  const source = await sessionSource(t, dir);
  const engine = await startEngine(t, { HOME: join(dir, 'home'), DOWNLOAD_DIR: join(dir, 'downloads'), TMPDIR: tmp, FLUX_MAX_RETRIES: '0', FLUX_NETWORK_WAIT: '0' });
  const watch = watchTools(engine.pid);
  t.after(() => watch.stop());

  const vod = await engine.call('/downloads', 'POST', { url: 'http://127.0.0.1:' + source.port + '/vod.m3u8', type: 'youtube', browserCookies: cookies });
  assert.equal(vod.status, 201, vod.raw);
  const done = await until(async () => (await engine.call('/downloads/' + vod.body.id)).body, (j) => ['completed', 'error'].includes(j.status), 'The finished stream did not end', 60000);
  assert.equal(done.status, 'completed', done.error);
  assert.ok((await stat(done.outputPath)).size > 1000, 'the stream was saved');
  assert.ok(source.requests.some((r) => r.path.startsWith('/segment.ts') && r.cookie.includes(SESSION)), 'the segments were fetched with the session');

  const live = await engine.call('/downloads', 'POST', { url: 'http://127.0.0.1:' + source.port + '/live.m3u8', type: 'youtube', browserCookies: cookies });
  assert.equal(live.status, 201, live.raw);
  const refused = await until(async () => (await engine.call('/downloads/' + live.body.id)).body, (j) => ['completed', 'error'].includes(j.status), 'The live stream did not end', 60000);
  assert.equal(refused.status, 'error');
  assert.match(refused.error, /This is a live stream, which only FFmpeg can record/);
  assert.match(refused.error, /does not give a browser session or site login to FFmpeg/);
  await delay(300);
  await watch.stop();

  const processes = watch.seen();
  assert.ok(processes.some((args) => /yt-dlp/.test(args)), 'yt-dlp was seen running');
  for (const args of processes) {
    assert.ok(!args.includes(SESSION), 'no command line holds the session: ' + args.slice(0, 200));
    if (/(^|\/)ffmpeg\s/.test(args)) {
      assert.doesNotMatch(args, /(^|\s)-(cookies|headers)\s/, 'FFmpeg got no cookies or headers: ' + args.slice(0, 200));
      assert.doesNotMatch(args, /https?:\/\//, 'FFmpeg read nothing from the network: ' + args.slice(0, 200));
    }
  }
  assert.ok(!engine.output().includes(SESSION), 'the engine log does not repeat the cookie');
});

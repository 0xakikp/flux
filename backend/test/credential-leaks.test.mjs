// Run after npm run build. A proxy login never leaves the engine except on a tool's standard
// input: not on any command line (aria2c, curl, yt-dlp, FFmpeg), not in a tool's environment
// (FFmpeg and yt-dlp's JavaScript runtime get the gate's one-transfer login instead), not in a log
// line, an error, an API answer, a WebSocket message, state.json or its backup, and not in a
// temporary file, also after the engine is killed. The first test uses stand-in tools that record
// their arguments, environment and standard input; the second runs the real yt-dlp, FFmpeg,
// aria2c and curl through local proxies that require the login, and reads the tools' command lines
// and environment with ps while they run. Synthetic logins only; every source is on loopback.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chmod, mkdir, readdir, readFile, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { scratchDir } from './scratch.mjs';
import { TOKEN } from './auth-env.mjs';
import { httpProxy, listen, SECRET_BASIC, SECRET_PASS, SECRET_USER, socksProxy, startEngine, until } from './net-fixtures.mjs';

const GATE_LOGIN = /flux-[0-9a-f]{18}:[0-9a-f]{48}/;
const SITE_PASS = 'site-secret-7731';
const leaks = (text) => [SECRET_PASS, SECRET_BASIC, encodeURIComponent(SECRET_PASS), SECRET_USER + ':'].filter((s) => text.includes(s));

async function scratch(prefix) {
  const dir = await scratchDir('flux-leak-' + prefix + '-');
  const tmp = join(dir, 'tmp');
  await mkdir(tmp);
  return { dir, home: join(dir, 'home'), downloads: join(dir, 'downloads'), tmp };
}

/** Every file below `dir`, with its contents. */
async function files(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true }).catch(() => [])) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath ?? entry.path, entry.name);
    out.push({ path, text: await readFile(path, 'utf8').catch(() => '') });
  }
  return out;
}

/**
 * Stand-ins for aria2c, curl, yt-dlp, FFmpeg and ffprobe (found first through FLUX_TOOL_DIR).
 * Each records its arguments, environment and standard input, then fails with a message that
 * repeats the login in every form a real tool might: in a URL, as Basic credentials, and bare.
 * One whose address or input says "slow" keeps running until it is stopped.
 */
async function fakeTools(dir) {
  const bin = join(dir, 'bin');
  const records = join(dir, 'records');
  await mkdir(bin);
  await mkdir(records);
  const script = `#!${process.execPath}
const fs = require('fs');
const path = require('path');
const name = path.basename(process.argv[1]);
let input = '';
try { input = fs.readFileSync(0, 'utf8'); } catch {}
const argv = process.argv.slice(2);
fs.writeFileSync(path.join(${JSON.stringify(records)}, name + '-' + process.pid + '.json'), JSON.stringify({ name, argv, env: process.env, input }));
if ((argv.join(' ') + input).includes('slow')) { setInterval(() => {}, 1000); return; }
const echo = 'http://${SECRET_USER}:${SECRET_PASS}@127.0.0.1:9 Proxy-Authorization: Basic ${SECRET_BASIC} password ${SECRET_PASS}';
if (name === 'yt-dlp') { process.stderr.write('ERROR: [generic] Unable to download webpage: proxy ' + echo + '\\n'); process.exit(1); }
if (name === 'aria2c') { process.stdout.write('[ERROR] errorCode=1 URI=' + echo + '\\n'); process.exit(1); }
if (name === 'curl') { process.stderr.write('curl: (56) CONNECT tunnel failed for ' + echo + '\\n'); process.exit(56); }
process.exit(1);
`;
  for (const name of ['aria2c', 'curl', 'yt-dlp', 'ffmpeg', 'ffprobe']) {
    await writeFile(join(bin, name), script);
    await chmod(join(bin, name), 0o755);
  }
  const read = async () =>
    Promise.all((await readdir(records)).map(async (name) => JSON.parse(await readFile(join(records, name), 'utf8'))));
  return { bin, read };
}

/** Messages from the progress socket, opened with a media ticket as the app does. */
async function socket(t, engine) {
  const { ticket } = (await engine.call('/auth/ticket')).body;
  const ws = new WebSocket('ws://127.0.0.1:' + engine.port + '/ws/progress?t=' + ticket);
  const messages = [];
  ws.addEventListener('message', (event) => messages.push(String(event.data)));
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  t.after(() => ws.close());
  return messages;
}

test('proxy logins reach the tools only on standard input, and no answer, message, log, state file or temporary file repeats them', async (t) => {
  const { dir, home, downloads, tmp } = await scratch('fake');
  const tools = await fakeTools(dir);
  const httpRoute = 'http://' + SECRET_USER + ':' + SECRET_PASS + '@127.0.0.1:9';
  const socksRoute = 'socks5h://' + SECRET_USER + ':' + SECRET_PASS + '@127.0.0.1:9';
  const vars = { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp, FLUX_TOOL_DIR: tools.bin, FLUX_MAX_RETRIES: '0', FLUX_NETWORK_WAIT: '0' };
  const engine = await startEngine(t, vars);
  const messages = await socket(t, engine);
  const add = async (input) => {
    const res = await engine.call('/downloads', 'POST', input);
    assert.equal(res.status, 201, res.raw);
    assert.deepEqual(leaks(res.raw), [], 'the answer to the request');
    return res.body;
  };
  const jobs = [
    // aria2c (an HTTP proxy), curl (a name to discover, then a SOCKS proxy), yt-dlp (through the gate).
    await add({ url: 'http://127.0.0.1:9/named.bin', filename: 'named.bin', proxy: httpRoute }),
    await add({ url: 'http://127.0.0.1:9/discover.bin', proxy: httpRoute }),
    await add({ url: 'http://127.0.0.1:9/socks.bin', filename: 'socks.bin', proxy: socksRoute }),
    await add({ url: 'http://127.0.0.1:9/live.m3u8', type: 'youtube', proxy: httpRoute }),
    // A site login in the address itself stays off the command line too.
    await add({ url: 'http://siteuser:' + SITE_PASS + '@127.0.0.1:9/site.bin', filename: 'site.bin' }),
  ];
  for (const job of jobs.slice(0, 4)) {
    assert.match(job.proxy, /^(http|socks5h):\/\/127\.0\.0\.1:9$/, 'the job keeps the address only');
    assert.match(job.proxyCredential, /^flux-proxy:[0-9a-f-]{36}$/);
  }
  assert.equal(new Set(jobs.slice(0, 2).map((j) => j.proxyCredential)).size, 1, 'one stored login for one proxy and login');
  // Looking a source up through the proxy.
  const inspect = await engine.call('/downloads/inspect', 'POST', { url: 'http://127.0.0.1:9/inspect.bin', proxy: httpRoute });
  assert.notEqual(inspect.status, 200);
  assert.deepEqual(leaks(inspect.raw), [], 'the lookup error');

  const ended = await until(
    async () => Promise.all(jobs.map(async (j) => (await engine.call('/downloads/' + j.id)).body)),
    (list) => list.every((j) => j.status === 'error'),
    'The transfers did not fail',
    30000,
  );
  for (const job of ended) assert.deepEqual(leaks(job.error), [], 'stored error: ' + job.error);
  assert.match(ended[0].error, /\*\*\*/, 'the error is kept, with the login removed');

  const records = await tools.read();
  const ran = new Set(records.map((r) => r.name));
  for (const name of ['aria2c', 'curl', 'yt-dlp']) assert.ok(ran.has(name), name + ' ran');
  for (const record of records) {
    const argv = record.argv.join(' ');
    assert.deepEqual(leaks(argv), [], record.name + ' arguments: ' + argv);
    assert.doesNotMatch(argv, GATE_LOGIN, record.name + ' arguments');
    assert.doesNotMatch(argv, new RegExp(SITE_PASS), record.name + ' arguments');
    assert.doesNotMatch(argv, /127\.0\.0\.1:9\//, record.name + ' has no source address on its command line');
    assert.deepEqual(leaks(JSON.stringify(record.env)), [], record.name + ' environment');
    assert.equal(record.env.FLUX_TOKEN, undefined, record.name + ' does not get the engine token');
  }
  // The login did reach the tools that talk to the proxy themselves, on standard input.
  const aria = records.find((r) => r.name === 'aria2c' && r.input.includes('named.bin'));
  assert.match(aria.argv.join(' '), /--input-file=-/);
  assert.match(aria.input, new RegExp('all-proxy-passwd=' + SECRET_PASS));
  assert.ok(records.find((r) => r.name === 'aria2c' && r.input.includes(SITE_PASS)), 'the site address went on standard input');
  const curl = records.find((r) => r.name === 'curl' && r.input.includes('socks.bin'));
  assert.match(curl.input, new RegExp('proxy-user = "' + SECRET_USER + ':' + SECRET_PASS + '"'));
  // yt-dlp, which hands its proxy to FFmpeg and its JavaScript runtime, got the gate's login only.
  const ytdlp = records.find((r) => r.name === 'yt-dlp');
  assert.match(ytdlp.argv.join(' '), /--config-locations -/);
  assert.match(ytdlp.input, GATE_LOGIN);
  assert.deepEqual(leaks(ytdlp.input), []);

  // Job logs (what "Copy activity log" and flx logs show), lists, the socket, the engine's own log.
  for (const job of jobs) {
    const logs = await engine.call('/downloads/' + job.id + '/logs');
    assert.deepEqual(leaks(logs.raw), [], 'job log');
    assert.doesNotMatch(logs.raw, GATE_LOGIN);
    assert.doesNotMatch(logs.raw, new RegExp(SITE_PASS), 'a logged-in address is shown without its login');
  }
  assert.deepEqual(leaks((await engine.call('/downloads')).raw), []);
  assert.deepEqual(leaks((await engine.call('/system/config')).raw), []);
  const sites = (await engine.call('/settings/credentials')).body.credentials;
  assert.ok(sites.every((c) => !c.domain.startsWith('flux-proxy:')), 'proxy logins are not listed as site logins');
  assert.ok(messages.length > 0, 'the socket sent progress');
  assert.deepEqual(leaks(messages.join('\n')), [], 'WebSocket messages');
  assert.doesNotMatch(messages.join('\n'), GATE_LOGIN);
  assert.deepEqual(leaks(engine.output()), [], 'engine log');
  assert.doesNotMatch(engine.output(), GATE_LOGIN);

  // State and its backup hold addresses; the store holds the login, owner-only.
  await engine.stop();
  const state = join(downloads, '.flux');
  const saved = await readFile(join(state, 'state.json'), 'utf8');
  assert.deepEqual(leaks(saved), [], 'state.json');
  assert.equal(JSON.parse(saved).version, 6);
  const store = await readFile(join(state, 'credentials.json'), 'utf8');
  assert.match(store, /flux-proxy:/);
  assert.ok(store.includes(SECRET_PASS), 'the login is kept in the credential store');
  assert.equal((await stat(join(state, 'credentials.json'))).mode & 0o777, 0o600);
  for (const file of await files(tmp)) assert.deepEqual(leaks(file.text), [], 'temporary file ' + file.path);
});

test('after a kill the next engine removes the private temporary folder left behind, and older option folders, but nothing of a running engine', async (t) => {
  const { dir, home, downloads, tmp } = await scratch('kill');
  const tools = await fakeTools(dir);
  const vars = { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp, FLUX_TOOL_DIR: tools.bin };
  const first = await startEngine(t, vars);
  const cookies = [{ name: 'session', value: 'cookie-value-9921', path: '/', secure: false }];
  const job = await first.call('/downloads', 'POST', {
    url: 'http://127.0.0.1:9/slow.bin',
    filename: 'slow.bin',
    proxy: 'http://' + SECRET_USER + ':' + SECRET_PASS + '@127.0.0.1:9',
    browserCookies: cookies,
  });
  assert.equal(job.status, 201, job.raw);
  const own = 'flux-run-' + first.pid + '-';
  await until(async () => (await readdir(tmp)).filter((n) => n.startsWith(own)), (names) => names.length === 1, 'No private folder', 10000);
  await until(tools.read, (r) => r.some((x) => x.name === 'aria2c'), 'The transfer did not start', 10000);
  await first.stop('SIGKILL');
  // The session's cookies survived the kill, in the owner-only folder; no login is on disk here.
  const left = (await readdir(tmp)).find((n) => n.startsWith(own));
  assert.ok(left, 'the killed engine left its folder');
  assert.equal((await stat(join(tmp, left))).mode & 0o777, 0o700);
  for (const file of await files(tmp)) assert.deepEqual(leaks(file.text), [], 'temporary file ' + file.path);

  // Older engines' option folders: one from two days ago goes, a fresh one (a transfer an older
  // engine may still run) stays, and so does the folder of an engine that is still running.
  const old = join(tmp, 'flux-gate-AbC123');
  const fresh = join(tmp, 'flux-login-XyZ789');
  const running = join(tmp, 'flux-run-' + process.pid + '-Keep01');
  for (const folder of [old, fresh, running]) await mkdir(folder);
  const twoDays = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  await utimes(old, twoDays, twoDays);

  const second = await startEngine(t, vars);
  await until(() => readdir(tmp), (names) => !names.includes(left) && !names.includes('flux-gate-AbC123'), 'The leftovers were not removed', 10000);
  const names = await readdir(tmp);
  assert.ok(names.includes('flux-login-XyZ789'));
  assert.ok(names.includes('flux-run-' + process.pid + '-Keep01'));
  assert.match(second.output(), /Removed 2 temporary folders left by stopped engines/);
});

/** A live HLS stream (no end tag), which yt-dlp hands to FFmpeg. */
async function liveSource(t, dir) {
  execFileSync('ffmpeg', [
    '-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'testsrc=size=96x54:rate=5', '-t', '2',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-f', 'mpegts', join(dir, 'segment.ts'),
  ]);
  const segment = await readFile(join(dir, 'segment.ts'));
  let sequence = 0;
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/live.m3u8')) {
      sequence += 1;
      const lines = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:2', '#EXT-X-MEDIA-SEQUENCE:' + sequence];
      for (let i = 0; i < 3; i++) lines.push('#EXTINF:2.0,', 'segment.ts?n=' + (sequence + i));
      return res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' }).end(lines.join('\n') + '\n');
    }
    if (req.url.startsWith('/segment.ts')) return res.writeHead(200, { 'Content-Type': 'video/mp2t' }).end(segment);
    // A file sent slowly, so a transfer stays running long enough to be looked at.
    if (req.url.startsWith('/slow.bin')) {
      const body = Buffer.alloc(3 * 1024 * 1024, 5);
      res.writeHead(200, { 'Content-Length': body.length, 'Content-Type': 'application/octet-stream' });
      if (req.method === 'HEAD') return res.end();
      let at = 0;
      const timer = setInterval(() => {
        res.write(body.subarray(at, (at += 65536)));
        if (at >= body.length) {
          clearInterval(timer);
          res.end();
        }
      }, 60);
      return res.on('close', () => clearInterval(timer));
    }
    res.writeHead(404).end();
  });
  const port = await listen(server);
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return { port };
}

/**
 * Samples the command lines, and the environment, of every process below `root` until stopped.
 * Only the engine's own descendants are read.
 */
function watchTools(root) {
  const seen = new Map();
  let stopped = false;
  const sample = () => {
    const parents = new Map();
    for (const line of execFileSync('ps', ['-ax', '-o', 'pid=,ppid='], { encoding: 'utf8' }).split('\n')) {
      const [pid, ppid] = line.trim().split(/\s+/).map(Number);
      if (pid) parents.set(pid, ppid);
    }
    const below = [...parents.keys()].filter((pid) => {
      for (let p = parents.get(pid), hops = 0; p && hops < 20; p = parents.get(p), hops++) if (p === root) return true;
      return false;
    });
    for (const pid of below) {
      try {
        let args;
        let env;
        if (process.platform === 'linux') {
          // procps has no -E; Linux shows the same thing in /proc to the same account.
          args = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean).join(' ');
          env = ' ' + readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').filter(Boolean).join(' ');
        } else {
          args = execFileSync('ps', ['-ww', '-o', 'args=', '-p', String(pid)], { encoding: 'utf8' }).trim();
          env = execFileSync('ps', ['-E', '-ww', '-o', 'args=', '-p', String(pid)], { encoding: 'utf8' }).trim().slice(args.length);
        }
        if (args) seen.set(pid + ' ' + args, { pid, args, env });
      } catch {
        /* ended between the two reads */
      }
    }
  };
  const loop = (async () => {
    while (!stopped) {
      try {
        sample();
      } catch {
        /* ps can fail while processes come and go */
      }
      await delay(40);
    }
  })();
  return {
    seen: () => [...seen.values()],
    stop: async () => {
      stopped = true;
      await loop;
    },
  };
}

test('the real yt-dlp, FFmpeg, aria2c and curl never show a proxy login on their command line or in their environment', async (t) => {
  for (const tool of ['yt-dlp', 'ffmpeg', 'aria2c', 'curl']) {
    try {
      execFileSync(tool === 'ffmpeg' ? 'ffmpeg' : tool, [tool === 'ffmpeg' ? '-version' : '--version'], { stdio: 'ignore' });
    } catch {
      t.skip(tool + ' is not installed');
      return;
    }
  }
  const { dir, home, downloads, tmp } = await scratch('real');
  const source = await liveSource(t, dir);
  const login = { user: SECRET_USER, pass: SECRET_PASS };
  const proxy = await httpProxy(t, { login, hosts: { 'media.flux.test': source.port } });
  const socks = await socksProxy(t, { login, hosts: { 'files.flux.test': source.port } });
  const engine = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, TMPDIR: tmp, FLUX_MAX_RETRIES: '0', FLUX_NETWORK_WAIT: '0' });
  const watch = watchTools(engine.pid);
  t.after(() => watch.stop());
  const withLogin = (url) => url.replace('://', '://' + SECRET_USER + ':' + SECRET_PASS + '@');

  // yt-dlp hands the live stream to FFmpeg; the route has a login, so both get the gate's.
  const media = await engine.call('/downloads', 'POST', { url: 'http://127.0.0.1:' + source.port + '/live.m3u8', type: 'youtube', proxy: withLogin(proxy.url) });
  assert.equal(media.status, 201, media.raw);
  // aria2c through the HTTP proxy, curl through the SOCKS proxy (by name, resolved by the proxy).
  const viaAria = await engine.call('/downloads', 'POST', { url: 'http://127.0.0.1:' + source.port + '/slow.bin?a', filename: 'aria.bin', proxy: withLogin(proxy.url) });
  const viaCurl = await engine.call('/downloads', 'POST', { url: 'http://files.flux.test/slow.bin?c', filename: 'curl.bin', proxy: withLogin(socks.url) });
  assert.equal(viaAria.status, 201, viaAria.raw);
  assert.equal(viaCurl.status, 201, viaCurl.raw);

  const found = (pattern) => watch.seen().filter((p) => pattern.test(p.args));
  const isFfmpeg = /^\S*ffmpeg\s/;
  await until(() => found(isFfmpeg).length, Boolean, 'FFmpeg was not seen', 30000);
  await until(
    async () => [(await engine.call('/downloads/' + viaAria.body.id)).body.status, (await engine.call('/downloads/' + viaCurl.body.id)).body.status],
    (s) => s.every((x) => x === 'completed'),
    'The file transfers did not finish',
    30000,
  );
  await delay(1500);
  assert.equal((await engine.call('/downloads/' + media.body.id, 'DELETE')).status, 200);
  await watch.stop();

  const processes = watch.seen();
  for (const name of [/yt-dlp/, isFfmpeg, /aria2c/, /curl/]) {
    const p = processes.find((x) => name.test(x.args));
    assert.ok(p, name + ' was seen running');
    // The evidence in docs/NETWORK_PRIVACY.md: what ps showed for each tool.
    t.diagnostic(String(name) + ' ' + p.args.replaceAll(dir, '<scratch>').slice(0, 400));
  }
  for (const p of processes) {
    assert.deepEqual(leaks(p.args), [], 'command line: ' + p.args);
    assert.doesNotMatch(p.args, GATE_LOGIN, 'command line: ' + p.args);
    assert.deepEqual(leaks(p.env), [], 'environment of ' + p.args.slice(0, 60));
    assert.ok(!p.env.includes(TOKEN), 'the engine token is not in a tool environment: ' + p.args.slice(0, 60));
  }
  // FFmpeg reached the stream through the gate (its environment), and the gate through the proxy.
  const ffmpeg = processes.find((p) => isFfmpeg.test(p.args) && /live|segment/.test(p.args));
  assert.ok(ffmpeg, 'FFmpeg read the stream');
  assert.match(ffmpeg.env, /http_proxy=http:\/\/flux-[0-9a-f]{18}:/i, 'FFmpeg got the one-transfer gate login');
  assert.ok(proxy.requests.some((r) => r.auth === 'ok' && /segment|live/.test(r.path ?? '')), 'the media went through the proxy with its login');
  assert.ok(proxy.requests.every((r) => r.auth !== 'wrong'), 'no request reached the proxy with a wrong login');
  assert.ok(socks.requests.some((r) => r.user === SECRET_USER && r.host === 'files.flux.test' && r.type === 3));
  assert.ok(found(/aria2c/).every((p) => /--input-file=-/.test(p.args) && !/slow\.bin/.test(p.args)));
  assert.ok(found(/curl/).every((p) => /--config -/.test(p.args) && !/slow\.bin/.test(p.args)));
  assert.ok(found(/yt-dlp/).every((p) => /--config-locations -/.test(p.args) && !/live\.m3u8/.test(p.args)));
  for (const job of [viaAria.body, viaCurl.body]) {
    const done = (await engine.call('/downloads/' + job.id)).body;
    assert.equal((await stat(done.outputPath)).size, 3 * 1024 * 1024);
  }
  assert.deepEqual(leaks(engine.output()), []);
});

// Run after npm run build. Fixes from the 3.0 release review that can be checked without an
// engine: file names keep no bidi controls or other invisible format characters, job logs and
// engine logs keep no Bearer tokens, cookies, signed queries or URL logins, tools never get the
// engine's token or login channel in their environment, the CLI copies a path without a shell,
// and waits for the network are timed in time awake, so a Mac's sleep neither ends them nor
// makes them last for ever. Scratch folders only.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { once } from 'node:events';
import { scratchDir } from './scratch.mjs';
import { safeName } from '../dist/services/source-info.js';
import { redactLogLine, redactText } from '../dist/utils/redact.js';
import { execTool, spawnTool } from '../dist/utils/children.js';
import { copyToClipboard } from '../dist/cli/commands/extension.js';
import { AwakeClock } from '../dist/utils/clock.js';
import { NetworkWaits, WAKE_CHECK_MS } from '../dist/services/network-wait.js';

test('file names lose bidi controls and invisible format characters; joiners stay only where scripts and emoji need them', () => {
  // U+202E would show "invoice<RLO>fdp.exe" as "invoiceexe.pdf".
  assert.equal(safeName('invoice\u202Efdp.exe'), 'invoicefdp.exe');
  for (const c of ['\u202A', '\u202B', '\u202C', '\u202D', '\u202E', '\u2066', '\u2067', '\u2068', '\u2069', '\u200E', '\u200F', '\u061C'])
    assert.equal(safeName('re' + c + 'port.pdf'), 'report.pdf', 'U+' + c.codePointAt(0).toString(16).toUpperCase());
  // Zero-width space, word joiner, BOM, soft hyphen, a tag character.
  assert.equal(safeName('in\u200Bvo\u2060ice\uFEFF\u00AD.pdf\u{E0041}'), 'invoice.pdf');
  // A joiner between ASCII letters only hides itself; between two emoji or in Persian it shapes the text.
  assert.equal(safeName('in\u200Dvoice\u200C.pdf'), 'invoice.pdf');
  assert.equal(safeName('👨\u200D👩\u200D👧 holiday.mp4'), '👨\u200D👩\u200D👧 holiday.mp4');
  assert.equal(safeName('می\u200Cخواهم.txt'), 'می\u200Cخواهم.txt');
  // C0 and C1 controls, DEL and line separators become "_", as separators always did.
  assert.equal(safeName('a\u0085b\u007fc\u2028d\u0007e/f'), 'a_b_c_d_e_f');
  // Names without them are unchanged.
  assert.equal(safeName('Café — notes (2).pdf'), 'Café — notes (2).pdf');
  assert.equal(safeName('\u202E'), 'download');
});

test('logs keep no Bearer tokens, cookies or Set-Cookie values, in header, JSON and FFmpeg forms', () => {
  assert.equal(redactText('Authorization: Bearer eyJhbGciOi.abc-def_ghi'), 'Authorization: Bearer ***');
  assert.equal(redactText('authorization=token ghp_1234567890'), 'authorization=token ***');
  assert.equal(redactText('Proxy-Authorization: Basic Zmx1eHRlc3Q6bm90LWEtcmVhbC1zZWNyZXQ='), 'Proxy-Authorization: Basic ***');
  assert.equal(redactText('Authorization: abcdef123456'), 'Authorization: ***');
  assert.equal(redactText('Set-Cookie: session=deadbeef; Path=/; HttpOnly'), 'Set-Cookie: ***');
  assert.equal(redactText('Cookie: sid=abc; theme=dark'), 'Cookie: ***');
  assert.equal(
    redactText('[debug] HTTP headers: {"User-Agent": "Mozilla", "Authorization": "Bearer tok123456", "Cookie": "sid=abc"}'),
    '[debug] HTTP headers: {"User-Agent": "Mozilla", "Authorization": "Bearer ***", "Cookie": "***"}',
  );
  // yt-dlp prints FFmpeg's command line with the headers joined by escaped line breaks.
  assert.equal(
    redactText("ffmpeg -headers 'User-Agent: x\\r\\nCookie: sid=zzz\\r\\nAuthorization: Bearer qqq\\r\\n' -cookies 'sid=zzz; path=/; domain=.x.com\\r\\n' -i in"),
    "ffmpeg -headers 'User-Agent: x\\r\\nCookie: ***\\r\\nAuthorization: Bearer ***\\r\\n' -cookies '***\\r\\n' -i in",
  );
  // Already hidden stays as it is, and ordinary words are left alone.
  assert.equal(redactText('Authorization: Bearer ***'), 'Authorization: Bearer ***');
  assert.equal(redactText('The authorization failed; cookies-from-browser=safari'), 'The authorization failed; cookies-from-browser=safari');
});

test('job log lines keep each URL host and path, without its login, query string or fragment', () => {
  assert.equal(
    redactLogLine('errorCode=3 Resource not found URI=http://127.0.0.1:5000/missing.bin?token=SECRETQ#frag'),
    'errorCode=3 Resource not found URI=http://127.0.0.1:5000/missing.bin?***#***',
  );
  assert.equal(redactLogLine('Downloading https://user:pw@host.example/path/a.bin?x=1 now'), 'Downloading https://host.example/path/a.bin?*** now');
  assert.equal(redactLogLine('[youtube] Extracting URL: https://www.youtube.com/watch?v=abc'), '[youtube] Extracting URL: https://www.youtube.com/watch?***');
  assert.equal(redactLogLine('-i https://cdn.x.com/v.m3u8?sig=abc&Expires=1'), '-i https://cdn.x.com/v.m3u8?***');
  for (const kept of ['Requesting up to 16 file connections.', 'see https://example.com/path/ and http://h/a?', 'magnet:?xt=urn:btih:abc&dn=x'])
    assert.equal(redactLogLine(kept), kept);
  // The shared redaction applies too.
  assert.equal(redactLogLine('Authorization: Bearer abcdef'), 'Authorization: Bearer ***');
});

async function output(child) {
  let text = '';
  child.stdout.on('data', (chunk) => (text += chunk));
  await once(child, 'close');
  return text;
}

test('tools never get the engine token or the login channel in their environment, from the engine or from a caller', async (t) => {
  const secrets = {
    FLUX_TOKEN: 'tok-flux',
    KELEX_TOKEN: 'tok-kelex',
    FLUX_VAULT_SOCKET: '/tmp/flux-vault',
    KELEX_VAULT_SOCKET: '/tmp/kelex-vault',
    FLUX_TOR_PROXY: 'socks5h://stream-user:stream-pass@127.0.0.1:9050',
    KELEX_TOR_PROXY: 'socks5h://legacy-user:legacy-pass@127.0.0.1:9050',
  };
  const saved = Object.fromEntries(Object.keys(secrets).map((name) => [name, process.env[name]]));
  Object.assign(process.env, secrets);
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) value === undefined ? delete process.env[name] : (process.env[name] = value);
  });
  const names = (text) => new Set(text.split('\n').map((line) => line.split('=')[0]));
  const env = '/usr/bin/env';
  for (const [how, text] of [
    ['spawnTool, inherited', await output(spawnTool(env, []))],
    ['spawnTool, given', await output(spawnTool(env, [], { env: { PATH: process.env.PATH, ...secrets } }))],
    ['execTool, inherited', (await execTool(env, [])).stdout],
    ['execTool, given', (await execTool(env, [], { env: { PATH: process.env.PATH, ...secrets } })).stdout],
  ]) {
    const seen = names(text);
    for (const name of Object.keys(secrets)) assert.ok(!seen.has(name), how + ' passed ' + name);
    assert.ok(seen.has('PATH'), how + ' kept PATH');
    for (const value of Object.values(secrets)) assert.ok(!text.includes(value), how);
  }
});

test('flx extension copies the folder to the clipboard on standard input, without a shell', { skip: !['darwin', 'linux'].includes(process.platform) }, async (t) => {
  const dir = await scratchDir('flux-clip-');
  const bin = join(dir, 'bin');
  await mkdir(bin);
  const copied = join(dir, 'copied.txt');
  for (const name of ['pbcopy', 'xclip']) {
    await writeFile(join(bin, name), '#!/bin/sh\ncat > "$FLUX_TEST_CLIPBOARD"\n');
    await chmod(join(bin, name), 0o755);
  }
  const path = process.env.PATH;
  process.env.PATH = bin + ':' + path;
  process.env.FLUX_TEST_CLIPBOARD = copied;
  t.after(() => {
    process.env.PATH = path;
    delete process.env.FLUX_TEST_CLIPBOARD;
  });
  const ran = join(dir, 'ran');
  const text = '/Users/someone/FLUX "$(touch ' + ran + '-1)" `touch ' + ran + '-2` \'quoted\' $HOME -n';
  assert.equal(copyToClipboard(text), true);
  assert.equal(await readFile(copied, 'utf8'), text, 'copied exactly as it is');
  assert.equal(existsSync(ran + '-1') || existsSync(ran + '-2'), false, 'nothing in it was run');
});

/** A clock whose readings the test moves: `awake(ms)` both clocks, `sleep(ms, counts)` the Mac asleep. */
function fakeTime() {
  let monotonic = 1000;
  let wall = Date.parse('2026-12-24T22:00:00.000Z');
  return {
    source: { monotonic: () => monotonic, wall: () => wall },
    awake(ms) {
      // The download manager reads the clock every second.
      for (let left = ms; left > 0; left -= 1000) {
        monotonic += Math.min(1000, left);
        wall += Math.min(1000, left);
        this.tick?.();
      }
    },
    /** macOS: the monotonic clock stops while asleep. Windows: it goes on (`counts`). */
    sleep(ms, counts = false) {
      wall += ms;
      if (counts) monotonic += ms;
    },
    setWall(ms) {
      wall = ms;
    },
  };
}

test('the awake clock leaves out sleep whether or not the monotonic clock counts it, and ignores the wall clock being set back', () => {
  for (const counts of [false, true]) {
    const time = fakeTime();
    const clock = new AwakeClock(time.source);
    time.tick = () => clock.now();
    time.awake(5000);
    assert.equal(clock.now(), 5000);
    assert.equal(clock.slept(), 0);
    time.sleep(8 * 3600_000, counts);
    time.awake(1000);
    assert.equal(clock.now(), counts ? 5000 : 6000, 'eight hours asleep are not time awake');
    assert.ok(clock.slept() >= 8 * 3600_000 - 1000, 'the sleep is noticed');
    assert.equal(clock.slept(), 0, 'and reported once');
  }
  const time = fakeTime();
  const clock = new AwakeClock(time.source);
  time.tick = () => clock.now();
  time.awake(3000);
  time.setWall(Date.parse('2026-01-01T00:00:00.000Z'));
  time.awake(2000);
  assert.equal(clock.now(), 5000, 'setting the wall clock back changes nothing');
  assert.equal(clock.slept(), 0);
});

test('a transfer waiting for the network still waits after the Mac sleeps, is checked soon after it wakes, and gives up after its wait in time awake', () => {
  for (const counts of [false, true]) {
    const time = fakeTime();
    const clock = new AwakeClock(time.source);
    time.tick = () => clock.now();
    const waits = new NetworkWaits(clock);
    const limit = 30 * 60_000;
    const first = waits.plan('job', limit, false);
    assert.equal(first.at - clock.now(), 5000, 'first check in 5 s');
    assert.equal(Date.parse(first.until) - Date.parse(first.since), limit);
    // Some checks while awake: the backoff grows.
    time.awake(5000);
    assert.equal(waits.plan('job', limit, true).at - clock.now(), 10_000);
    time.awake(10_000);
    assert.equal(waits.plan('job', limit, true).at - clock.now(), 20_000);
    time.awake(2000);
    // The lid closes for eight hours. With the wall clock, the wait (30 minutes) was long over.
    time.sleep(8 * 3600_000, counts);
    time.awake(1000);
    assert.ok(clock.slept() > 0);
    const soon = waits.woke();
    assert.equal(soon - clock.now(), WAKE_CHECK_MS, 'checked a few seconds after waking');
    const after = waits.plan('job', limit, true);
    assert.ok(after, 'the wait goes on after the sleep');
    assert.equal(after.at - clock.now(), 5000, 'the backoff starts again from 5 s');
    assert.ok(waits.waited('job') < 60_000, 'sleep is not counted as waiting: ' + waits.waited('job'));
    assert.equal(Date.parse(after.until) - Date.parse(after.since), limit);
    assert.ok(Date.parse(after.until) > time.source.wall(), 'the shown end of the wait is still ahead');
    // It does not wait for ever: after 30 minutes awake it gives up.
    let plan = after;
    let checks = 0;
    while (plan) {
      time.awake(plan.at - clock.now());
      plan = waits.plan('job', limit, true);
      checks++;
      assert.ok(checks < 100, 'the wait ends');
    }
    assert.ok(waits.waited('job') >= limit && waits.waited('job') < limit + 2000, 'gave up at the end of the wait: ' + waits.waited('job'));
    // A wait of 0 minutes means no wait at all.
    assert.equal(waits.plan('other', 0, false), undefined);
  }
});

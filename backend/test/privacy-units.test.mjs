// Run after npm run build. The pieces that keep proxy logins private, one at a time: redaction of
// log lines, errors and crash output (utils/redact.ts, utils/crash.ts), how a proxy address and
// its login are taken apart and handed to each tool (services/tool-options.ts), the CLI's --debug
// output, and the startup sweep of temporary folders that killed engines left (utils/private-temp.ts).
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readdir, symlink, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { scratchDir } from './scratch.mjs';
import { loggableUrl, publicProxy, ProxyAddressError, redactText, rememberLogin, rememberSecret, splitProxy, withLogin } from '../dist/utils/redact.js';
import { aria2ProxyOptions, curlProxyOptions, routeProxy, ytdlpProxyOptions } from '../dist/services/tool-options.js';
import { sweepLeftovers } from '../dist/utils/private-temp.js';
import { redact as cliRedact } from '../dist/cli/client.js';
import { toolEnv } from '../dist/utils/children.js';
import { curlSource, extractorContext } from '../dist/services/source-info.js';

const SECRET = 'not-a-real-secret';

test('log lines, errors and replies lose logins in URLs, the gate login, Basic credentials and registered secrets', () => {
  assert.equal(redactText('via http://fluxtest:' + SECRET + '@127.0.0.1:8080/x'), 'via http://***@127.0.0.1:8080/x');
  assert.equal(redactText('socks5h://user@10.0.0.1:1080'), 'socks5h://***@10.0.0.1:1080');
  assert.equal(redactText('gate flux-0123456789abcdef01:' + 'ab'.repeat(24) + ' refused'), 'gate *** refused');
  assert.equal(redactText('Proxy-Authorization: Basic Zmx1eHRlc3Q6bm90LWEtcmVhbC1zZWNyZXQ='), 'Proxy-Authorization: Basic ***');
  assert.equal(redactText('no secret here, https://example.com/a?b=c'), 'no secret here, https://example.com/a?b=c');
  // A registered login is removed bare, URL-encoded and as Basic credentials, until it is released.
  const release = rememberLogin('fluxtest', 'p@ss word!42');
  assert.equal(redactText('password p@ss word!42 or p%40ss%20word!42'), 'password *** or ***');
  assert.equal(redactText(Buffer.from('fluxtest:p@ss word!42').toString('base64')), '***');
  release();
  assert.equal(redactText('p@ss word!42'), 'p@ss word!42');
  // Short values are not removed everywhere (the log would become unreadable), only from URLs.
  const short = rememberSecret('abc');
  assert.equal(redactText('abc'), 'abc');
  short();
  assert.equal(loggableUrl('https://u:' + SECRET + '@tracker.example/rss?passkey=0f0f'), 'https://tracker.example/rss?***');
  assert.equal(loggableUrl('magnet:?xt=urn:btih:abc'), 'magnet:?***');
});

test('a proxy address and its login are taken apart; errors never repeat the address', () => {
  assert.deepEqual(splitProxy('http://fluxtest:' + SECRET + '@127.0.0.1:8080/'), {
    address: 'http://127.0.0.1:8080',
    login: { user: 'fluxtest', pass: SECRET },
  });
  assert.deepEqual(splitProxy('socks5h://127.0.0.1:9050'), { address: 'socks5h://127.0.0.1:9050', login: undefined });
  assert.deepEqual(splitProxy('http://a%40b:p%3Aq%25@[::1]:3128').login, { user: 'a@b', pass: 'p:q%' });
  assert.equal(publicProxy('http://fluxtest:' + SECRET + '@127.0.0.1:8080'), 'http://127.0.0.1:8080');
  for (const bad of ['not a url ' + SECRET, 'http://user:' + SECRET + '%0A@host:1', 'http://:' + SECRET + '%ZZ@host:1']) {
    assert.throws(() => splitProxy(bad), (err) => err instanceof ProxyAddressError && !err.message.includes(SECRET));
  }
  const login = { user: 'a b"c', pass: "p'q\\r:s@t" };
  assert.deepEqual(splitProxy(withLogin('socks5://127.0.0.1:1080', login)).login, login);
});

test('each tool gets the proxy in its own syntax, for its standard input, and control characters are refused', () => {
  const p = routeProxy('http://' + encodeURIComponent('flux user') + ':' + encodeURIComponent('pa"ss\\w') + '@127.0.0.1:8080');
  assert.deepEqual(curlProxyOptions(p), ['proxy = "http://127.0.0.1:8080"', 'proxy-user = "flux user:pa\\"ss\\\\w"', 'noproxy = ""']);
  assert.deepEqual(aria2ProxyOptions(p), ['all-proxy=http://127.0.0.1:8080', 'all-proxy-user=flux user', 'all-proxy-passwd=pa"ss\\w', 'proxy-method=get']);
  assert.deepEqual(aria2ProxyOptions({ ...p, tunnel: true }).at(-1), 'proxy-method=tunnel');
  assert.deepEqual(ytdlpProxyOptions({ url: 'http://127.0.0.1:1', user: "o'k", pass: 'x' }), ["--proxy 'http://o'\"'\"'k:x@127.0.0.1:1'"]);
  assert.throws(() => curlProxyOptions({ url: 'http://127.0.0.1:1', user: 'a', pass: 'b\nproxy = "http://evil"' }), /control characters/);
  assert.throws(() => aria2ProxyOptions({ url: 'http://127.0.0.1:1', user: 'a', pass: 'b\nall-proxy=http://evil' }), /control characters/);
});

test('the source address goes to yt-dlp and curl on standard input, never as an option', () => {
  const proxy = { url: 'http://127.0.0.1:1', user: 'fluxtest', pass: SECRET };
  const { args, input } = extractorContext({ url: 'https://media.test/v?token=abc', referer: 'https://media.test/' }, undefined, proxy);
  assert.ok(!args.some((a) => a.includes('media.test') || a.includes(SECRET)), 'no address or login in the arguments');
  assert.deepEqual(args.slice(-2), ['--config-locations', '-']);
  const lines = input.trim().split('\n');
  assert.equal(lines.at(-1), "'https://media.test/v?token=abc'", 'the address is the last, quoted argument');
  assert.ok(lines.includes("--referer 'https://media.test/'"));
  assert.ok(input.includes(SECRET), 'the proxy login is on standard input');
  // "--" cannot guard the address in a yt-dlp config, so anything that looks like an option is refused.
  assert.throws(() => extractorContext({ url: 'https://media.test/' }, undefined, undefined, '--exec=touch x'), /not an address/);
  assert.throws(() => extractorContext({ url: 'https://media.test/\nx' }), /control characters/);
  assert.deepEqual(curlSource('https://a.test/[1-2]', 'https://a.test/').split('\n').slice(0, 3), ['url = "https://a.test/[1-2]"', 'globoff', 'referer = "https://a.test/"']);
  assert.throws(() => curlSource('https://a.test/\nurl = "http://evil"'), /control characters/);
});

test('tools do not inherit the engine token, app login channel or Tor proxy credentials', () => {
  const env = toolEnv({
    PATH: '/bin',
    FLUX_TOKEN: 'x',
    KELEX_TOKEN: 'y',
    FLUX_VAULT_SOCKET: '/s',
    FLUX_TOR_PROXY: 'socks5h://fixture:fixture-password@127.0.0.1:9050',
    KELEX_TOR_PROXY: 'socks5h://fixture:legacy-password@127.0.0.1:9050',
  });
  assert.deepEqual(env, { PATH: '/bin' });
});

test('flx --debug hides passwords, tokens and logins in URLs', () => {
  const body = JSON.stringify({ url: 'http://a.example/x', proxy: 'http://fluxtest:' + SECRET + '@127.0.0.1:8080', password: 'pw-123456', token: 'tok' });
  const shown = cliRedact(body);
  assert.ok(!shown.includes(SECRET));
  assert.ok(!shown.includes('pw-123456'));
  assert.match(shown, /"proxy":"http:\/\/\*\*\*@127\.0\.0\.1:8080"/);
  assert.match(shown, /"password":"\[hidden\]"/);
});

test('a crash prints the error without logins and exits with 1', async () => {
  const crash = new URL('../dist/utils/crash.js', import.meta.url).href;
  for (const kind of ['throw', 'reject']) {
    const code =
      `const { installCrashHandlers } = await import(${JSON.stringify(crash)}); installCrashHandlers();` +
      `const err = new Error('proxy http://fluxtest:${SECRET}@127.0.0.1:8080 said Proxy-Authorization: Basic Zmx1eHRlc3Q6bm90LWEtcmVhbC1zZWNyZXQ=');` +
      (kind === 'throw' ? 'setTimeout(() => { throw err; });' : 'Promise.reject(err);');
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', env: { PATH: process.env.PATH } });
    assert.equal(child.status, 1, kind);
    assert.match(child.stderr, kind === 'throw' ? /^Uncaught exception: Error: proxy http:\/\/\*\*\*@127\.0\.0\.1:8080/ : /^Unhandled rejection: Error: proxy http:\/\/\*\*\*@/);
    assert.ok(!child.stderr.includes(SECRET), kind);
    assert.ok(!child.stderr.includes('Zmx1eHRlc3Q6'), kind);
  }
});

test('the startup sweep removes folders of engines that are gone and old option folders, and nothing else', async () => {
  const base = await scratchDir('flux-sweep-');
  // A process that has exited: its id is free.
  const gone = spawn(process.execPath, ['-e', '']);
  await once(gone, 'exit');
  const dead = gone.pid;
  const outside = join(base, 'outside');
  await mkdir(outside);
  const made = {
    deadRun: 'flux-run-' + dead + '-AbCdEf',
    liveRun: 'flux-run-' + process.pid + '-AbCdEf',
    oldGate: 'flux-gate-Old123',
    oldLogin: 'flux-login-Old123',
    oldSession: 'flux-session-Old123',
    newGate: 'flux-gate-New123',
    other: 'flux-media-Old123',
  };
  for (const name of Object.values(made)) await mkdir(join(base, name));
  await writeFile(join(base, made.deadRun, 'cookies.txt'), 'x');
  await symlink(outside, join(base, 'flux-run-' + dead + '-Link01'));
  await writeFile(join(base, 'flux-gate-File01'), 'not a folder');
  const old = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  for (const name of [made.oldGate, made.oldLogin, made.oldSession, made.other]) await utimes(join(base, name), old, old);

  const removed = await sweepLeftovers(base);
  assert.deepEqual(removed.sort(), [made.deadRun, made.oldGate, made.oldLogin, made.oldSession].sort());
  const left = await readdir(base);
  for (const name of [made.liveRun, made.newGate, made.other, 'flux-run-' + dead + '-Link01', 'flux-gate-File01', 'outside'])
    assert.ok(left.includes(name), name + ' was kept');
});

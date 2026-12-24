// Run after npm run build. A direct connection for a torrent, while Tor is the default for new
// downloads, is a decision made for that one transfer in FLUX itself: the engine never falls back to
// direct on its own, a retry keeps the route the transfer was given, a paired browser cannot opt
// out of Tor, and nothing here changes the Tor setting. The tools are stand-ins that record what
// they are given and fail, so no tracker, peer or Tor relay is ever contacted.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { chmod, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { scratchDir } from './scratch.mjs';
import { rawFetch } from './auth-env.mjs';
import { closedPort, listen, startEngine, until } from './net-fixtures.mjs';

const magnet = (c) => 'magnet:?xt=urn:btih:' + c.repeat(40) + '&dn=fixture';

async function scratch(prefix) {
  const dir = await scratchDir('flux-direct-' + prefix + '-');
  return { dir, home: join(dir, 'home'), downloads: join(dir, 'downloads') };
}

/**
 * aria2c and curl stand-ins: each records its arguments and standard input, then fails with an
 * error that is retried but is not a network outage (so the transfer does not wait for the network).
 */
async function failingTools(dir) {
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
if (argv.includes('--version') || argv.includes('-V')) { process.stdout.write(name + ' 0.0.0-test\\n'); process.exit(0); }
fs.writeFileSync(path.join(${JSON.stringify(records)}, name + '-' + process.pid + '.json'), JSON.stringify({ name, argv, input }));
if (name === 'aria2c') { process.stdout.write('[ERROR] errorCode=1 Unknown error from the test tool\\n'); process.exit(1); }
if (name === 'curl') { process.stderr.write('curl: (22) The requested URL returned error: 503\\n'); process.exit(22); }
process.exit(1);
`;
  for (const name of ['aria2c', 'curl', 'yt-dlp', 'ffmpeg', 'ffprobe']) {
    await writeFile(join(bin, name), script);
    await chmod(join(bin, name), 0o755);
  }
  const read = async (name) =>
    (await Promise.all((await readdir(records)).map(async (file) => JSON.parse(await readFile(join(records, file), 'utf8'))))).filter(
      (r) => r.name === name,
    );
  return { bin, read };
}

/** A port that accepts TCP connections and closes them: "Tor is running" to the engine's check. */
async function fakeTor(t) {
  const server = net.createServer((socket) => socket.destroy());
  const port = await listen(server);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return port;
}

const jobOf = (res) => res.body.download ?? res.body;
const routeIn = (record) => record.argv.join(' ') + '\n' + record.input;

test('a direct torrent under the Tor default stays direct through every retry, and the Tor setting is unchanged', async (t) => {
  const { dir, home, downloads } = await scratch('retry');
  const tools = await failingTools(dir);
  const torPort = await fakeTor(t);
  const { call } = await startEngine(t, {
    HOME: home,
    DOWNLOAD_DIR: downloads,
    FLUX_TOOL_DIR: tools.bin,
    FLUX_TOR_PROXY: 'socks5h://127.0.0.1:' + torPort,
  });
  assert.equal((await call('/system/settings', 'POST', { torDefault: true, maxRetries: 1 })).status, 200);

  // Not saying is not a choice: refused, never started direct on the engine's own.
  const unsaid = await call('/downloads', 'POST', { url: magnet('a') });
  assert.equal(unsaid.status, 400, JSON.stringify(unsaid.body));
  assert.match(unsaid.body.error, /direct connection/);
  assert.equal((await tools.read('aria2c')).length, 0, 'nothing reached aria2 for a refused torrent');

  const added = await call('/downloads', 'POST', { url: magnet('b'), useTor: false });
  assert.equal(added.status < 300, true, JSON.stringify(added.body));
  const job = jobOf(added);
  assert.equal(job.useTor, false);
  assert.equal(job.proxy, undefined);

  // The first attempt and its automatic retry both fail; the transfer then stops with an error.
  const failed = await until(
    async () => (await call('/downloads/' + job.id)).body,
    (j) => j.status === 'error',
    'The direct torrent should fail after its retry',
    30000,
  );
  assert.equal(failed.useTor, false, 'a retry keeps the direct choice');
  assert.equal(failed.proxy, undefined, 'a retry never adds a route of its own');
  const automatic = await tools.read('aria2c');
  assert.equal(automatic.length, 2, 'one attempt and one retry (maxRetries 1)');

  // A retry the person asks for keeps the same route too.
  assert.equal((await call('/downloads/' + job.id + '/retry', 'POST')).status, 200);
  await until(() => tools.read('aria2c'), (records) => records.length === 3, 'The retry should start aria2 again', 15000);
  for (const record of await tools.read('aria2c')) {
    assert.doesNotMatch(routeIn(record), /all-proxy|socks5h?:\/\/|127\.0\.0\.1:\d+.*proxy/i, 'aria2 got no proxy for the direct torrent');
    assert.match(routeIn(record), /urn:btih:b{40}/);
  }

  // The decision was for this torrent only: the Tor default is still on, and a new web download
  // that does not say still goes through Tor.
  assert.equal((await call('/system/config')).body.torDefault, true, 'the Tor setting is unchanged');
  const web = jobOf(await call('/downloads', 'POST', { url: 'http://127.0.0.1:' + (await closedPort()) + '/after.bin' }));
  assert.equal(web.useTor, true, 'later downloads still take the Tor default');
  for (const id of [job.id, web.id]) assert.equal((await call('/downloads/' + id, 'DELETE')).status, 200);
});

test('a web download through Tor retries through Tor and never directly', async (t) => {
  const { dir, home, downloads } = await scratch('tor-retry');
  const tools = await failingTools(dir);
  const torPort = await fakeTor(t);
  const tor = 'socks5h://127.0.0.1:' + torPort;
  const { call } = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads, FLUX_TOOL_DIR: tools.bin, FLUX_TOR_PROXY: tor });
  assert.equal((await call('/system/settings', 'POST', { torDefault: true, maxRetries: 1 })).status, 200);

  const job = jobOf(await call('/downloads', 'POST', { url: 'http://127.0.0.1:' + (await closedPort()) + '/routed.bin' }));
  assert.equal(job.useTor, true);
  const failed = await until(
    async () => (await call('/downloads/' + job.id)).body,
    (j) => j.status === 'error',
    'The routed download should fail after its retry',
    30000,
  );
  assert.equal(failed.useTor, true, 'still through Tor after its retries');
  assert.equal((await call('/downloads/' + job.id + '/retry', 'POST')).status, 200);
  const attempts = await until(
    async () => [...(await tools.read('curl')), ...(await tools.read('aria2c'))],
    (records) => records.length >= 3,
    'The retry should start the transfer again',
    15000,
  );
  for (const record of attempts) assert.ok(routeIn(record).includes(tor), record.name + ' was given the Tor route on every attempt');
  assert.equal((await call('/downloads/' + job.id, 'DELETE')).status, 200);
});

test('a paired browser cannot choose a direct connection while Tor is the default', async (t) => {
  const { home, downloads } = await scratch('capture');
  const { root, call } = await startEngine(t, { HOME: home, DOWNLOAD_DIR: downloads });
  const origin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
  const json = { 'Content-Type': 'application/json' };
  const asked = await (
    await rawFetch(root + '/api/v1/pair', { method: 'POST', headers: { ...json, Origin: origin }, body: JSON.stringify({ name: 'FLUX Capture (Chrome)' }) })
  ).json();
  assert.equal((await call('/clients/pending/' + asked.id + '/approve', 'POST')).status, 200);
  const { token } = await (await rawFetch(root + '/api/v1/pair/' + asked.id, { headers: { Origin: origin } })).json();
  const as = (path, body) =>
    rawFetch(root + '/api/v1' + path, {
      method: 'POST',
      headers: { ...json, Origin: origin, Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const fixture = 'http://127.0.0.1:' + (await closedPort());

  // Without the Tor default, direct is what every download does anyway.
  const plain = await as('/downloads', { url: fixture + '/plain.bin', useTor: false });
  assert.equal(plain.status < 300, true, JSON.stringify(plain.body));

  assert.equal((await call('/system/settings', 'POST', { torDefault: true })).status, 200);
  for (const [path, body] of [
    ['/downloads', { url: fixture + '/web.bin', useTor: false }],
    ['/downloads', { url: magnet('c'), useTor: false }],
    ['/downloads/inspect', { url: fixture + '/look.bin', useTor: false }],
  ]) {
    const refused = await as(path, body);
    assert.equal(refused.status, 403, path + ' ' + JSON.stringify(refused.body));
    assert.match(refused.body.error, /only in FLUX itself/);
  }
  // A torrent sent without a choice is refused as from FLUX itself, and a web link takes Tor.
  const torrent = await as('/downloads', { url: magnet('d') });
  assert.equal(torrent.status, 400);
  const web = await as('/downloads', { url: fixture + '/tor.bin' });
  assert.equal((web.body.download ?? web.body).useTor, true);
  const list = (await call('/downloads')).body.downloads;
  assert.deepEqual(list.filter((j) => j.type === 'magnet' || j.type === 'torrent'), [], 'no torrent was added');
  for (const j of list) await call('/downloads/' + j.id, 'DELETE');
});

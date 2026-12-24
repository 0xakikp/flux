// Exercises aria2 against one local tracker and one local seed, including magnet metadata exchange.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { authEnv } from './auth-env.mjs';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

function encode(value) {
  if (typeof value === 'number') return Buffer.from('i' + value + 'e');
  if (Array.isArray(value)) return Buffer.concat([Buffer.from('l'), ...value.map(encode), Buffer.from('e')]);
  if (typeof value === 'string' || Buffer.isBuffer(value)) {
    const data = Buffer.from(value);
    return Buffer.concat([Buffer.from(data.length + ':'), data]);
  }
  const parts = [Buffer.from('d')];
  for (const key of Object.keys(value).sort()) parts.push(encode(key), encode(value[key]));
  return Buffer.concat([...parts, Buffer.from('e')]);
}
async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}
async function port() {
  const server = http.createServer();
  const number = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  return number;
}
async function until(read, done, message) {
  let last;
  for (let i = 0; i < 450; i++) {
    last = await read();
    if (done(last)) return last;
    if (last?.status === 'error') throw new Error(last.error);
    await delay(150);
  }
  throw new Error(message + ' (' + (last?.status || '') + ')');
}
test(
  'local torrent file, torrent URL and magnet with a real seed and restart',
  { timeout: 200000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'flux-torrent-'));
    const peers = [],
      workers = [];
    const seedPort = await port(),
      apiPort = await port(),
      clientPort = await port();
    const name = 'flux-fixture.bin';
    let metadata;
    const tracker = http.createServer((req, res) => {
      if (req.url === '/fixture.torrent')
        return res.writeHead(200, { 'Content-Type': 'application/x-bittorrent' }).end(metadata);
      if (req.url.startsWith('/announce?')) {
        const announced = Number(new URL(req.url, 'http://localhost').searchParams.get('port'));
        peers.push(announced);
        const peer = Buffer.from([127, 0, 0, 1, seedPort >> 8, seedPort & 255]);
        return res.end(encode({ interval: 2, peers: announced === seedPort ? Buffer.alloc(0) : peer }));
      }
      res.writeHead(404).end();
    });
    const base = 'http://127.0.0.1:' + (await listen(tracker));
    const api = 'http://127.0.0.1:' + apiPort + '/api/v1';
    const config = join(root, '.aria2');
    const seed = join(root, 'seed');
    const env = {
      ...process.env,
      ...authEnv,
      DOWNLOAD_DIR: join(root, 'queue'),
      PORT: String(apiPort),
      HOST: '127.0.0.1',
      HOME: root,
      XDG_CONFIG_HOME: join(root, 'config'),
      FLUX_MAX_RETRIES: '0',
      FLUX_TOR_DEFAULT: 'false',
      NODE_ENV: 'production',
    };
    function run(cmd, args) {
      const proc = spawn(cmd, args, { env, stdio: 'ignore' });
      workers.push(proc);
      return proc;
    }
    async function stop(proc) {
      if (proc.exitCode !== null || proc.signalCode !== null) return;
      const closed = once(proc, 'exit');
      proc.kill('SIGTERM');
      await closed;
    }
    async function engine() {
      const proc = run(process.execPath, [new URL('../dist/index.js', import.meta.url).pathname]);
      await until(
        () =>
          fetch(api + '/health')
            .then((r) => r.ok)
            .catch(() => false),
        Boolean,
        'engine startup',
      );
      return proc;
    }
    async function request(path, method = 'GET', body, type = 'application/json') {
      const r = await fetch(api + path, {
        method,
        body: type === 'application/json' ? JSON.stringify(body) : body,
        headers: body === undefined ? undefined : { 'Content-Type': type },
      });
      const value = await r.json();
      assert.ok(r.ok, JSON.stringify(value));
      return value;
    }
    try {
      await mkdir(config, { recursive: true });
      await mkdir(seed);
      await writeFile(
        join(config, 'aria2.conf'),
        'enable-dht=false\nenable-dht6=false\nenable-peer-exchange=false\nlisten-port=' +
          clientPort +
          '\n',
      );
      const data = Buffer.alloc(1536 * 1024);
      for (let i = 0; i < data.length; i++) data[i] = i % 251;
      const piece = 16384,
        hashes = [];
      for (let i = 0; i < data.length; i += piece)
        hashes.push(
          createHash('sha1')
            .update(data.subarray(i, i + piece))
            .digest(),
        );
      const info = {
        length: data.length,
        name,
        'piece length': piece,
        pieces: Buffer.concat(hashes),
        private: 1,
      };
      const hash = createHash('sha1').update(encode(info)).digest('hex');
      metadata = encode({ announce: base + '/announce', info });
      const metapath = join(root, 'fixture.torrent');
      await writeFile(metapath, metadata);
      await writeFile(join(seed, name), data);
      const bundle = join(seed, 'Collection');
      await mkdir(bundle);
      const first = data.subarray(0, piece);
      const second = data.subarray(piece, 2 * piece);
      await writeFile(join(bundle, 'one.bin'), first);
      await writeFile(join(bundle, 'two.bin'), second);
      const collection = encode({ announce: base + '/announce', info: {
        name: 'Collection', private: 1, 'piece length': piece, pieces: Buffer.concat(hashes.slice(0, 2)),
        files: [{ length: piece, path: ['one.bin'] }, { length: piece, path: ['two.bin'] }],
      } });
      const bundleMeta = join(root, 'collection.torrent');
      await writeFile(bundleMeta, collection);
      run('aria2c', [
        '--no-conf',
        '--enable-dht=false',
        '--enable-dht6=false',
        '--enable-peer-exchange=false',
        '--listen-port=' + seedPort,
        '--max-upload-limit=256K',
        '--seed-time=10',
        '--seed-ratio=0',
        '--check-integrity=true',
        '-d',
        seed,
        metapath,
        bundleMeta,
      ]);
      await until(async () => peers.includes(seedPort), Boolean, 'local seed announced');
      let server = await engine();
      // The upload limit takes decimals like the download limit, stored in units aria2 accepts.
      await request('/system/speed-limit','POST',{limit:'1.5M',uploadLimit:'1.5M'});
      assert.equal((await request('/system/config')).uploadLimit,'1536K');
      await request('/system/speed-limit','POST',{limit:'off',uploadLimit:'480K'});
      assert.equal((await request('/system/config')).uploadLimit,'480K');
      const path = '/torrents/import?filename=fixture.torrent';
      const bad = await fetch(api + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-bittorrent' },
        body: 'invalid',
      });
      assert.equal(bad.status, 400);
      for (const type of ['file', 'url', 'magnet']) {
        const create = () =>
          type === 'file'
            ? request(path, 'POST', metadata, 'application/x-bittorrent').then((v) => v.download)
            : request('/downloads', 'POST', {
                url:
                  type === 'url'
                    ? base + '/fixture.torrent'
                    : 'magnet:?xt=urn:btih:' + hash + '&tr=' + encodeURIComponent(base + '/announce'),
              });
        const job = await create();
        const item = '/downloads/' + job.id;
        if (type === 'file') {
          assert.equal(
            (await request(path, 'POST', metadata, 'application/x-bittorrent')).duplicate,
            true,
          );
          const live=await until(
            () => request(item),
            (j) => j.downloaded > 0 && j.progress < 100 && j.seeds>=1,
            'connected seed and received torrent pieces',
          );
          assert.ok(live.peers>=live.seeds);
          assert.equal(live.leechers,live.peers-live.seeds);
          await request(item+'/limits','PATCH',{download:524288,upload:24576});
          await request(item + '/pause', 'POST');
          await stop(server);
          server = await engine();
          const paused=await request(item);
          assert.equal(paused.status,'paused');
          assert.equal(paused.torrentUploadLimit,24576);
          assert.equal(paused.torrentDownloadLimit,524288);
          assert.equal((await request('/system/config')).uploadLimit,'480K');
          await request(item + '/resume', 'POST');
        }
        const complete = await until(
          () => request(item),
          (j) => j.status === 'completed',
          type + ' completion',
        );
        assert.deepEqual(await readFile(complete.outputPath), data);
        assert.equal(complete.type, type === 'magnet' ? 'magnet' : 'torrent');
        const logs = (await request(item + '/logs')).logs.join('\n');
        assert.match(logs, /Transfer complete/);
      }
      const { download } = await request(path, 'POST', collection, 'application/x-bittorrent');
      const folder = await until(() => request('/downloads/' + download.id), j => j.status === 'completed', 'multi-file completion');
      assert.deepEqual(await readFile(join(folder.outputPath, 'one.bin')), first);
      assert.deepEqual(await readFile(join(folder.outputPath, 'two.bin')), second);
      assert.equal(folder.size, first.length + second.length);
    } finally {
      for (const worker of workers.reverse()) await stop(worker);
      tracker.closeAllConnections();
      await new Promise((resolve) => tracker.close(resolve));
      await rm(root, { recursive: true, force: true });
    }
  },
);

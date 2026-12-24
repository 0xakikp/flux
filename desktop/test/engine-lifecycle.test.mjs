// Run after building the Mac app, or pass the path to a packaged desktop
// executable as FLUX_DESKTOP_EXECUTABLE (KELEX_DESKTOP_EXECUTABLE still works).
// Uses an isolated loopback queue.
import '../../backend/test/isolation-guard.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const executable =
  process.env.FLUX_DESKTOP_EXECUTABLE ||
  process.env.KELEX_DESKTOP_EXECUTABLE ||
  fileURLToPath(
    new URL(
      '../src-tauri/target/release/bundle/macos/FLUX Desktop.app/Contents/MacOS/flux-desktop',
      import.meta.url,
    ),
  );
const { WebSocketServer } = createRequire(new URL('../../backend/package.json', import.meta.url))('ws');

async function waitFor(check, description) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(100);
  }
  assert.fail(description);
}

test(
  'desktop ignores an engine that cannot prove itself, starts its own and stops it on exit',
  {
    skip: !existsSync(executable) && 'Build the desktop app first',
  },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'flux-lifecycle-'));
    const home = join(dir, 'home');
    // A user's home folder always exists. Without one the window never asks for its engine.
    await mkdir(home);
    // Answers like a current engine but cannot produce the proof, as a squatter on the port would.
    const requests = new Set();
    const impostor = http.createServer((req, res) => {
      requests.add(req.url.split('?')[0]);
      const health = { status: 'ok', service: 'flux', auth: 'token', proof: '0'.repeat(64) };
      const body = req.url.startsWith('/api/v1/health') ? health : { downloads: [] };
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify(body));
    });
    const ws = new WebSocketServer({ server: impostor, path: '/ws/progress' });
    let app;
    try {
      impostor.listen(0, '127.0.0.1');
      await once(impostor, 'listening');
      const port = impostor.address().port;
      const api = 'http://127.0.0.1:' + (port + 1) + '/api/v1';
      app = spawn(executable, [], {
        stdio: 'ignore',
        // A temporary HOME: the engine writes its token there, never to the real ~/.flux.
        env: { ...process.env, HOME: home, PORT: String(port), DOWNLOAD_DIR: join(dir, 'downloads') },
      });
      await waitFor(
        () =>
          fetch(api + '/health')
            .then((r) => r.json())
            .then((h) => h.auth === 'token')
            .catch(() => false),
        'The desktop did not start its bundled engine on the next port',
      );
      const token = (await readFile(join(home, '.flux', 'engine-token'), 'utf8')).trim();
      const headers = { Authorization: 'Bearer ' + token };
      await waitFor(
        () => fetch(api + '/system/config', { headers }).then((r) => r.ok, () => false),
        'The bundled engine did not accept its token',
      );
      assert.equal((await fetch(api + '/system/config', { headers }).then((r) => r.json())).downloadDir, join(dir, 'downloads'));
      assert.equal(ws.clients.size, 0, 'the window connected to the impostor');
      assert.deepEqual([...requests].filter((u) => u !== '/api/v1/health'), [], 'the impostor received requests');

      const exited = once(app, 'exit');
      app.kill('SIGKILL'); // Only the isolated test app, to exercise OS pipe cleanup.
      await exited;
      await waitFor(
        () =>
          fetch(api + '/health')
            .then(() => false)
            .catch(() => true),
        'The sidecar was orphaned when its parent exited',
      );
    } finally {
      for (const client of ws.clients) client.terminate();
      ws.close();
      impostor.closeAllConnections();
      impostor.close();
      if (app?.pid && app.exitCode === null && app.signalCode === null) {
        const exited = once(app, 'exit');
        app.kill();
        await exited;
      }
      await rm(dir, { recursive: true, force: true });
    }
  },
);

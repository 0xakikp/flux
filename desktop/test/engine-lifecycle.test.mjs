// Run after building the Mac app, or pass the path to a packaged desktop
// executable as FLUX_DESKTOP_EXECUTABLE (KELEX_DESKTOP_EXECUTABLE still works).
// Uses an isolated loopback queue.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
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
  'desktop reuses a 2.0 queue, takes over on disconnect and shuts down its own engine on exit',
  {
    skip: !existsSync(executable) && 'Build the desktop app first',
  },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'flux-lifecycle-'));
    const requests = new Set();
    const legacy = http.createServer((req, res) => {
      requests.add(req.url);
      const routes = {
        '/api/v1/health': { version: '2.0.0', status: 'ok' },
        '/api/v1/system/config': { downloadDir: dir, defaultBrowser: null },
        '/api/v1/downloads': { downloads: [] },
        '/api/v1/system/info': { disk: null },
        '/api/v1/system/tor/status': { running: false },
      };
      res.writeHead(routes[req.url] ? 200 : 404, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(JSON.stringify(routes[req.url] || {}));
    });
    const ws = new WebSocketServer({ server: legacy, path: '/ws/progress' });
    const closeLegacy = async () => {
      if (!legacy.listening) return;
      for (const client of ws.clients) client.terminate();
      ws.close();
      const closed = once(legacy, 'close');
      legacy.close();
      legacy.closeAllConnections();
      await closed;
    };
    let app;
    try {
      legacy.listen(0, '127.0.0.1');
      await once(legacy, 'listening');
      const port = legacy.address().port;
      const api = 'http://127.0.0.1:' + port + '/api/v1';
      app = spawn(executable, [], {
        stdio: 'ignore',
        env: { ...process.env, PORT: String(port), DOWNLOAD_DIR: dir },
      });
      await waitFor(
        () => ws.clients.size > 0 && requests.has('/api/v1/downloads'),
        'The native transfer center did not open the existing queue',
      );
      await closeLegacy();
      await waitFor(
        () =>
          fetch(api + '/health')
            .then((r) => r.json())
            .then((h) => ['flux', 'kelex'].includes(h.service))
            .catch(() => false),
        'The desktop did not start its bundled engine after the earlier engine exited',
      );
      const config = await fetch(api + '/system/config').then((r) => r.json());
      assert.equal(config.downloadDir, dir);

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
      await closeLegacy();
      if (app?.pid && app.exitCode === null && app.signalCode === null) {
        const exited = once(app, 'exit');
        app.kill();
        await exited;
      }
      await rm(dir, { recursive: true, force: true });
    }
  },
);

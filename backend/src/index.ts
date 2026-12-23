import Fastify from 'fastify';
import { engineVersion } from './version.js';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import sensible from '@fastify/sensible';
import { downloadRoutes } from './routes/downloads.js';
import { youtubeRoutes } from './routes/youtube.js';
import { torrentRoutes } from './routes/torrents.js';
import { convertRoutes } from './routes/converter.js';
import { systemRoutes } from './routes/system.js';
import { fileRoutes } from './routes/files.js';
import { rssRoutes } from './routes/rss.js';
import { settingsRoutes } from './routes/settings.js';
import { downloadManager } from './services/download-manager.js';
import { stopExports } from './services/media-studio.js';
import { wsHandler } from './websocket/progress.js';
import { env } from './utils/brand.js';
import { extraOrigins, isLoopbackAddress, loopbackHost, trustedOrigin } from './utils/access.js';

const PORT = Number(process.env.FLUX_PORT || process.env.PORT) || 3001;
const HOST = process.env.HOST || '127.0.0.1';
// The API has no authentication yet, so listening beyond loopback needs an explicit opt-in.
const REMOTE = !isLoopbackAddress(HOST);
if (REMOTE && env('ALLOW_REMOTE') !== '1') {
  console.error(`Refusing to listen on ${HOST}: the FLUX Engine API is meant for this machine only. Set FLUX_ALLOW_REMOTE=1 to override.`);
  process.exit(1);
}

async function main() {
const app = Fastify({
  logger: true,
  // No proxy sits in front of the engine; never trust X-Forwarded-* headers.
  trustProxy: false,
});

const origins = extraOrigins();
app.addHook('onRequest', async (request, reply) => {
  if (!REMOTE && !loopbackHost(request.headers.host)) {
    return reply.code(403).send({ error: 'The FLUX Engine only answers requests addressed to this machine.' });
  }
  if (request.headers.origin && !trustedOrigin(request.headers.origin, origins)) {
    return reply.code(403).send({ error: 'Open FLUX or use the browser extension.' });
  }
  if (request.url.startsWith('/api/')) await downloadManager.ready;
});
await app.register(cors, {
  origin: (origin, cb) => cb(null, !origin || trustedOrigin(origin, origins)),
  methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
});

await app.register(sensible);
await app.register(websocket);

// WebSocket for real-time progress
await app.register(async function (fastify) {
  fastify.get('/ws/progress', { websocket: true }, wsHandler);
});

// API routes
await app.register(downloadRoutes, { prefix: '/api/v1/downloads' });
await app.register(youtubeRoutes, { prefix: '/api/v1/youtube' });
await app.register(torrentRoutes, { prefix: '/api/v1/torrents' });
await app.register(convertRoutes, { prefix: '/api/v1/convert' });
await app.register(systemRoutes, { prefix: '/api/v1' });
await app.register(fileRoutes, { prefix: '/api/v1/files' });
await app.register(rssRoutes, { prefix: '/api/v1/rss' });
await app.register(settingsRoutes, { prefix: '/api/v1/settings' });

// Health check
// `service` stays 'kelex' for one release: browser extensions installed before the FLUX rename
// only trust an engine that answers with that name. New clients accept 'flux' or 'kelex'.
const health = { status: 'ok', service: 'kelex', product: 'flux', version: engineVersion, queueBatch: true, torrentImport: true, browserHandoff: true, sourceInspection: true };
app.get('/health', async () => health);
app.get('/api/v1/health', async () => health);

try {
  await app.listen({ port: PORT, host: HOST });
  console.log(`FLUX Engine running on http://${HOST}:${PORT}`);
} catch (err: any) {
  if (env('DESKTOP_PIPE') !== '1' && (err.code === 'EPERM' || err.code === 'EADDRINUSE')) {
    try {
      await app.listen({ port: PORT, host: '127.0.0.1' });
      console.log(`FLUX Engine running on http://127.0.0.1:${PORT}`);
    } catch (err2) {
      const fallbackPort = PORT + 1;
      await app.listen({ port: fallbackPort, host: '127.0.0.1' });
      console.log(`FLUX Engine running on http://127.0.0.1:${fallbackPort}`);
    }
  } else {
    app.log.error(err);
    process.exit(1);
  }
}

let stopping = false;
async function shutdown(reason: string) {
  if (stopping) return;
  stopping = true;
  app.log.info({ reason }, 'Shutting down FLUX Engine');
  try {
    await stopExports();
    await downloadManager.shutdown();
    await app.close();
  } catch (err) {
    app.log.error(err);
  }
  process.exit(0);
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => void shutdown(signal));
}
if (env('DESKTOP_PIPE') === '1') {
  process.stdin.once('end', () => void shutdown('desktop closed'));
  process.stdin.resume();
}
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

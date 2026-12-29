import './utils/isolation-check.js';
import Fastify, { type FastifyRequest } from 'fastify';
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
import { broadcast, wsHandler } from './websocket/progress.js';
import { clientRoutes } from './routes/clients.js';
import { allowed, identify, initAuth, onPairingRequest, proof, ticketRoute, validTicket } from './utils/auth.js';
import { downloadRoot, env, stateDir, toolsHome } from './utils/brand.js';
import { credentialStore } from './services/credentials.js';
import { rssManager } from './services/rss.js';
import { extraOrigins, isLoopbackAddress, loopbackHost, trustedOrigin } from './utils/access.js';
import { logDestination } from './utils/logger.js';
import { redactText } from './utils/redact.js';
import { sweepLeftovers } from './utils/private-temp.js';
import { crashed, installCrashHandlers } from './utils/crash.js';
import { LOCKED_EXIT, lockDataFolder } from './utils/engine-lock.js';

const isPublic = (method: string, path: string) =>
  (method === 'GET' && (path === '/health' || path === '/api/v1/health' || /^\/api\/v1\/pair\/[0-9a-f]{32}$/.test(path))) ||
  (method === 'POST' && path === '/api/v1/pair');

const PORT = Number(process.env.FLUX_PORT || process.env.PORT) || 3001;
const HOST = process.env.HOST || '127.0.0.1';
// The API is for this machine. Listening beyond loopback needs an explicit opt-in.
const REMOTE = !isLoopbackAddress(HOST);
if (REMOTE && env('ALLOW_REMOTE') !== '1') {
  console.error(`Refusing to listen on ${HOST}: the FLUX Engine API is meant for this machine only. Set FLUX_ALLOW_REMOTE=1 to override.`);
  process.exit(1);
}

// A crash report (what the desktop app copies to engine.log) never carries a proxy login or a
// logged-in URL: the error is printed redacted, then the engine exits as Node would.
installCrashHandlers();

async function main() {
// One engine per data folder (utils/engine-lock.ts), taken before anything is loaded.
const lock = await lockDataFolder(stateDir());
if (!lock.held) {
  console.error(
    `Another FLUX Engine (process ${lock.by}) is already using ${stateDir()}. ` +
      'Two engines would run the same transfers and save over each other. Quit it first (flx server stop).',
  );
  process.exit(LOCKED_EXIT);
}
// Services do nothing until started, so importing one elsewhere never touches anyone's data.
// Private temporary folders that killed engines left behind (utils/private-temp.ts).
void sweepLeftovers().then((removed) => removed.length && console.log('Removed ' + removed.length + ' temporary folders left by stopped engines'));
void downloadManager.start();
credentialStore.start();
rssManager.start();
await initAuth();
onPairingRequest((request) => broadcast('pair.request', request));
const app = Fastify({
  logger: {
    // Query strings can carry media tickets, and URLs can carry signed links: log paths only.
    serializers: {
      req: (req) => ({ method: req.method, url: req.url.split(/[?#]/)[0], remotePort: req.socket?.remotePort }),
    },
    // Unbuffered, so a killed desktop app cannot leave the engine stuck flushing at exit (utils/logger.ts).
    stream: logDestination,
  },
  // No proxy sits in front of the engine; never trust X-Forwarded-* headers.
  trustProxy: false,
});

// Set by the auth hook below (utils/auth.ts declares it).
app.decorateRequest('fluxScope', undefined);
// Fastify's own 404 logs and repeats the whole address, query string included (a media ticket, a
// signed link). This one names the path only, and logs nothing.
app.setNotFoundHandler((request, reply) => {
  const path = request.url.split(/[?#]/)[0];
  reply.code(404).send({ error: 'Not Found', message: `Route ${request.method}:${path} not found`, statusCode: 404 });
});

const origins = extraOrigins();
app.addHook('onRequest', async (request, reply) => {
  // A request target never holds a fragment. The router cuts the path at "#" as it does at "?",
  // so one would let a path pass the scope check below as one route and reach another.
  if (request.url.includes('#')) return reply.code(400).send({ error: 'The request address is not valid.' });
  if (!REMOTE && !loopbackHost(request.headers.host)) {
    return reply.code(403).send({ error: 'The FLUX Engine only answers requests addressed to this machine.' });
  }
  if (request.headers.origin && !trustedOrigin(request.headers.origin, origins)) {
    return reply.code(403).send({ error: 'Open FLUX or use the browser extension.' });
  }
});
// An error reply never echoes a proxy login or a logged-in URL, whatever produced its message.
app.addHook('onSend', async (_request, reply, payload) => {
  if (reply.statusCode < 400 || typeof payload !== 'string') return payload;
  return redactText(payload);
});
// A refused WebSocket upgrade (no ticket, wrong Host, unknown path) is answered over a raw socket
// that the HTTP server no longer tracks. Close it, or it stays open and blocks shutdown.
app.addHook('onResponse', async (request, reply) => {
  if (request.headers.upgrade && reply.statusCode !== 101) request.raw.socket?.destroy();
});
await app.register(cors, {
  origin: (origin, cb) => cb(null, !origin || trustedOrigin(origin, origins)),
  methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
});
// After CORS, so a browser client can read why it was refused.
app.addHook('onRequest', async (request, reply) => {
  if (request.method !== 'OPTIONS') {
    const path = request.url.split(/[?#]/)[0];
    if (!isPublic(request.method, path)) {
      const who = identify(request.headers.authorization, request.headers.origin);
      if (who) {
        if (!allowed(who.scope, request.method, path))
          return reply.code(403).send({ error: 'This connection can send links to FLUX, but not change its settings or files.' });
        request.fluxScope = who.scope;
      } else if (!(request.method === 'GET' && ticketRoute(path) && validTicket((request.query as { t?: string })?.t))) {
        return reply.code(401).send({ error: 'Connect to FLUX first.', auth: 'token' });
      }
    }
  }
  if (request.url.startsWith('/api/')) await downloadManager.ready;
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
await app.register(clientRoutes, { prefix: '/api/v1' });

// Health check
// `service` stays 'kelex' for one release: browser extensions installed before the FLUX rename
// only trust an engine that answers with that name. New clients accept 'flux' or 'kelex'.
// `auth: 'token'` tells clients to send a token, and to check `proof` first (see utils/auth.ts).
const health = { status: 'ok', service: 'kelex', product: 'flux', version: engineVersion, queueBatch: true, torrentImport: true, browserHandoff: true, sourceInspection: true, auth: 'token' };
const answerHealth = async (request: FastifyRequest) => {
  const { challenge, client } = request.query as { challenge?: string; client?: string };
  if (!challenge) return health;
  return { ...health, proof: proof(challenge, request.socket.localPort ?? 0, client) ?? null };
};
app.get('/health', answerHealth);
app.get('/api/v1/health', answerHealth);

try {
  await app.listen({ port: PORT, host: HOST });
  console.log(`FLUX Engine running on http://${HOST}:${PORT}`);
  // Which folders this engine uses, so a development or test run can be checked from its own log.
  app.log.info(
    { downloads: downloadRoot(), state: stateDir(), tools: toolsHome(), isolated: env('ISOLATED') === '1' },
    'Data folders',
  );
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
    // Never let a lingering connection keep the engine alive after it was asked to stop.
    await Promise.race([app.close(), new Promise((resolve) => setTimeout(resolve, 3000).unref())]);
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

main().catch(crashed('The engine could not start'));

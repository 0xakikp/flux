import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { downloadManager } from '../services/download-manager.js';
import { searchPublicTorrents } from '../services/torrent-search.js';
import { FetchError, RouteError } from '../services/routed-fetch.js';
import { redactText } from '../utils/redact.js';

// `useTor=false` in a query string: this torrent or search is direct by the person's choice.
const choice = z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true'));

// `url` is accepted too: CLIs before 3.0.0 sent the link under that name.
const addSchema = z
  .object({
    magnet: z.string().min(1).optional(),
    url: z.string().min(1).optional(),
    filename: z.string().optional(),
    // Torrents connect to peers directly. Under the Tor default, only `useTor: false` adds one.
    useTor: z.boolean().optional(),
  })
  .refine((b) => b.magnet || b.url, { message: 'A magnet link or .torrent URL is required.' });

export async function torrentRoutes(fastify: FastifyInstance) {
  const limit = 8 * 1024 * 1024;
  fastify.addContentTypeParser('application/x-bittorrent', { parseAs: 'buffer', bodyLimit: limit },
    (_req, body, done) => done(null, body));
  fastify.post('/import', { bodyLimit: limit }, async (request, reply) => {
    if (!Buffer.isBuffer(request.body) || !request.body.length)
      return reply.code(400).send({ error: 'Choose a .torrent file.' });
    const query = z.object({ filename: z.string().min(1).max(255), useTor: choice }).safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: 'A torrent filename is required.' });
    try {
      const result = await downloadManager.importTorrent(request.body, query.data.filename, query.data.useTor);
      return reply.code(result.duplicate ? 200 : 201).send(result);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : 'Torrent import failed.' });
    }
  });
  fastify.post('/add', async (request, reply) => {
    const parsed = addSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Invalid torrent.' });
    const link = (parsed.data.magnet || parsed.data.url)!.trim();
    try {
      const download = downloadManager.create({
        url: link,
        type: link.startsWith('magnet:') ? 'magnet' : 'torrent',
        filename: parsed.data.filename,
        useTor: parsed.data.useTor,
      });
      return reply.status(201).send(download);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : 'Could not add the torrent.' });
    }
  });

  // Through the route the caller chose, or the Tor default; refused (409) rather than sent
  // directly when that route cannot be used, and 502 when the index cannot be reached.
  fastify.get('/search', async (request, reply) => {
    const parsed = z.object({ q: z.string().min(1).max(500), useTor: choice }).safeParse(request.query);
    if (!parsed.success) return fastify.httpErrors.badRequest('Query required');
    const { q, useTor } = parsed.data;
    try {
      const results = await searchPublicTorrents(q, downloadManager.lookupRoute(useTor, 'the Tor choice for this search'));
      return { results, query: q, total: results.length };
    } catch (err) {
      const status = err instanceof RouteError ? 409 : err instanceof FetchError ? 502 : 500;
      const error = err instanceof RouteError || err instanceof FetchError ? err.message : 'The torrent search failed.';
      request.log.warn({ err: redactText((err as Error).message) }, 'Torrent search failed');
      return reply.code(status).send({ results: [], query: q, total: 0, error });
    }
  });
}

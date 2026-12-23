import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { downloadManager } from '../services/download-manager.js';
import { searchPublicTorrents } from '../services/torrent-search.js';

const addSchema = z.object({
  magnet: z.string().min(1),
  filename: z.string().optional(),
});

export async function torrentRoutes(fastify: FastifyInstance) {
  const limit = 8 * 1024 * 1024;
  fastify.addContentTypeParser('application/x-bittorrent', { parseAs: 'buffer', bodyLimit: limit },
    (_req, body, done) => done(null, body));
  fastify.post('/import', { bodyLimit: limit }, async (request, reply) => {
    if (!Buffer.isBuffer(request.body) || !request.body.length)
      return reply.code(400).send({ error: 'Choose a .torrent file.' });
    const query = z.object({ filename: z.string().min(1).max(255) }).safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: 'A torrent filename is required.' });
    try {
      const result = await downloadManager.importTorrent(request.body, query.data.filename);
      return reply.code(result.duplicate ? 200 : 201).send(result);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : 'Torrent import failed.' });
    }
  });
  fastify.post('/add', async (request, reply) => {
    const body = addSchema.parse(request.body);
    const download = downloadManager.create({
      url: body.magnet,
      type: body.magnet.startsWith('magnet:') ? 'magnet' : 'torrent',
      filename: body.filename,
    });
    return reply.status(201).send(download);
  });

  fastify.get('/search', async (request) => {
    const { q } = request.query as { q: string };
    if (!q) return fastify.httpErrors.badRequest('Query required');
    const results = await searchPublicTorrents(q);
    return { results, query: q, total: results.length };
  });
}

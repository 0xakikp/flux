import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { downloadManager } from '../services/download-manager.js';
import { searchPublicTorrents } from '../services/torrent-search.js';

// `url` is accepted too: CLIs before 3.0.0 sent the link under that name.
const addSchema = z
  .object({
    magnet: z.string().min(1).optional(),
    url: z.string().min(1).optional(),
    filename: z.string().optional(),
  })
  .refine((b) => b.magnet || b.url, { message: 'A magnet link or .torrent URL is required.' });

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
    const parsed = addSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Invalid torrent.' });
    const link = (parsed.data.magnet || parsed.data.url)!.trim();
    try {
      const download = downloadManager.create({
        url: link,
        type: link.startsWith('magnet:') ? 'magnet' : 'torrent',
        filename: parsed.data.filename,
      });
      return reply.status(201).send(download);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : 'Could not add the torrent.' });
    }
  });

  fastify.get('/search', async (request) => {
    const { q } = request.query as { q: string };
    if (!q) return fastify.httpErrors.badRequest('Query required');
    const results = await searchPublicTorrents(q);
    return { results, query: q, total: results.length };
  });
}

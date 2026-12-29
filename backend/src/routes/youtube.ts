import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { downloadManager, RouteRefusal } from '../services/download-manager.js';
import { resolveBinary } from '../utils/dependencies.js';
import { extractorContext, lookup } from '../services/source-info.js';
import { redactLogLine } from '../utils/redact.js';

const downloadSchema = z.object({
  url: z.string().url(),
  quality: z.string().optional(),
  format: z.string().optional(),
  cookiesFromBrowser: z.string().optional(),
});

/**
 * Runs yt-dlp for a lookup through the route new downloads take (Tor when it is the default), with
 * the address and the route on standard input. Refused, never sent directly, if the route cannot
 * be kept.
 */
async function extractor(target: string, url: string, args: string[]) {
  const route = await downloadManager.lookupProxy({ extractor: true });
  try {
    const context = extractorContext({ url }, undefined, route.proxy, target);
    return await lookup(await resolveBinary('yt-dlp', downloadManager.lookupRoute()), [...context.args, ...args], {
      input: context.input,
      timeout: 60000,
      maxBuffer: 32 * 1024 * 1024,
    });
  } finally {
    route.close();
  }
}

export async function youtubeRoutes(fastify: FastifyInstance) {
  // Get info for a specific URL
  fastify.get('/info', async (request, reply) => {
    const { url } = request.query as { url?: string };
    if (!url || !URL.canParse(url) || !/^https?:\/\//i.test(url)) return fastify.httpErrors.badRequest('URL required');
    let output: string;
    try {
      output = await extractor(url, url, ['--dump-json', '--no-download', '--no-warnings']);
    } catch (err) {
      if (err instanceof RouteRefusal) return reply.code(409).send({ error: err.message });
      if ((err as NodeJS.ErrnoException).code === 'ENOENT')
        return fastify.httpErrors.badRequest('yt-dlp is not installed on this system. Run "brew install yt-dlp" to install it.');
      return fastify.httpErrors.badRequest('Failed to fetch video info');
    }
    try {
      const info = JSON.parse(output);
      return {
        id: info.id,
        title: info.title,
        uploader: info.uploader,
        duration: info.duration,
        thumbnail: info.thumbnail,
        formats: info.formats?.map((f: any) => ({
          formatId: f.format_id,
          ext: f.ext,
          resolution: f.resolution,
          fps: f.fps,
          filesize: f.filesize,
          vcodec: f.vcodec,
          acodec: f.acodec,
        })),
      };
    } catch {
      return fastify.httpErrors.internalServerError('Failed to parse video info');
    }
  });

  // Search YouTube by query text
  fastify.get('/search', async (request, reply) => {
    const { q } = request.query as { q?: string };
    if (!q) return fastify.httpErrors.badRequest('Query required');
    let output: string;
    try {
      output = await extractor('ytsearch10:' + q, 'https://www.youtube.com/', [
        '--dump-json',
        '--no-download',
        '--no-warnings',
        '--playlist-items',
        '10',
        '--extractor-args',
        'youtube:player_client=web',
      ]);
    } catch (err) {
      if (err instanceof RouteRefusal) return reply.code(409).send({ error: err.message, results: [], query: q, total: 0 });
      if ((err as NodeJS.ErrnoException).code === 'ENOENT')
        return { results: [], query: q, total: 0, error: 'yt-dlp is not installed. Run "brew install yt-dlp" to install YouTube support.' };
      // If yt-dlp failed, return empty results with the error so the interface can handle it.
      fastify.log.warn({ err: redactLogLine((err as { stderr?: string }).stderr?.trim() || '') }, 'YouTube search failed');
      return { results: [], query: q, total: 0, error: 'YouTube search requires authentication. Use the URL tab to paste a direct YouTube link.' };
    }
    try {
      const results = output
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const info = JSON.parse(line);
          return {
            id: info.id,
            title: info.title,
            uploader: info.uploader,
            duration: info.duration,
            thumbnail: info.thumbnail,
            viewCount: info.view_count,
            url: `https://www.youtube.com/watch?v=${info.id}`,
          };
        });
      return { results, query: q, total: results.length };
    } catch {
      return fastify.httpErrors.internalServerError('Failed to parse search results');
    }
  });

  fastify.post('/download', async (request, reply) => {
    const body = downloadSchema.parse(request.body);
    const download = downloadManager.create({
      url: body.url,
      type: 'youtube',
      quality: body.quality,
      format: body.format,
      cookiesFromBrowser: body.cookiesFromBrowser,
    });
    return reply.status(201).send(download);
  });
}

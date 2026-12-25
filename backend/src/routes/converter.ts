import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import { downloadManager } from '../services/download-manager.js';
import {
  exportSchema,
  availableFormats,
  frame,
  probe,
  qualities,
  startExport,
  stopExports,
  sweepPartialExports,
  waveform,
  type MediaInfo,
} from '../services/media-studio.js';
import { foldLevels } from '../utils/peaks.js';

interface Source {
  id: string;
  path: string;
  info: MediaInfo;
  work?: string;
  uses: number;
  released: boolean;
  touched: number;
  /** The decoded waveform, kept with the source; every size folds from it. */
  waveform?: Promise<Awaited<ReturnType<typeof waveform>>>;
}
export async function convertRoutes(app: FastifyInstance) {
  // Working folders an earlier engine left when it was killed mid-export: partial files only.
  await sweepPartialExports().catch((err) => app.log.warn(err));
  const sources = new Map<string, Source>();
  const decoding = new AbortController();
  async function clean(source: Source) {
    if (source.uses || !source.released) return;
    sources.delete(source.id);
    if (source.work) await rm(source.work, { recursive: true, force: true });
  }
  function get(id: string) {
    const s = sources.get(id);
    if (!s || s.released)
      throw app.httpErrors.notFound('The engine no longer has this source open (FLUX may have restarted). Open it again.');
    s.touched = Date.now();
    return s;
  }
  async function register(path: string, name: string, work?: string) {
    const info = await probe(path, name);
    const s = { id: randomUUID(), path, info, work, uses: 0, released: false, touched: Date.now() };
    sources.set(s.id, s);
    return { id: s.id, ...info };
  }
  const sweep = setInterval(() => {
    for (const s of sources.values())
      if (Date.now() - s.touched > 24 * 3600_000 && !s.uses) {
        s.released = true;
        void clean(s).catch((err) => app.log.warn(err));
      }
  }, 3600_000).unref();
  app.addHook('onClose', async () => {
    clearInterval(sweep);
    decoding.abort();
    await stopExports();
    await Promise.all(
      [...sources.values()].map((s) => {
        s.released = true;
        return clean(s);
      }),
    );
  });
  app.addContentTypeParser('application/octet-stream', (_request, payload, done) => done(null, payload));
  app.get('/formats', async () => ({ formats: await availableFormats(), qualities }));
  app.post('/source', async (req, reply) => {
    if (req.headers['content-type']?.split(';')[0] !== 'application/octet-stream')
      throw app.httpErrors.unsupportedMediaType();
    const name = (req.query as { name?: string }).name;
    if (typeof name !== 'string' || !name.trim() || name.length > 512)
      throw app.httpErrors.badRequest('A filename is required.');
    const work = await mkdtemp(join(tmpdir(), 'flux-media-'));
    const path = join(work, 'input');
    try {
      await pipeline(req.body as Readable, createWriteStream(path, { flags: 'wx', mode: 0o600 }));
      return reply.code(201).send(await register(path, name, work));
    } catch (err) {
      await rm(work, { recursive: true, force: true });
      throw app.httpErrors.badRequest((err as Error).message);
    }
  });
  app.post('/source/download', async (req, reply) => {
    const id = (req.body as { id?: string } | null)?.id;
    const job = id && downloadManager.get(id);
    if (!job || job.status !== 'completed' || !job.outputPath)
      throw app.httpErrors.notFound('Choose a completed download.');
    try {
      return reply.code(201).send(await register(job.outputPath, job.filename));
    } catch (err) {
      throw app.httpErrors.badRequest((err as Error).message);
    }
  });
  app.get<{ Params: { id: string }; Querystring: { at?: string; width?: string } }>(
    '/source/:id/frame',
    async (req, reply) => {
      const s = get(req.params.id);
      const at = Number(req.query.at || 0);
      if (!Number.isFinite(at) || at < 0 || at >= s.info.duration)
        throw app.httpErrors.badRequest('Invalid frame position.');
      // Timeline thumbnails ask for a narrower frame; 960 px stays the default and the ceiling.
      const width = req.query.width === undefined ? 960 : Number(req.query.width);
      if (!Number.isInteger(width) || width < 64 || width > 960)
        throw app.httpErrors.badRequest('Frame width must be a whole number from 64 to 960.');
      s.uses++;
      try {
        return reply.type('image/jpeg').send(await frame(s.path, s.info, at, width));
      } catch (err) {
        throw app.httpErrors.badRequest((err as Error).message);
      } finally {
        s.uses--;
        await clean(s);
      }
    },
  );
  // The source's audio as peak and rms levels per bucket, decoded by FFmpeg from the file the
  // engine registered (never a path from the request). Decoded once per source, whatever the
  // number of points asked for, so repeated or varied requests start no further FFmpeg.
  app.get<{ Params: { id: string }; Querystring: { points?: string } }>(
    '/source/:id/waveform',
    async (req) => {
      const s = get(req.params.id);
      const points = req.query.points === undefined ? 1000 : Number(req.query.points);
      if (!Number.isInteger(points) || points < 16 || points > 4000)
        throw app.httpErrors.badRequest('Waveform points must be a whole number from 16 to 4000.');
      if (!s.info.audio) throw app.httpErrors.badRequest('This source has no audio track.');
      if (!s.waveform) {
        s.uses++;
        const decoded = waveform(s.path, s.info, decoding.signal).finally(() => {
          s.uses--;
          void clean(s).catch((err) => app.log.warn(err));
        });
        s.waveform = decoded;
        // A failed decode is not kept, so asking again tries again.
        decoded.catch(() => {
          if (s.waveform === decoded) s.waveform = undefined;
        });
      }
      try {
        const levels = await s.waveform;
        return { ...levels, points: Math.min(points, levels.points), ...foldLevels(levels, points) };
      } catch (err) {
        throw app.httpErrors.badRequest((err as Error).message);
      }
    },
  );
  // Whether the engine still has a source open, and what it is: the Studio asks after the engine
  // reconnects, and opens the source again if a restart forgot it.
  app.get<{ Params: { id: string } }>('/source/:id', async (req) => {
    const s = get(req.params.id);
    return { id: s.id, ...s.info };
  });
  app.delete<{ Params: { id: string } }>('/source/:id', async (req) => {
    const s = get(req.params.id);
    s.released = true;
    await clean(s);
    return { released: true };
  });
  app.post('/', async (req, reply) => {
    const parsed = exportSchema.safeParse(req.body);
    if (!parsed.success)
      throw app.httpErrors.badRequest(parsed.error.issues.map((i) => i.message).join('. '));
    const options = parsed.data;
    const s = options.sourceId ? get(options.sourceId) : undefined;
    if (!s) throw app.httpErrors.badRequest('Choose a source file.');
    if (s) s.uses++;
    const release = () => {
      if (s) {
        s.uses--;
        void clean(s).catch((err) => app.log.warn(err));
      }
    };
    try {
      const path = s.path;
      const info = s.info || (await probe(path, basename(path)));
      return reply.code(201).send(await startExport(path, info, options, release));
    } catch (err) {
      release();
      throw app.httpErrors.badRequest((err as Error).message);
    }
  });
}

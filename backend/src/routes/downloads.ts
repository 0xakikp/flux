import type { FastifyInstance } from 'fastify';
import { dirname } from 'node:path';
import { rm } from 'node:fs/promises';
import { fileInfo, sessionJar, videoInfo } from '../services/source-info.js';
import { inferType } from '../services/transfer.js';
import { z } from 'zod';
import { downloadManager, RouteRefusal, SettingError } from '../services/download-manager.js';
import { listed } from '../models/download.js';
import { env } from '../utils/brand.js';
import { redactText } from '../utils/redact.js';
import { convertMedia } from '../services/converter.js';

const createSchema = z.object({
  url: z.string(),
  expectMedia: z.boolean().optional(),
  userAgent: z.string().min(1).max(512).regex(/^[\x20-\x7e]+$/).optional(),
  filename: z.string().optional(),
  type: z.enum(['http', 'youtube', 'torrent', 'magnet', 'convert']).optional(),
  priority: z.enum(['highest', 'high', 'normal', 'low', 'lowest']).optional(),
  category: z.string().optional(),
  sourceFormat: z.string().regex(/^[-\w.]{1,100}(?:\+bestaudio)?$/).optional(),
  quality: z.string().optional(),
  format: z.string().optional(),
  cookiesFromBrowser: z.string().optional(),
  referer: z.string().url().regex(/^https?:\/\//i).max(4096).optional(),
  browserCookies: z.array(z.object({
    name: z.string().min(1).max(1024).regex(/^[^\s=;]+$/),
    value: z.string().max(8192).regex(/^[^\r\n\t]*$/),
    path: z.string().max(2048).regex(/^\/[^\r\n\t]*$/),
    secure: z.boolean(),
  })).max(200).optional(),
  proxy: z.string().max(2048).optional(),
  // The stored login of an existing job's proxy (Download again); FLUX itself only (full scope).
  proxyCredential: z.string().max(64).optional(),
  useTor: z.boolean().optional(),
  seedTime: z.number().optional(),
  force: z.boolean().optional(),
});

/**
 * A paired browser (capture scope) sends links; it cannot opt out of the Tor default. While Tor is
 * on for new downloads, a direct connection is chosen and confirmed in FLUX itself, per transfer.
 */
const directRefusal = (scope: string | undefined, useTor: boolean | undefined) =>
  useTor === false && scope !== 'full' && downloadManager.settings().torDefault
    ? 'Tor is on for new downloads. A direct connection for this download can be chosen only in FLUX itself.'
    : undefined;

/**
 * What a paired browser (capture scope) cannot choose: the route (a proxy), a browser's whole
 * cookie store, a conversion, a seeding time, a category or priority, or forcing a duplicate. The
 * extension sends none of these; they are chosen in FLUX itself. A site's own cookies come only
 * as browserCookies, after the user turns on "Share site session".
 */
const captureOnly = ['proxy', 'proxyCredential', 'cookiesFromBrowser', 'force', 'seedTime', 'category', 'priority'] as const;
const captureRefusal = (scope: string | undefined, body: Partial<Record<(typeof captureOnly)[number] | 'type', unknown>>) =>
  scope !== 'full' && (captureOnly.some((key) => body[key] !== undefined) || body.type === 'convert')
    ? 'This connection can send links to FLUX. Their route, cookie store and other options are chosen in FLUX itself.'
    : undefined;

const batchSchema = z.object({
  action: z.enum(['pause', 'resume', 'retry', 'remove']),
  ids: z.array(z.string().min(1).max(128)).min(1).max(250),
  deleteFileIds: z.array(z.string().min(1).max(128)).max(250).optional(),
}).strict();

const fileMode = (value?: string) =>
  value === undefined || value === 'keep' ? 'keep' : value === 'completed' || value === 'all' ? value : undefined;

export async function downloadRoutes(fastify: FastifyInstance) {
  // Lists leave out the speed history, which only the inspector draws: GET /:id and progress
  // messages carry it. At 10,000 records it was over half of the list's bytes.
  fastify.get('/', async () => {
    return { downloads: downloadManager.getAll().map(listed), stats: downloadManager.getStats() };
  });

  fastify.patch<{Params:{id:string}}>('/:id/limits',async (request,reply)=>{
    const cap=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable();
    const body=z.object({download:cap,upload:cap}).safeParse(request.body);
    if(!body.success) return reply.code(400).send({error:'Enter a valid upload and download limit.'});
    if(!downloadManager.setTorrentLimits(request.params.id,body.data.download,body.data.upload))
      return reply.code(404).send({error:'Torrent transfer not found.'});
    return {saved:true};
  });

  fastify.post('/inspect', async (request, reply) => {
    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success || !URL.canParse(parsed.data.url) || !/^https?:\/\//i.test(parsed.data.url))
      return reply.code(400).send({ error: 'Enter a single HTTP or HTTPS link.' });
    const refusedCapture = captureRefusal(request.fluxScope, parsed.data);
    if (refusedCapture) return reply.code(403).send({ error: refusedCapture });
    const { proxy, proxyCredential, ...input } = parsed.data;
    if (proxyCredential !== undefined) return reply.code(400).send({ error: 'Enter the proxy address with its login to look a source up through it.' });
    const refusedDirect = directRefusal(request.fluxScope, input.useTor);
    if (refusedDirect) return reply.code(403).send({ error: refusedDirect });
    const controller = new AbortController();
    reply.raw.once('close', () => {
      if (!reply.raw.writableEnded) controller.abort();
    });
    const context = { ...input, cookiesFromBrowser: input.cookiesFromBrowser || env('DEFAULT_BROWSER') };
    // The lookup takes the route the download would: its proxy, or Tor when chosen or by default.
    // It is refused, never sent directly, if that route cannot be kept.
    const route = { proxy, useTor: input.useTor };
    let extractor: Awaited<ReturnType<typeof downloadManager.lookupProxy>> | undefined;
    const jar = await sessionJar(input.url, input.browserCookies);
    try {
      if ((input.type || inferType(new URL(input.url))) !== 'youtube') {
        const file = await fileInfo(context, jar, controller.signal, (await downloadManager.lookupProxy(route)).proxy);
        if (input.type === 'http' || !/html|mpegurl|dash\+xml/i.test(file.contentType)) return file;
      }
      extractor = await downloadManager.lookupProxy({ ...route, extractor: true });
      return await videoInfo(context, jar, controller.signal, extractor.proxy);
    } catch (err) {
      if (err instanceof RouteRefusal) return reply.code(409).send({ error: err.message });
      return reply
        .code(422)
        .send({
          error:
            err instanceof Error && !err.message.startsWith('Command failed')
              ? redactText(err.message)
              : 'The source did not provide download information.',
        });
    } finally {
      extractor?.close();
      if (jar) await rm(dirname(jar), { recursive: true, force: true });
    }
  });

  fastify.get('/stats', async () => {
    return downloadManager.getStats();
  });

  fastify.get('/active', async () => {
    return { downloads: downloadManager.getActive() };
  });

  fastify.get('/:id', async (request) => {
    const { id } = request.params as { id: string };
    const download = downloadManager.get(id);
    if (!download) return fastify.httpErrors.notFound('Download not found');
    return download;
  });

  fastify.post('/', async (request, reply) => {
    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid download options.' });
    const body = parsed.data;
    // Reusing a stored proxy login is for FLUX itself, not for a paired extension.
    if (body.proxyCredential !== undefined && request.fluxScope !== 'full')
      return reply.code(403).send({ error: 'Only FLUX itself can reuse a stored proxy login.' });
    const refusedCapture = captureRefusal(request.fluxScope, body);
    if (refusedCapture) return reply.code(403).send({ error: refusedCapture });
    const refusedDirect = directRefusal(request.fluxScope, body.useTor);
    if (refusedDirect) return reply.code(403).send({ error: refusedDirect });
    
    // Split input URL string by newlines or spaces to support batch downloads
    const urls = body.url.split(/[\r\n\s]+/).map(u => u.trim()).filter(u => {
      if (u.startsWith('magnet:')) return true;
      try {
        return ['http:', 'https:'].includes(new URL(u).protocol);
      } catch {
        return false;
      }
    });

    if (urls.length === 0) {
      return reply.status(400).send({ error: 'No valid URLs provided' });
    }

    if (urls.length > 1 && (body.browserCookies?.length || body.cookiesFromBrowser?.includes('='))) {
      return reply.code(400).send({ error: 'Browser sessions can only accompany a single link.' });
    }
    if (urls.length === 1) {
      // Duplicate detection: same URL or same magnet infohash already queued/running
      if (!body.force) {
        const dup = downloadManager.findDuplicate(urls[0],body);
        if (dup) {
          downloadManager.refreshBrowserContext(dup, body);
          return reply.status(200).send({ duplicate: true, download: dup });
        }
      }
      try {
        const download = downloadManager.create({ ...body, url: urls[0] });
        return reply.status(201).send(download);
      } catch (err) {
        return reply.code(400).send({ error: err instanceof Error ? redactText(err.message) : 'Could not add the link.' });
      }
    }

    // Batch creation (duplicates skipped unless force=true)
    const created: ReturnType<typeof downloadManager.create>[] = [];
    const duplicates: string[] = [];
    const failed: { url: string; error: string }[] = [];
    for (const url of urls) {
      const dup = body.force ? undefined : downloadManager.findDuplicate(url,body);
      if (dup) {
        duplicates.push(url);
        continue;
      }
      try {
        created.push(downloadManager.create({ ...body, url }));
      } catch (err) {
        failed.push({ url, error: err instanceof Error ? redactText(err.message) : 'Could not add the link.' });
      }
    }
    if (!created.length && failed.length) return reply.code(400).send({ error: failed[0].error, failed });
    return reply.status(201).send({ success: true, count: created.length, skippedDuplicates: duplicates.length, downloads: created, failed });
  });

  fastify.post('/:id/prioritize', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!downloadManager.prioritize(id))
      return reply.code(409).send({ error: 'Only a waiting transfer can move to the front.' });
    return { success: true };
  });

  fastify.post('/pause-all', async () => {
    downloadManager.pauseAll();
    return { success: true };
  });

  fastify.post('/batch', async (request, reply) => {
    const input = batchSchema.safeParse(request.body);
    if (!input.success) return reply.code(400).send({ error: 'Choose an action and at least one transfer.' });
    const { action, ids } = input.data;
    const deleteFiles = new Set(input.data.deleteFileIds);
    if (deleteFiles.size && (action !== 'remove' || [...deleteFiles].some(id => !ids.includes(id))))
      return reply.code(400).send({ error: 'Files must belong to the selected transfers.' });
    const updated: string[] = [];
    const skipped: { id: string; reason: string }[] = [];
    for (const id of new Set(ids)) {
      const job = downloadManager.get(id);
      if (!job) {
        skipped.push({ id, reason: 'Already removed.' });
        continue;
      }
      try {
        if (deleteFiles.has(id) && job.status !== 'completed') {
          skipped.push({ id, reason: 'The transfer is no longer completed.' });
          continue;
        }
        let changed: boolean;
        switch (action) {
          case 'pause':
            changed = downloadManager.pause(id);
            break;
          case 'resume':
            changed = downloadManager.resume(id);
            break;
          case 'retry':
            changed = job.status === 'error' && downloadManager.retry(id);
            break;
          case 'remove':
            changed = await downloadManager.remove(id, deleteFiles.has(id) ? 'completed' : 'keep');
            break;
        }
        if (changed) updated.push(id);
        else skipped.push({ id, reason: 'The transfer’s current status does not allow this action.' });
      } catch (err) {
        skipped.push({ id, reason: err instanceof Error ? err.message : 'The file could not be removed.' });
      }
    }
    return { updated, skipped };
  });

  // Bulk-remove all downloads with a given status (e.g. clear completed/failed)
  fastify.post('/clear', async (request) => {
    const { status, files: requested } = (request.body || {}) as { status?: string; files?: string };
    const valid = ['queued', 'downloading', 'paused', 'completed', 'error', 'converting', 'seeding'];
    if (!status || !valid.includes(status)) {
      return fastify.httpErrors.badRequest(`status required, one of: ${valid.join(', ')}`);
    }
    const files = fileMode(requested);
    if (!files) return fastify.httpErrors.badRequest('files must be keep, completed or all');
    const cleared = await downloadManager.clearByStatus(status as any, files);
    return { success: true, cleared };
  });

  // Rolling per-download log buffer (last 200 lines of backend output)
  fastify.get('/:id/logs', async (request) => {
    const { id } = request.params as { id: string };
    if (!downloadManager.get(id)) return fastify.httpErrors.notFound('Download not found');
    return { id, logs: downloadManager.getLogs(id) };
  });

  fastify.post('/resume-all', async () => {
    downloadManager.resumeAll();
    return { success: true };
  });

  fastify.post('/:id/pause', async (request) => {
    const { id } = request.params as { id: string };
    const ok = downloadManager.pause(id);
    if (!ok) return fastify.httpErrors.badRequest('Cannot pause download');
    return { success: true };
  });

  fastify.post('/:id/resume', async (request) => {
    const { id } = request.params as { id: string };
    const ok = downloadManager.resume(id);
    if (!ok) return fastify.httpErrors.badRequest('Cannot resume download');
    return { success: true };
  });

  fastify.post('/:id/cancel', async (request) => {
    const { id } = request.params as { id: string };
    let ok: boolean;
    try {
      ok = downloadManager.cancel(id);
    } catch (err) {
      if (err instanceof SettingError) return fastify.httpErrors.conflict(err.message);
      throw err;
    }
    if (!ok) return fastify.httpErrors.notFound('Download not found');
    return { success: true };
  });

  // Removing a transfer keeps its files unless the caller asks otherwise (?files=completed|all),
  // matching the desktop app. Before 3.0 this deleted files by default.
  fastify.delete('/:id', async (request) => {
    const { id } = request.params as { id: string };
    const files = fileMode((request.query as { files?: string }).files);
    if (!files) return fastify.httpErrors.badRequest('files must be keep, completed or all');
    const ok = await downloadManager.remove(id, files);
    if (!ok) return fastify.httpErrors.notFound('Download not found');
    return { success: true };
  });

  fastify.post('/:id/retry', async (request) => {
    const { id } = request.params as { id: string };
    const ok = downloadManager.retry(id);
    if (!ok) return fastify.httpErrors.badRequest('Cannot retry download');
    return { success: true };
  });

  fastify.post('/:id/convert', async (request) => {
    const { id } = request.params as { id: string };
    const { format = 'mp3' } = (request.body || {}) as { format?: string };
    const download = downloadManager.get(id);
    if (!download || download.status !== 'completed' || !download.outputPath) {
      return fastify.httpErrors.notFound('Completed download file not found');
    }
    const result = await convertMedia(download.outputPath, format);
    return result;
  });
}

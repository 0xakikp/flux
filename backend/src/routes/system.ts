import type { FastifyInstance } from 'fastify';
import { readdir, stat, statfs } from 'fs/promises';
import os from 'os';
import { basename, join, extname } from 'path';
import { unreadableFiles } from '../utils/durable.js';
import { downloadManager, SettingError } from '../services/download-manager.js';
import { settingRanges } from '../utils/settings.js';

import { checkExtractorUpdate, findSystemBinary, toolVersions } from '../utils/dependencies.js';
import { FetchError, RouteError } from '../services/routed-fetch.js';
import { engineVersion } from '../version.js';
import { downloadRoot, env, stateDirNames } from '../utils/brand.js';
import { aria2Rate, parseRate } from '../utils/rate.js';

const DOWNLOAD_DIR = downloadRoot();

const breakdownBuckets: Record<string, string[]> = {
  video: ['.mp4', '.mkv', '.webm', '.avi', '.mov', '.m4v', '.flv'],
  audio: ['.mp3', '.flac', '.wav', '.aac', '.m4a', '.ogg', '.opus'],
  image: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg'],
};

async function walkSizes(dir: string, acc: Record<string, { bytes: number; count: number }>) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if ((stateDirNames as readonly string[]).includes(entry.name)) continue; // internal state/thumbnails
      await walkSizes(path, acc);
    } else if (entry.isFile()) {
      const ext = extname(entry.name).toLowerCase();
      const bucket = Object.keys(breakdownBuckets).find(k => breakdownBuckets[k].includes(ext)) || 'other';
      try {
        const s = await stat(path);
        acc[bucket].bytes += s.size;
        acc[bucket].count += 1;
      } catch { /* skip unreadable */ }
    }
  }
}

export async function systemRoutes(fastify: FastifyInstance) {
  // Through Tor when it is the default for new downloads; refused, not sent directly, if Tor
  // cannot be used.
  fastify.post('/system/extractor/update', async (_request, reply) => {
    try {
      return await checkExtractorUpdate(downloadManager.lookupRoute());
    } catch (err) {
      if (err instanceof RouteError) return reply.code(409).send({ error: err.message });
      if (err instanceof FetchError) return reply.code(502).send({ error: err.message });
      throw err;
    }
  });

  fastify.get('/system/about', async () => ({
    product: 'FLUX',
    engine: engineVersion,
    node: process.version.replace(/^v/, ''),
    platform: process.platform + ' ' + process.arch,
    tools: await toolVersions(),
  }));

  fastify.get('/system/info', async () => {
    const totalMem = os.totalmem() / (1024 * 1024);
    const freeMem = os.freemem() / (1024 * 1024);
    const disk = await statfs(DOWNLOAD_DIR).catch(() => null);

    return {
      platform: process.platform,
      nodeVersion: process.version,
      uptime: Math.floor(os.uptime()),
      memory: {
        total: Math.round(totalMem),
        used: Math.round(totalMem - freeMem),
        free: Math.round(freeMem),
      },
      cpu: {
        loadAverage: os.loadavg()[0],
        count: os.cpus().length,
      },
      disk: disk ? {
        total: disk.bsize * disk.blocks,
        free: disk.bsize * disk.bfree,
        used: disk.bsize * (disk.blocks - disk.bfree),
      } : null,
    };
  });

  // Storage usage of the download directory, bucketed by media type
  fastify.get('/system/storage/breakdown', async () => {
    const acc: Record<string, { bytes: number; count: number }> = {
      video: { bytes: 0, count: 0 },
      audio: { bytes: 0, count: 0 },
      image: { bytes: 0, count: 0 },
      other: { bytes: 0, count: 0 },
    };
    await walkSizes(DOWNLOAD_DIR, acc);
    const totalBytes = Object.values(acc).reduce((s, b) => s + b.bytes, 0);
    return { dir: DOWNLOAD_DIR, totalBytes, breakdown: acc };
  });

  // Tor availability: TCP-connect probe of the configured SOCKS5 port
  fastify.get('/system/tor/status', async () => {
    const running = await downloadManager.checkTor();
    return { running, proxy: downloadManager.getTorProxy() };
  });

  function config() {
    const fixed = Object.fromEntries(
      Object.entries(downloadManager.fixedSettings()).map(([name, { variable }]) => [name, variable]),
    );
    return {
      downloadDir: DOWNLOAD_DIR,
      uploadLimit: downloadManager.getUploadLimit(),
      limitBps: downloadManager.getSpeedLimitBps(),
      highThroughput: downloadManager.getHighThroughput(),
      ...downloadManager.settings(),
      torProxy: downloadManager.getTorProxy(),
      torProxyRequiresAuth: downloadManager.torProxyRequiresAuth(),
      // Settings an environment variable sets, by name: the app shows them as fixed.
      fixed,
      ranges: settingRanges,
      port: process.env.PORT || '3001',
      host: process.env.HOST || '127.0.0.1',
      nodeEnv: process.env.NODE_ENV || 'development',
      defaultBrowser: env('DEFAULT_BROWSER') || null,
    };
  }

  fastify.get('/system/config', async () => config());

  // Changes any of the settings at once. Everything is checked before anything changes.
  fastify.post('/system/settings', async (request, reply) => {
    const body = (request.body || {}) as Record<string, unknown>;
    const known = [
      'limit',
      'uploadLimit',
      'highThroughput',
      'maxConcurrent',
      'maxRetries',
      'torDefault',
      'totalLimit',
      'networkWait',
      'resumeOnLaunch',
    ];
    const unknown = Object.keys(body).find((key) => !known.includes(key));
    if (unknown) return reply.code(400).send({ error: 'Unknown setting: ' + unknown + '.' });
    const { limit, uploadLimit, highThroughput, maxConcurrent, maxRetries, torDefault, totalLimit, networkWait, resumeOnLaunch } = body;
    const limitBps = limit === undefined ? undefined : typeof limit === 'string' ? parseRate(limit || 'off', 'M') : null;
    if (limitBps === null) return reply.code(400).send({ error: 'Use a speed limit such as 500K, 1.5M or off.' });
    const uploadBps = uploadLimit === undefined ? undefined : typeof uploadLimit === 'string' ? parseRate(uploadLimit || 'off', '') : null;
    if (uploadBps === null) return reply.code(400).send({ error: 'Use a torrent upload limit such as 500K, 1.5M or off.' });
    if (highThroughput !== undefined && typeof highThroughput !== 'boolean')
      return reply.code(400).send({ error: 'Invalid bandwidth mode.' });
    try {
      // Throws before changing anything if a value is invalid or fixed by a variable.
      downloadManager.updateSettings({
        maxConcurrent: maxConcurrent as number | undefined,
        maxRetries: maxRetries as number | undefined,
        torDefault: torDefault as boolean | undefined,
        totalLimit: totalLimit as boolean | undefined,
        networkWait: networkWait as number | undefined,
        resumeOnLaunch: resumeOnLaunch as boolean | undefined,
      });
    } catch (err) {
      if (err instanceof SettingError) return reply.code(err.status).send({ error: err.message });
      throw err;
    }
    if (limit !== undefined) downloadManager.setSpeedLimit(limit as string);
    if (uploadBps !== undefined) downloadManager.setUploadLimit(aria2Rate(uploadBps));
    if (highThroughput !== undefined) downloadManager.setHighThroughput(highThroughput as boolean);
    return config();
  });

  fastify.get('/system/health', async () => {
    const checks = {
      aria2c: !!findSystemBinary('aria2c'),
      ytDlp: !!findSystemBinary('yt-dlp'),
      ffmpeg: !!findSystemBinary('ffmpeg'),
    };

    // State files FLUX could not read and keeps as they are, without saving changes over them.
    const unreadable = unreadableFiles().map(({ file, reason }) => ({ file: basename(file), reason }));
    return { status: unreadable.length ? 'degraded' : 'ok', tools: checks, ...(unreadable.length ? { unreadable } : {}) };
  });

  fastify.post('/system/speed-limit', async (request) => {
    const { limit, uploadLimit, highThroughput } = (request.body || {}) as { limit?: string; uploadLimit?: string; highThroughput?: boolean };
    if (highThroughput !== undefined && typeof highThroughput !== 'boolean') return fastify.httpErrors.badRequest('Invalid bandwidth mode.');
    // A bare number stays bytes per second, as before; aria2 takes the byte count as is.
    const uploadBps = uploadLimit === undefined ? undefined : typeof uploadLimit === 'string' ? parseRate(uploadLimit, '') : null;
    if (uploadBps === null) throw fastify.httpErrors.badRequest('Use a torrent upload limit such as 500K, 1.5M or off.');
    if (typeof limit !== 'string' || !limit) return fastify.httpErrors.badRequest('Speed limit parameter required (e.g. 5M, 500K, or off)');
    try {
      const result = downloadManager.setSpeedLimit(limit);
      if (highThroughput !== undefined) downloadManager.setHighThroughput(highThroughput);
      if (uploadBps !== undefined) downloadManager.setUploadLimit(aria2Rate(uploadBps));
      return {...result, uploadLimit: downloadManager.getUploadLimit(), highThroughput:downloadManager.getHighThroughput()};
    } catch (err: any) {
      return fastify.httpErrors.badRequest(err.message);
    }
  });
}

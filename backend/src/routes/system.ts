import type { FastifyInstance } from 'fastify';
import { execSync } from 'child_process';
import { readdir, stat, statfs } from 'fs/promises';
import os from 'os';
import { join, extname } from 'path';
import { downloadManager } from '../services/download-manager.js';

import { checkExtractorUpdate, toolVersions } from '../utils/dependencies.js';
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
  fastify.post('/system/extractor/update', async () => checkExtractorUpdate());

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

  fastify.get('/system/config', async () => {
    return {
      downloadDir: DOWNLOAD_DIR,
      uploadLimit: downloadManager.getUploadLimit(),
      limitBps: downloadManager.getSpeedLimitBps(),
      highThroughput: downloadManager.getHighThroughput(),
      port: process.env.PORT || '3001',
      host: process.env.HOST || '127.0.0.1',
      nodeEnv: process.env.NODE_ENV || 'development',
      defaultBrowser: env('DEFAULT_BROWSER') || null,
    };
  });

  fastify.get('/system/health', async () => {
    const checks = {
      aria2c: false,
      ytDlp: false,
      ffmpeg: false,
    };

    try {
      execSync('which aria2c');
      checks.aria2c = true;
    } catch { /* no-op */ }

    try {
      execSync('which yt-dlp');
      checks.ytDlp = true;
    } catch { /* no-op */ }

    try {
      execSync('which ffmpeg');
      checks.ffmpeg = true;
    } catch { /* no-op */ }

    return { status: 'ok', tools: checks };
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

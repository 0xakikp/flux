import type { FastifyInstance } from 'fastify';
import { downloadManager } from '../services/download-manager.js';
import { downloadRoot, stateDirNames } from '../utils/brand.js';
import { readdir, lstat, stat, unlink, realpath } from 'fs/promises';
import { createReadStream } from 'fs';
import { basename, dirname, join, extname, resolve, sep } from 'path';

const DOWNLOAD_DIR = downloadRoot();

const mimeByExt: Record<string, string> = {
  '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.avi': 'video/x-msvideo', '.mov': 'video/quicktime', '.m4v': 'video/mp4',
  '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.aac': 'audio/aac', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp',
  '.pdf': 'application/pdf',
};

// Resolves a user-supplied name inside DOWNLOAD_DIR, guarding against path traversal and hidden
// entries (engine state lives in a dot folder).
function lexicalPath(name: string): string | null {
  const root = resolve(DOWNLOAD_DIR);
  const target = resolve(root, name);
  return target.startsWith(root + sep) && !target.slice(root.length + 1).split(sep).some(part => part.startsWith('.')) ? target : null;
}
// Also follows symbolic links: a link inside the download folder that points elsewhere (for
// example one unpacked from an archive) must not expose the file it points to.
async function safePath(name: string): Promise<string | null> {
  const target = lexicalPath(name);
  if (!target) return null;
  try {
    const [root, real] = await Promise.all([realpath(DOWNLOAD_DIR), realpath(target)]);
    return real.startsWith(root + sep) ? real : null;
  } catch {
    return target; // does not exist (yet): callers answer 404
  }
}

const fileTypeMap: Record<string, string> = {
  '.mp4': 'video', '.mkv': 'video', '.avi': 'video', '.webm': 'video', '.mov': 'video',
  '.mp3': 'audio', '.flac': 'audio', '.aac': 'audio', '.wav': 'audio', '.m4a': 'audio', '.ogg': 'audio',
  '.pdf': 'document', '.doc': 'document', '.docx': 'document', '.txt': 'document', '.epub': 'document',
  '.zip': 'archive', '.rar': 'archive', '.7z': 'archive', '.tar': 'archive', '.gz': 'archive',
  '.jpg': 'image', '.jpeg': 'image', '.png': 'image', '.gif': 'image', '.webp': 'image',
  '.exe': 'program', '.dmg': 'program', '.deb': 'program', '.rpm': 'program',
  '.iso': 'disk', '.torrent': 'torrent',
};

export async function fileRoutes(fastify: FastifyInstance) {
  fastify.get('/', async () => {
    const files: any[] = [];

    const torrentCategories = new Set(['Torrents', ...downloadManager.getAll()
      .filter(job => job.type === 'torrent' || job.type === 'magnet').map(job => job.category)]);
    // Torrents can contain a tree of files below their category.
    async function collect(dir: string, prefix: string) {
      let entries: string[];
      try {
        entries = await readdir(dir);
      } catch {
        return;
      }
      for (const entry of entries) {
        if (!prefix && (stateDirNames as readonly string[]).includes(entry)) continue; // internal state dir
        const path = join(dir, entry);
        try {
          const s = await lstat(path);
          if (s.isDirectory()) {
            if (!prefix || torrentCategories.has(prefix.split('/')[0]))
              await collect(path, prefix ? prefix + '/' + entry : entry);
          } else if (s.isFile()) {
            const ext = extname(entry).toLowerCase();
            files.push({
              name: prefix ? `${prefix}/${entry}` : entry,
              size: s.size,
              type: fileTypeMap[ext] || 'unknown',
              modified: s.mtime.toISOString(),
              path,
            });
          }
        } catch { /* skip unreadable */ }
      }
    }

    await collect(DOWNLOAD_DIR, '');

    return { total: files.length, files: files.sort((a, b) => new Date(b.modified).getTime() - new Date(a.modified).getTime()) };
  });

  // Inline streaming with HTTP Range support (for in-browser playback). Supports
  // nested paths like "Videos/movie.mp4" since downloads land in category folders.
  fastify.get('/stream/*', async (request, reply) => {
    const name = (request.params as { '*': string })['*'];
    const path = await safePath(name);
    if (!path) return reply.status(403).send({ error: 'Invalid path' });

    const s = await stat(path).catch(() => null);
    if (!s || !s.isFile()) return reply.status(404).send({ error: 'File not found' });

    const contentType = mimeByExt[extname(path).toLowerCase()] || 'application/octet-stream';
    const range = request.headers.range;

    if (range) {
      const match = range.match(/bytes=(\d*)-(\d*)/);
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(parseInt(match[2], 10), s.size - 1) : s.size - 1;
        if (start >= s.size || start > end) {
          return reply.status(416).header('Content-Range', `bytes */${s.size}`).send();
        }
        reply.status(206).headers({
          'Content-Range': `bytes ${start}-${end}/${s.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'Content-Type': contentType,
        });
        return reply.send(createReadStream(path, { start, end }));
      }
    }

    reply.headers({
      'Content-Length': s.size,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
    });
    return reply.send(createReadStream(path));
  });

  fastify.get('/thumbnail/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!/^[a-zA-Z0-9-]+$/.test(id)) return reply.status(400).send({ error: 'Invalid id' });
    const path = await downloadManager.getThumbnail(id);
    if (!path) return reply.header('Cache-Control', 'no-store').status(404).send({ error: 'Thumbnail unavailable' });
    return reply.type('image/jpeg').send(createReadStream(path));
  });

  fastify.delete('/*', async (request, reply) => {
    const name = (request.params as { '*': string })['*'];
    const path = lexicalPath(name);
    if (!path) return reply.status(403).send({ error: 'Invalid path' });
    // The folder holding the entry must really be inside the download folder. The entry itself may
    // be a link: unlink removes the link and never the file it points to.
    const [root, parent] = await Promise.all([realpath(DOWNLOAD_DIR), realpath(dirname(path)).catch(() => null)]);
    if (!parent || (parent !== root && !parent.startsWith(root + sep)))
      return reply.status(403).send({ error: 'Invalid path' });
    try {
      await unlink(join(parent, basename(path)));
      return { success: true };
    } catch (err: any) {
      return reply.status(400).send({ error: err.message });
    }
  });
}

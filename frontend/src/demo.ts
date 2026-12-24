// Demo mode: a synthetic, in-memory queue for interface work, screenshots and
// performance tests. Enabled only in development builds (or when built with
// VITE_FLUX_DEMO=1, or the older VITE_KELEX_DEMO=1) by opening the app with ?demo,
// ?demo=1000, ?demo=empty or ?demo=offline. Add &live=0 to freeze progress.
// Nothing here talks to an engine.
import type { Config, Job, SystemInfo } from './downloads';
import { formatRate, parseRate } from './rate';

const params = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);
export const demo: string | null =
  import.meta.env.DEV || import.meta.env.VITE_FLUX_DEMO || import.meta.env.VITE_KELEX_DEMO
    ? params.get('demo')
    : null;
const live = params.get('live') !== '0';
const MB = 1048576;
const minute = 60000;
const NOW = Date.parse('2026-12-24T09:30:00Z');

function iso(offset: number) {
  return new Date(NOW - offset).toISOString();
}
function eta(job: Job) {
  if (job.status !== 'downloading' || !job.speed || !job.size) return job.status === 'completed' ? 'Done' : '—';
  const left = Math.max(0, Math.round((job.size - job.downloaded) / (job.speed * MB)));
  const m = Math.floor(left / 60);
  return (m ? m + 'm' : '') + (left % 60) + 's';
}
function history(base: number, n = 60) {
  return Array.from({ length: n }, (_, i) => +(base * (0.82 + 0.18 * Math.sin(i / 4) + 0.06 * Math.cos(i * 1.7))).toFixed(3));
}

type Seed = Partial<Job> & Pick<Job, 'filename' | 'url' | 'type' | 'status'>;
function job(id: number, seed: Seed): Job {
  const size = seed.size ?? 0;
  const progress = seed.progress ?? (seed.status === 'completed' ? 100 : 0);
  const base: Job = {
    id: 'demo-' + String(id).padStart(5, '0'),
    progress,
    size,
    downloaded: Math.round((size * progress) / 100),
    speed: 0,
    connections: 0,
    eta: '—',
    createdAt: iso(id * 7 * minute),
    category: 'General',
    outputPath: '/Users/demo/Downloads/FLUX/' + seed.filename,
    ...seed,
  };
  if (base.status === 'completed') {
    base.completedAt = seed.completedAt ?? iso(id * 5 * minute);
    base.downloaded = size;
  }
  base.eta = seed.eta ?? eta(base);
  return base;
}

const torrentHistory = history(4.2);
function baseQueue(): Job[] {
  return [
    job(1, {
      filename: 'Fedora-Workstation-Live-x86_64-41.iso',
      url: 'magnet:?xt=urn:btih:demo-fedora-41&dn=Fedora-Workstation-Live-x86_64-41.iso',
      type: 'magnet',
      status: 'downloading',
      size: 2.2e9,
      progress: 38.4,
      speed: 4.21,
      uploadSpeed: 0.31,
      connections: 57,
      seeds: 42,
      peers: 57,
      leechers: 118,
      speedHistory: torrentHistory,
      uploadHistory: history(0.3),
      torrentDownloadLimit: 0,
    }),
    job(2, {
      filename: 'Blender-4.3.2-macos-arm64.dmg',
      url: 'https://download.blender.org/release/Blender4.3/blender-4.3.2-macos-arm64.dmg',
      type: 'http',
      status: 'downloading',
      size: 412e6,
      progress: 61.2,
      speed: 11.4,
      connections: 16,
      speedHistory: history(11.4),
    }),
    job(3, {
      filename: 'The Art of Code — Conference Keynote.mp4',
      url: 'https://www.youtube.com/watch?v=demo0000001',
      type: 'youtube',
      status: 'downloading',
      size: 486e6,
      progress: 12.6,
      speed: 2.3,
      connections: 1,
      sourceFormat: '1080p · H.264 · 30 fps',
      speedHistory: history(2.3),
    }),
    job(4, {
      filename: 'Keynote clip (vertical).mp4',
      url: 'local://Keynote clip.mp4',
      type: 'convert',
      status: 'converting',
      size: 64e6,
      progress: 54,
      speed: 3.1,
      format: 'mp4',
      eta: 'Encoding',
    }),
    job(5, {
      filename: 'postgresql-17.2.tar.bz2',
      url: 'https://ftp.postgresql.org/pub/source/v17.2/postgresql-17.2.tar.bz2',
      type: 'http',
      status: 'queued',
      size: 27.8e6,
      eta: 'Queued',
    }),
    job(6, {
      filename: 'Design-Assets-2026.zip',
      url: 'https://files.studio.example/share/design-assets-2026.zip',
      type: 'http',
      status: 'paused',
      size: 1.36e9,
      progress: 44.1,
      eta: 'Paused',
    }),
    job(7, {
      filename: 'dataset-train-split.parquet',
      url: 'https://data.example.org/datasets/v3/train-split.parquet',
      type: 'http',
      status: 'error',
      size: 0,
      error: 'aria2c: 404 Not Found',
    }),
    job(8, {
      filename: 'node-v22.12.0-darwin-arm64.pkg',
      url: 'https://nodejs.org/dist/v22.12.0/node-v22.12.0.pkg',
      type: 'http',
      status: 'error',
      size: 81e6,
      progress: 7,
      error: 'curl: (28) Operation timed out after 30001 milliseconds',
    }),
    // Waiting for its network after its retries (docs/design/NETWORK_RECOVERY.md).
    job(16, {
      filename: 'blender-4.3-splash-assets.zip',
      url: 'https://download.blender.org/demo/splash-assets.zip',
      type: 'http',
      status: 'queued',
      size: 214e6,
      progress: 31,
      eta: 'Retrying',
      waiting: 'network',
      waitingSince: new Date(Date.now() - 4 * 60_000).toISOString(),
      waitingUntil: new Date(Date.now() + 26 * 60_000).toISOString(),
      nextAttemptAt: new Date(Date.now() + 40_000).toISOString(),
      error: 'curl: (7) Failed to connect to download.blender.org port 443: Network is unreachable',
    }),
    job(9, {
      filename: 'debian-12.8.0-arm64-netinst.iso',
      url: 'magnet:?xt=urn:btih:demo-debian-12&dn=debian-12.8.0-arm64-netinst.iso',
      type: 'magnet',
      status: 'seeding',
      size: 662e6,
      progress: 100,
      uploadSpeed: 0.12,
      seeds: 3,
      peers: 9,
      leechers: 14,
      connections: 9,
      uploadHistory: history(0.12),
    }),
    job(10, {
      filename: 'Annual-Report-2026.pdf',
      url: 'https://investors.example.com/reports/annual-report-2026.pdf',
      type: 'http',
      status: 'completed',
      size: 8.4e6,
      category: 'Documents',
    }),
    job(11, {
      filename: 'podcast-episode-142.mp3',
      url: 'https://cdn.podcast.example/episodes/142.mp3',
      type: 'http',
      status: 'completed',
      size: 31e6,
      category: 'Audio',
    }),
    job(12, {
      filename: 'Sunset Timelapse 4K.mov',
      url: 'https://media.example.net/clips/sunset-4k.mov',
      type: 'http',
      status: 'completed',
      size: 1.9e9,
    }),
    job(13, {
      filename: 'A very long file name that keeps going to test truncation in narrow windows — final cut (2026 remaster, director’s edition).mkv',
      url: 'https://media.example.net/library/long-name.mkv',
      type: 'http',
      status: 'completed',
      size: 3.4e9,
    }),
    job(14, {
      filename: 'Quarterly-Report-Q3.xlsx',
      url: 'https://intranet.example.com/finance/q3.xlsx',
      type: 'http',
      status: 'completed',
      size: 640e3,
      category: 'Documents',
    }),
    job(15, {
      filename: 'product-photos-raw.zip',
      url: 'https://files.studio.example/share/product-photos-raw.zip',
      type: 'http',
      status: 'completed',
      size: 2.7e9,
      completedAt: iso(3 * 24 * 60 * minute),
    }),
  ];
}

const stems = ['report', 'archive', 'footage', 'installer', 'dataset', 'photos', 'track', 'backup', 'notes', 'build'];
const exts = ['zip', 'mp4', 'pdf', 'dmg', 'mp3', 'iso', 'tar.gz', 'mkv', 'png', 'csv'];
const states: Job['status'][] = ['completed', 'completed', 'completed', 'completed', 'queued', 'paused', 'error', 'downloading'];
function generated(count: number): Job[] {
  return Array.from({ length: count }, (_, i) => {
    const status = states[i % states.length];
    const ext = exts[i % exts.length];
    return job(100 + i, {
      filename: stems[i % stems.length] + '-' + String(i + 1).padStart(5, '0') + '.' + ext,
      url: 'https://mirror' + (i % 7) + '.example.org/files/' + i + '.' + ext,
      type: 'http',
      status,
      size: ((i * 7919) % 5000) * 1e6 + 1e6,
      progress: status === 'completed' ? 100 : (i * 37) % 97,
      speed: status === 'downloading' ? 0.5 + ((i * 13) % 90) / 10 : 0,
      error: status === 'error' ? '404 Not Found' : undefined,
    });
  });
}

let jobs: Job[] =
  demo === null || demo === 'empty'
    ? []
    : Number(demo) > 0
      ? [...baseQueue(), ...generated(Number(demo))]
      : baseQueue();
const listeners = new Set<(list: Job[]) => void>();
function emit() {
  jobs = [...jobs];
  for (const fn of listeners) fn(jobs);
}
export function subscribeDemo(fn: (list: Job[]) => void) {
  listeners.add(fn);
  fn(jobs);
  let timer: ReturnType<typeof setInterval> | undefined;
  if (live && listeners.size === 1)
    timer = setInterval(() => {
      let changed = false;
      jobs = jobs.map((j) => {
        if (j.status !== 'downloading' && j.status !== 'converting') return j;
        changed = true;
        const rate = Math.max(0.05, j.speed * (0.94 + Math.random() * 0.12));
        const downloaded = Math.min(j.size, j.downloaded + rate * MB);
        const next: Job = {
          ...j,
          speed: +rate.toFixed(2),
          downloaded,
          progress: j.size ? (downloaded / j.size) * 100 : j.progress,
          speedHistory: j.speedHistory ? [...j.speedHistory.slice(-59), +rate.toFixed(3)] : undefined,
        };
        if (downloaded >= j.size) {
          next.status = 'completed';
          next.speed = 0;
          next.completedAt = new Date().toISOString();
        }
        next.eta = j.status === 'converting' ? 'Encoding' : eta(next);
        return next;
      });
      if (changed) emit();
    }, 1000);
  return () => {
    listeners.delete(fn);
    clearInterval(timer);
  };
}

export const demoSystem: SystemInfo = { disk: { total: 994.7e9, free: 312.4e9 } };
export const demoConfig: Config = {
  downloadDir: '/Users/demo/Downloads/FLUX',
  limitBps: 0,
  uploadLimit: '1K',
  highThroughput: true,
  maxConcurrent: 5,
  maxRetries: 3,
  torDefault: false,
  totalLimit: false,
  torProxy: 'socks5h://127.0.0.1:9050',
  fixed: {},
  ranges: { maxConcurrent: [1, 20], maxRetries: [0, 10] },
};
export const demoOnline = demo !== 'offline';

function update(ids: string[], patch: (j: Job) => Partial<Job> | null) {
  const set = new Set(ids);
  const updated: string[] = [];
  jobs = jobs.flatMap((j) => {
    if (!set.has(j.id)) return [j];
    const next = patch(j);
    updated.push(j.id);
    return next === null ? [] : [{ ...j, ...next }];
  });
  emit();
  return updated;
}
const verbs = {
  pause: () => ({ status: 'paused' as const, speed: 0, eta: 'Paused' }),
  resume: (j: Job) => ({ status: 'downloading' as const, speed: j.speedHistory?.at(-1) || 1.2 }),
  retry: () => ({ status: 'queued' as const, error: undefined, eta: 'Queued' }),
  remove: () => null,
};

// Mirrors the engine's REST routes closely enough for the UI's own actions.
export async function demoRequest<T>(path: string, method: string, body?: unknown): Promise<T> {
  await new Promise((r) => setTimeout(r, 60));
  const route = path.replace(/^\/downloads\/?/, '');
  if (path === '/downloads' && method === 'GET') return { downloads: jobs } as T;
  if (path === '/system/settings' && method === 'POST') {
    const { limit, uploadLimit, ...rest } = body as Record<string, unknown>;
    for (const [key, text] of [['limitBps', limit], ['uploadLimit', uploadLimit]] as const) {
      if (typeof text !== 'string') continue;
      const bps = parseRate(text || 'off', 'M');
      if (bps === null) throw new Error('Use a limit such as 500K, 1.5M or off.');
      if (key === 'limitBps') demoConfig.limitBps = bps;
      else demoConfig.uploadLimit = formatRate(bps);
    }
    Object.assign(demoConfig, rest);
    return { ...demoConfig } as T;
  }
  if (route === 'batch') {
    const { action, ids } = body as { action: keyof typeof verbs; ids: string[] };
    return { updated: update(ids, verbs[action]), skipped: [] } as T;
  }
  if (route === 'pause-all' || route === 'resume-all') {
    const verb = route === 'pause-all' ? 'pause' : 'resume';
    const from = verb === 'pause' ? ['downloading', 'queued'] : ['paused'];
    update(jobs.filter((j) => from.includes(j.status)).map((j) => j.id), verbs[verb]);
    return {} as T;
  }
  const [id, verb] = route.split('/');
  if (verb === 'logs')
    return {
      logs: [
        '[09:30:01] Demo data — no engine output is recorded in demo mode.',
      ],
    } as T;
  if (verb && verb in verbs) {
    update([id], verbs[verb as keyof typeof verbs]);
    return {} as T;
  }
  if (method === 'DELETE') {
    update([id], verbs.remove);
    return {} as T;
  }
  if (method === 'GET' && !verb) {
    const job = jobs.find((j) => j.id === id);
    if (job) return { ...job } as T;
  }
  throw new Error('Demo mode does not simulate ' + method + ' ' + path + '.');
}

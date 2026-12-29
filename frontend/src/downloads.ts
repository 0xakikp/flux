import { useEffect, useEffectEvent, useState } from 'react';
import { initApi, request, wsUrl } from './api';
import { demo, demoConfig, demoOnline, demoSystem, subscribeDemo } from './demo';
import { withKnownHistory } from './history';

export interface Job {
  id: string;
  filename: string;
  url: string;
  type: 'http' | 'youtube' | 'torrent' | 'magnet' | 'convert';
  status: 'queued' | 'downloading' | 'paused' | 'completed' | 'error' | 'converting' | 'seeding';
  progress: number;
  size: number;
  downloaded: number;
  speed: number;
  connections: number;
  eta: string;
  createdAt: string;
  completedAt?: string;
  thumbnailPath?: string;
  category: string;
  error?: string;
  outputPath?: string;
  retries?: number;
  sourceFormat?: string;
  quality?: string;
  format?: string;
  referer?: string;
  userAgent?: string;
  cookiesFromBrowser?: string;
  useTor?: boolean;
  /** The proxy's address only; its login stays in the engine's credential store (state v6). */
  proxy?: string;
  /** The key of that stored login, which Download again hands back so the same proxy is used. */
  proxyCredential?: string;
  seeds?: number;
  peers?: number;
  leechers?: number;
  speedHistory?: number[];
  torrentDownloadLimit?: number;
  torrentUploadLimit?: number;
  uploadSpeed?: number;
  uploadHistory?: number[];
  importedTorrent?: boolean;
  /**
   * Waiting for its network to come back (engines from 3.0.1 on). Status 'queued' between checks,
   * 'downloading' while one runs; `error` keeps the last failure. Use isWaiting(), statusLabel(),
   * waitingNote() and waitingDetail().
   */
  waiting?: 'network';
  /** When the wait began (ISO time). */
  waitingSince?: string;
  /** When FLUX gives up if the network is still down (ISO time). */
  waitingUntil?: string;
  /** When the next check is due (ISO time); absent while a check runs. */
  nextAttemptAt?: string;
  /** A sentence about how the transfer ended, e.g. why a torrent file was saved and not started. */
  note?: string;
}

export {
  labels,
  isActive,
  isWaiting,
  isStoppedExport,
  views,
  matchesStatus,
  matchesView,
  statusLabel,
  waitingNote,
  waitingDetail,
  routeLabel,
} from './transferStatus';
export const categories = ['Videos', 'Audio', 'Images', 'Documents', 'Archives', 'Torrents', 'Files'];
export const categoryNames: Record<string, string> = { Files: 'Other files' };
/**
 * Download a finished transfer again as a new queue entry, so the completed record
 * (and its history) stays. An imported .torrent has no URL to resubmit, so it is
 * restarted in place. Resolves to the id of the transfer that is now running.
 */
export async function downloadAgain(job: Job): Promise<string> {
  if (job.importedTorrent) {
    await request('/downloads/' + encodeURIComponent(job.id) + '/retry', 'POST');
    return job.id;
  }
  const result = await request<{ id: string }>('/downloads', 'POST', {
    url: job.url,
    type: job.type,
    quality: job.quality,
    sourceFormat: job.sourceFormat,
    format: job.format,
    referer: job.referer,
    userAgent: job.userAgent,
    // A direct connection for a torrent is decided again for each transfer: a torrent is sent
    // without one, so with Tor on for new downloads the engine refuses it and asks for that choice
    // in New download; with Tor off it runs direct, as every torrent does.
    useTor: job.type === 'torrent' || job.type === 'magnet' ? undefined : job.useTor,
    proxy: job.proxy,
    proxyCredential: job.proxy ? job.proxyCredential : undefined,
    force: true,
    cookiesFromBrowser: job.cookiesFromBrowser,
  });
  return result.id;
}

export function size(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(units.length - 1, Math.max(0, Math.floor(Math.log(bytes) / Math.log(1024))));
  return Number((bytes / 1024 ** exp).toFixed(1)) + ' ' + units[exp];
}
export const speed = (rate: number) => size((rate || 0) * 1048576) + '/s';
// The engine reports aria2 ("7m46s", "1h2m") or yt-dlp ("466s") estimates while transferring.
export function remaining(job: Job) {
  if (job.status !== 'downloading' && job.status !== 'converting') return '';
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(job.eta || '');
  if (!parts || !parts[0]) return '';
  let total = (+(parts[1] || 0)) * 3600 + (+(parts[2] || 0)) * 60 + +(parts[3] || 0);
  if (!total) return '';
  const h = Math.floor(total / 3600);
  total -= h * 3600;
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  if (h) return h + 'h ' + m + 'm';
  if (m) return m + 'm ' + String(s).padStart(2, '0') + 's';
  return s + 's';
}
export function networkReading(jobs: Job[]) {
  const network = jobs.filter((j) => j.status === 'downloading' || j.status === 'seeding');
  const torrents = network.filter((j) => j.type === 'torrent' || j.type === 'magnet');
  return {
    down: network.reduce((sum, j) => sum + (j.speed || 0), 0),
    up: !torrents.length || torrents.some((j) => j.uploadSpeed === undefined)
      ? null
      : torrents.reduce((sum, j) => sum + (j.uploadSpeed || 0), 0),
    connections: network.reduce((sum, j) => sum + (j.connections || 0), 0),
  };
}
export function host(link: string) {
  try {
    const url = new URL(link);
    return url.hostname.replace(/^www\./, '') || 'Magnet link';
  } catch {
    return 'Local file';
  }
}
export function kind(job: Job) {
  if (job.type === 'magnet' || job.type === 'torrent') return 'Torrents';
  if (/\.(mp3|m4a|flac|wav|aac|ogg|opus|aiff|aif)$/i.test(job.filename) || job.category === 'Audio')
    return 'Audio';
  if (/\.(png|jpe?g|gif|webp|avif|bmp|tiff?)$/i.test(job.filename)) return 'Images';
  if (job.type === 'youtube' || /\.(mp4|m4v|mkv|avi|mov|webm|flv|ts|mxf|wmv|mpeg|mpg)$/i.test(job.filename)) return 'Videos';
  if (/\.(zip|rar|gz|tar|7z|dmg|iso)$/i.test(job.filename)) return 'Archives';
  return job.category === 'Documents' ? 'Documents' : 'Files';
}
export { diagnosis } from './diagnosis';

export interface SystemInfo {
  disk: { total: number; free: number } | null;
}
/** Engine settings an environment variable can fix (the Settings page shows them as fixed). */
export type FixableSetting = 'maxConcurrent' | 'maxRetries' | 'torDefault' | 'totalLimit' | 'networkWait' | 'resumeOnLaunch';
/** What /system/config reports. Fields an older engine does not send stay undefined. */
export interface Config {
  downloadDir: string;
  limitBps?: number;
  uploadLimit?: string;
  highThroughput?: boolean;
  maxConcurrent?: number;
  maxRetries?: number;
  torDefault?: boolean;
  /** The download limit is one total shared by all web downloads (engines from 3.0.1 on). */
  totalLimit?: boolean;
  /** Minutes a transfer waits for a lost network before it fails; 0 fails it after the retries. */
  networkWait?: number;
  /** Transfers that were running when FLUX quit start again at launch (off: they come back paused). */
  resumeOnLaunch?: boolean;
  torProxy?: string;
  torProxyRequiresAuth?: boolean;
  /** Settings set by an environment variable, with the variable's name. */
  fixed?: Partial<Record<FixableSetting, string>>;
  ranges?: { maxConcurrent: [number, number]; maxRetries: [number, number]; networkWait?: [number, number] };
}

export function useEngine(onAdded: (id:string)=>void) {
  const added = useEffectEvent(onAdded);
  const [canInspect,setCanInspect] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [connection, setConnection] = useState('Connecting');
  const [sys, setSys] = useState<SystemInfo | null>(null);
  const [canImport, setCanImport] = useState(false);
  const [legacyVersion, setLegacyVersion] = useState<string | null>(null);
  const [tor, setTor] = useState<boolean | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  useEffect(() => {
    if (demo !== null) {
      setConnection(demoOnline ? 'Online' : 'Offline');
      setSys(demoSystem);
      setConfig(demoConfig);
      setTor(false);
      setCanInspect(true);
      setCanImport(true);
      return subscribeDemo(setJobs);
    }
    let disposed = false;
    let socket: WebSocket;
    let reconnect: ReturnType<typeof setTimeout>;
    let changes: Map<string, Job | null> | undefined;
    let snapshot = 0;
    // The engine sends a message per transfer per second. Apply them together, at most once a
    // frame, so a busy queue costs one render instead of one per message.
    let incoming = new Map<string, Job | null>();
    let frame = 0;
    const flush = () => {
      frame = 0;
      const batch = incoming;
      incoming = new Map();
      setJobs((list) => {
        const next: Job[] = [];
        const present = new Set(list.map((j) => j.id));
        for (const job of batch.values()) if (job && !present.has(job.id)) next.push(job);
        for (const job of list) {
          if (!batch.has(job.id)) next.push(job);
          else {
            const update = batch.get(job.id);
            if (update) next.push(update);
          }
        }
        return next;
      });
    };
    const queue = (id: string, job: Job | null) => {
      incoming.set(id, job);
      if (!frame) frame = document.hidden ? window.setTimeout(flush, 250) : requestAnimationFrame(flush);
    };
    const refresh = async () => {
      const buffer = (changes = new Map<string, Job | null>());
      const ticket = ++snapshot;
      try {
        const data = await request<{ downloads: Job[] }>('/downloads');
        if (!disposed && ticket === snapshot) {
          const merged = new Map(data.downloads.map((job) => [job.id, job]));
          for (const [id, job] of buffer) {
            if (job) merged.set(id, job);
            else merged.delete(id);
          }
          // Lists come without speed histories; keep the ones progress messages already brought.
          setJobs((list) => {
            const known = new Map(list.map((job) => [job.id, job]));
            return [...merged.values()].map((job) => withKnownHistory(job, known.get(job.id)));
          });
        }
      } catch {
        if (!disposed && socket?.readyState !== WebSocket.OPEN) setConnection('Offline');
      } finally {
        if (changes === buffer) changes = undefined;
      }
    };
    const system = () => {
      void request<{ version: string; sourceInspection?: boolean; torrentImport?: boolean }>('/health')
        .then((health) => {
          if (!disposed) {
            setCanInspect(!!health.sourceInspection);
            setLegacyVersion(health.sourceInspection ? null : health.version);
            setCanImport(!!health.torrentImport);
          }
        })
        .catch(() => {});
      void request<SystemInfo>('/system/info')
        .then((value) => {
          if (!disposed) setSys(value);
        })
        .catch(() => {});
      void request<Config>('/system/config')
        .then((value) => {
          if (!disposed) setConfig(value);
        })
        .catch(() => {});
      void request<{ running: boolean }>('/system/tor/status')
        .then((value) => {
          if (!disposed) setTor(value.running);
        })
        .catch(() => { if (!disposed) setTor(null); });
    };
    async function rediscover() {
      try {
        await initApi();
        if (!disposed) connect();
      } catch {
        if (!disposed) reconnect = setTimeout(rediscover, 2000);
      }
    }
    function connect() {
      socket = new WebSocket(wsUrl('/ws/progress'));
      socket.onopen = () => {
        if (!disposed) {
          setConnection('Online');
          void refresh();
          system();
        }
      };
      socket.onmessage = (event) => {
        if (disposed) return;
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        if (msg.type === 'download.removed') {
          changes?.set(msg.data.id, null);
          queue(msg.data.id, null);
        } else if (msg.type === 'pair.request' && msg.data?.id) {
          window.dispatchEvent(new CustomEvent('flux:pair-request', { detail: msg.data }));
        } else if (msg.type === 'download.progress' && msg.data?.id) {
          const updated = msg.data as Job;
          if (msg.created) added(updated.id);
          changes?.set(updated.id, updated);
          queue(updated.id, updated);
        }
      };
      socket.onclose = () => {
        if (disposed) return;
        setConnection('Offline');
        setTor(null);
        setSys(null);
        reconnect = setTimeout(rediscover, 2000);
      };
    }
    connect();
    void refresh();
    // The socket carries every change; a full reload is a fallback while it is down, and a
    // periodic check otherwise.
    let polls = 0;
    const timer = setInterval(() => {
      if (socket?.readyState !== WebSocket.OPEN || ++polls % 6 === 0) void refresh();
    }, 5000);
    const systemTimer = setInterval(system, 30000);
    return () => {
      disposed = true;
      clearTimeout(reconnect);
      clearInterval(timer);
      clearInterval(systemTimer);
      cancelAnimationFrame(frame);
      clearTimeout(frame);
      socket.close();
    };
  }, []);
  return { jobs, connection, sys, tor, config, setConfig, legacyVersion, canImport, canInspect };
}

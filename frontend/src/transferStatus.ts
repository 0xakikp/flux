// A transfer's state in words, and the views that count it: the status label, the Active and
// Queued groupings, and the sentences for a transfer that waits for its network to come back
// (engine field `waiting: 'network'`; docs/design/NETWORK_RECOVERY.md). Pure, so it is tested
// without a browser. downloads.ts re-exports everything here; import it from there.
import type { Job } from './downloads';

export const labels: Record<Job['status'], string> = {
  queued: 'Queued',
  downloading: 'Downloading',
  paused: 'Paused',
  completed: 'Completed',
  error: 'Failed',
  converting: 'Converting',
  seeding: 'Seeding',
};

/**
 * Waiting for its network. Between checks its status is 'queued'; while a check runs it is
 * 'downloading'. It holds no slot among transfers at once and resumes by itself.
 */
export const isWaiting = (job: Pick<Job, 'waiting'>) => job.waiting === 'network';

/** The engine's words for a transfer someone cancelled: Media Studio's Stop, or `flx cancel`. */
export const cancelledByUser = 'Cancelled by user';

/**
 * A Media Studio export the person stopped. It ended as they asked, with its partial file removed,
 * so it is not a failure: it is not in Failed or Needs attention and is not announced as failed.
 * It has no Retry in Downloads; the Studio that started it exports it again.
 */
export const isStoppedExport = (job: Pick<Job, 'status'> & Partial<Pick<Job, 'type' | 'error'>>) =>
  job.type === 'convert' && job.status === 'error' && job.error === cancelledByUser;

/** The Status picker uses the same failure rule as the Failed view. */
export function matchesStatus(job: Parameters<typeof isStoppedExport>[0], status: string) {
  return status === 'any' || (job.status === status && (status !== 'error' || !isStoppedExport(job)));
}

/** Moving data now. A transfer checking whether its network is back is still waiting, not active. */
export const isActive = (job: Pick<Job, 'status' | 'waiting'>) =>
  !isWaiting(job) && ['downloading', 'converting', 'seeding'].includes(job.status);

export const views = ['All transfers', 'Active', 'Queued', 'Paused', 'Completed', 'Failed'];

/**
 * Whether `job` belongs in a view. A transfer waiting for its network is in Active, where it was
 * before the network went: it is under way and needs nothing from the person. Queued is what has
 * not started and waits for a slot.
 */
export function matchesView(job: Pick<Job, 'status' | 'waiting'> & Partial<Pick<Job, 'type' | 'error'>>, view: string) {
  if (view === 'All transfers') return true;
  if (view === 'Active') return isActive(job) || isWaiting(job);
  if (view === 'Queued') return job.status === 'queued' && !isWaiting(job);
  if (view === 'Paused') return job.status === 'paused';
  if (view === 'Completed') return job.status === 'completed';
  if (view === 'Failed') return matchesStatus(job, 'error');
  return false;
}

/** The status a row shows: "Waiting for network", "Retrying", "Stopped", or the status itself. */
export function statusLabel(job: Pick<Job, 'status' | 'eta' | 'waiting'> & Partial<Pick<Job, 'type' | 'error'>>) {
  if (isWaiting(job)) return 'Waiting for network';
  if (isStoppedExport(job)) return 'Stopped';
  if (job.status === 'queued' && job.eta === 'Retrying') return 'Retrying';
  return labels[job.status];
}

function nextTry(job: Pick<Job, 'status' | 'nextAttemptAt'>, now: number) {
  if (job.status === 'downloading') return 'trying now';
  const at = Date.parse(job.nextAttemptAt ?? '');
  const seconds = Number.isFinite(at) ? Math.ceil((at - now) / 1000) : 0;
  // Due, but every slot is taken (or the next progress message has not arrived yet).
  if (seconds <= 0) return 'trying again shortly';
  if (seconds < 60) return 'next try in ' + seconds + ' s';
  return 'next try in ' + Math.round(seconds / 60) + ' min';
}

/**
 * The sentence for a row: "Waiting for network · next try in 20 s", "· trying now" while a check
 * runs. Empty unless the transfer is waiting. The countdown moves only when the row renders again,
 * so a row that shows it needs a clock (once a second is enough).
 */
export function waitingNote(job: Pick<Job, 'status' | 'waiting' | 'nextAttemptAt'>, now = Date.now()) {
  return isWaiting(job) ? 'Waiting for network · ' + nextTry(job, now) : '';
}

const clock = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/**
 * The longer text for the inspector: since when, that FLUX keeps trying through the transfer's own
 * route, and when it gives up. Empty unless the transfer is waiting.
 */
export function waitingDetail(
  job: Pick<Job, 'waiting' | 'waitingSince' | 'waitingUntil' | 'useTor' | 'proxy'>,
  time: (ms: number) => string = clock,
) {
  if (!isWaiting(job)) return '';
  const since = Date.parse(job.waitingSince ?? '');
  const until = Date.parse(job.waitingUntil ?? '');
  const route = job.useTor ? ' through Tor' : job.proxy ? ' through its proxy' : '';
  return (
    (Number.isFinite(since) ? 'The source has not been reachable since ' + time(since) + '. ' : '') +
    'FLUX tries again' + route + ' from time to time and carries on from where it stopped' +
    (Number.isFinite(until) ? '. If the network is still down at ' + time(until) + ', the transfer fails.' : '.')
  );
}

const proxyKinds: Record<string, string> = {
  'http:': 'HTTP proxy',
  'https:': 'HTTPS proxy',
  'socks4:': 'SOCKS4 proxy',
  'socks4a:': 'SOCKS4 proxy',
  'socks5:': 'SOCKS5 proxy',
  'socks5h:': 'SOCKS5 proxy',
};

/**
 * The route a transfer was given, as the inspector names it: Tor, a proxy with its address (the
 * engine sends the address only, never its login), or direct. A torrent is always direct, and its
 * peers and trackers see the public IP address, which is said so.
 */
export function routeLabel(job: Pick<Job, 'useTor' | 'proxy' | 'type'>): string {
  if (job.useTor) return 'Tor';
  if (job.proxy) {
    try {
      const url = new URL(job.proxy);
      return (proxyKinds[url.protocol] ?? 'Proxy') + ' · ' + url.host;
    } catch {
      return 'Proxy · ' + job.proxy;
    }
  }
  return job.type === 'torrent' || job.type === 'magnet' ? 'Direct · peers and trackers see your IP address' : 'Direct';
}

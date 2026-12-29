// Screen reader announcements for changes the user did not cause directly: transfers
// that finish or fail, and the engine going away. Changes are gathered for a moment
// and read as one sentence, so a busy queue does not flood the reader.
import { useEffect, useRef, useState } from 'react';
import type { Job } from './downloads';
import { isStoppedExport } from './transferStatus.ts';

const WAIT = 1500;

export function announcement(done: string[], failed: string[]): string {
  const part = (names: string[], verb: string) =>
    names.length === 1 ? names[0] + ' ' + verb + '.' : names.length + ' transfers ' + verb + '.';
  return [done.length ? part(done, 'finished') : '', failed.length ? part(failed, 'failed') : '']
    .filter(Boolean)
    .join(' ');
}

/**
 * What changed since `previous` (each transfer's last status) that is news: the names of transfers
 * that finished (or finished and went on seeding) and of those that failed. A transfer seen for the
 * first time is not news, and neither is an export the person stopped.
 */
export function statusNews(
  previous: ReadonlyMap<string, Job['status']>,
  jobs: readonly Pick<Job, 'id' | 'filename' | 'status' | 'type' | 'error'>[],
) {
  const done: string[] = [];
  const failed: string[] = [];
  for (const job of jobs) {
    const before = previous.get(job.id);
    if (before === undefined || before === job.status) continue;
    if (job.status === 'completed' || (job.status === 'seeding' && before === 'downloading')) done.push(job.filename);
    else if (job.status === 'error' && !isStoppedExport(job)) failed.push(job.filename);
  }
  return { done, failed };
}

export function useAnnouncements(jobs: Job[], connection: string) {
  const [polite, setPolite] = useState('');
  const [urgent, setUrgent] = useState('');
  // Each transfer's last status, and the transfer objects already read: the engine sends a new
  // object for each change, so only the transfers a batch changed are looked at again.
  const seen = useRef<{ status: Map<string, Job['status']>; read: WeakSet<Job> } | null>(null);
  const batch = useRef({ done: [] as string[], failed: [] as string[] });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wasOnline = useRef(false);
  const everOnline = useRef(false);

  useEffect(() => {
    const known = seen.current;
    // The first list is the existing queue, not news.
    if (!known) {
      seen.current = { status: new Map(jobs.map((job) => [job.id, job.status])), read: new WeakSet(jobs) };
      return;
    }
    const changed = jobs.filter((job) => !known.read.has(job));
    const news = statusNews(known.status, changed);
    for (const job of changed) {
      known.status.set(job.id, job.status);
      known.read.add(job);
    }
    // Retain statuses only for transfers still in the queue. A progress-only batch never needs
    // this pass, and a batch that removes and adds transfers together still drops the removed ids.
    if (known.status.size > jobs.length) {
      const listed = new Set(jobs.map((job) => job.id));
      for (const id of known.status.keys()) if (!listed.has(id)) known.status.delete(id);
    }
    batch.current.done.push(...news.done);
    batch.current.failed.push(...news.failed);
    const { done, failed } = batch.current;
    if ((done.length || failed.length) && !timer.current)
      timer.current = setTimeout(() => {
        timer.current = undefined;
        const text = announcement(batch.current.done, batch.current.failed);
        batch.current = { done: [], failed: [] };
        // Clear first, so the same sentence twice in a row is still read.
        setPolite('');
        setTimeout(() => setPolite(text), 50);
      }, WAIT);
  }, [jobs]);

  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    const online = connection === 'Online';
    if (wasOnline.current && !online) setUrgent('FLUX lost the connection to its engine.');
    // Only a reconnection is news; the first connection at start-up is not.
    if (online && !wasOnline.current && everOnline.current) {
      setUrgent('');
      setPolite('FLUX is connected to its engine again.');
    }
    if (online) everOnline.current = true;
    wasOnline.current = online;
  }, [connection]);

  return { polite, urgent };
}

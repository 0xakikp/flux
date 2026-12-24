// Screen reader announcements for changes the user did not cause directly: transfers
// that finish or fail, and the engine going away. Changes are gathered for a moment
// and read as one sentence, so a busy queue does not flood the reader.
import { useEffect, useRef, useState } from 'react';
import type { Job } from './downloads';

const WAIT = 1500;

export function announcement(done: string[], failed: string[]): string {
  const part = (names: string[], verb: string) =>
    names.length === 1 ? names[0] + ' ' + verb + '.' : names.length + ' transfers ' + verb + '.';
  return [done.length ? part(done, 'finished') : '', failed.length ? part(failed, 'failed') : '']
    .filter(Boolean)
    .join(' ');
}

export function useAnnouncements(jobs: Job[], connection: string) {
  const [polite, setPolite] = useState('');
  const [urgent, setUrgent] = useState('');
  const seen = useRef<Map<string, Job['status']> | null>(null);
  const batch = useRef({ done: [] as string[], failed: [] as string[] });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wasOnline = useRef(false);
  const everOnline = useRef(false);

  useEffect(() => {
    const previous = seen.current;
    seen.current = new Map(jobs.map((job) => [job.id, job.status]));
    // The first list is the existing queue, not news.
    if (!previous) return;
    for (const job of jobs) {
      const before = previous.get(job.id);
      if (before === undefined || before === job.status) continue;
      if (job.status === 'completed' || (job.status === 'seeding' && before === 'downloading'))
        batch.current.done.push(job.filename);
      else if (job.status === 'error') batch.current.failed.push(job.filename);
    }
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

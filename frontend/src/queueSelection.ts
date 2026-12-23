import { useEffect, useRef, useState } from 'react';
import type { Job } from './downloads';

export type TransferAction = 'pause' | 'resume' | 'retry';
export function transferAction(job: Job): TransferAction | undefined {
  if (job.type === 'convert') return;
  if (['queued', 'downloading', 'seeding'].includes(job.status)) return 'pause';
  if (job.status === 'paused') return 'resume';
  if (job.status === 'error') return 'retry';
}

/**
 * Selection for the queue. Ids stay selected while a search or filter hides them,
 * so clearing the search brings them back; only transfers that no longer exist are
 * dropped. `selected` is the visible part, and every bulk action works on that alone.
 */
export function useQueueSelection(items: Job[], jobs: Job[]) {
  const [ids, setIds] = useState<Set<string> | null>(null);
  const anchor = useRef('');
  const selected = items.filter((job) => ids?.has(job.id));
  const all = items.length > 0 && selected.length === items.length;
  const hidden = ids ? ids.size - selected.length : 0;
  useEffect(() => {
    if (!items.some((job) => job.id === anchor.current)) anchor.current = '';
  }, [items]);
  useEffect(() => {
    const known = new Set(jobs.map((job) => job.id));
    setIds((prev) => {
      if (!prev) return prev;
      const kept = new Set([...prev].filter((id) => known.has(id)));
      return kept.size === prev.size ? prev : kept;
    });
  }, [jobs]);
  function setSelecting(enabled: boolean) {
    anchor.current = '';
    setIds(enabled ? new Set() : null);
  }
  /** Select or clear every visible transfer; selections hidden by a filter are left alone. */
  function selectAll(checked: boolean) {
    anchor.current = '';
    setIds((prev) => {
      const next = new Set(prev);
      for (const job of items) {
        if (checked) next.add(job.id);
        else next.delete(job.id);
      }
      return next;
    });
  }
  function toggle(id: string, checked: boolean, range: boolean) {
    const start = range ? items.findIndex((job) => job.id === anchor.current) : -1;
    const end = items.findIndex((job) => job.id === id);
    const targets =
      start < 0 ? [id] : items.slice(Math.min(start, end), Math.max(start, end) + 1).map((j) => j.id);
    if (start < 0) anchor.current = id;
    setIds((prev) => {
      const next = new Set(prev);
      for (const target of targets) {
        if (checked) next.add(target);
        else next.delete(target);
      }
      return next;
    });
  }
  function deselect(done: string[]) {
    setIds((prev) => {
      if (!prev || !done.length) return prev;
      const next = new Set(prev);
      for (const id of done) next.delete(id);
      return next.size ? next : null;
    });
  }
  return { ids, selecting: ids !== null, selected, hidden, all, setSelecting, selectAll, toggle, deselect };
}

import { useEffect, useRef, useState } from 'react';
import type { Job } from './downloads';

export type TransferAction = 'pause' | 'resume' | 'retry';
const none: Job[] = [];
export function transferAction(job: Pick<Job, 'type' | 'status'>): TransferAction | undefined {
  if (job.type === 'convert') return;
  if (['queued', 'downloading', 'seeding'].includes(job.status)) return 'pause';
  if (job.status === 'paused') return 'resume';
  if (job.status === 'error') return 'retry';
}

/** `base` plus every id in `order` from `anchor` to `id`, or null if either is not listed. */
export function rangeSelection(order: string[], base: ReadonlySet<string>, anchor: string, id: string) {
  const start = order.indexOf(anchor);
  const end = order.indexOf(id);
  if (start < 0 || end < 0) return null;
  const next = new Set(base);
  for (const each of order.slice(Math.min(start, end), Math.max(start, end) + 1)) next.add(each);
  return next;
}

/**
 * Selection for the queue. Ids stay selected while a search or filter hides them,
 * so clearing the search brings them back; only transfers that no longer exist are
 * dropped. `selected` is the visible part, and every bulk action works on that alone.
 */
export function useQueueSelection(items: Job[], jobs: Job[]) {
  const [ids, setIds] = useState<Set<string> | null>(null);
  const anchor = useRef('');
  // While Shift+arrows extend a range: its anchor, and what was selected before it began.
  const extending = useRef<{ anchor: string; base: Set<string> } | null>(null);
  // Not selecting: nothing to look up, however long the queue.
  const selected = ids ? items.filter((job) => ids.has(job.id)) : none;
  const all = items.length > 0 && selected.length === items.length;
  const hidden = ids ? ids.size - selected.length : 0;
  useEffect(() => {
    if (!items.some((job) => job.id === anchor.current)) anchor.current = '';
  }, [items]);
  useEffect(() => {
    setIds((prev) => {
      if (!prev) return prev;
      const known = new Set(jobs.map((job) => job.id));
      const kept = new Set([...prev].filter((id) => known.has(id)));
      return kept.size === prev.size ? prev : kept;
    });
  }, [jobs]);
  function setSelecting(enabled: boolean) {
    anchor.current = '';
    extending.current = null;
    setIds(enabled ? new Set() : null);
  }
  /** Select or clear every visible transfer; selections hidden by a filter are left alone. */
  function selectAll(checked: boolean) {
    anchor.current = '';
    extending.current = null;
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
    extending.current = null;
    setIds((prev) => {
      const next = new Set(prev);
      for (const target of targets) {
        if (checked) next.add(target);
        else next.delete(target);
      }
      return next;
    });
  }
  /**
   * Shift+arrows: the selection becomes what it was when the range began, plus every row from
   * the anchor to `id`, so moving back shrinks the range. With no anchor yet, `from` is the anchor.
   */
  function extend(from: string, id: string) {
    if (!ids || !items.some((job) => job.id === anchor.current)) anchor.current = from;
    if (extending.current?.anchor !== anchor.current)
      extending.current = { anchor: anchor.current, base: new Set(ids ?? []) };
    const next = rangeSelection(items.map((job) => job.id), extending.current.base, anchor.current, id);
    if (next) setIds(next);
  }
  function deselect(done: string[]) {
    setIds((prev) => {
      if (!prev || !done.length) return prev;
      const next = new Set(prev);
      for (const id of done) next.delete(id);
      return next.size ? next : null;
    });
  }
  return { ids, selecting: ids !== null, selected, hidden, all, setSelecting, selectAll, toggle, extend, deselect };
}

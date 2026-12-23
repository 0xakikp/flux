import { useEffect, useRef, useState } from 'react';
import type { Job } from './downloads';

export type TransferAction = 'pause' | 'resume' | 'retry';
export function transferAction(job: Job): TransferAction | undefined {
  if (job.type === 'convert') return;
  if (['queued', 'downloading', 'seeding'].includes(job.status)) return 'pause';
  if (job.status === 'paused') return 'resume';
  if (job.status === 'error') return 'retry';
}

export function useQueueSelection(items: Job[]) {
  const [ids, setIds] = useState<Set<string> | null>(null);
  const anchor = useRef('');
  const selected = items.filter((job) => ids?.has(job.id));
  const all = items.length > 0 && selected.length === items.length;
  useEffect(() => {
    const visible = new Set(items.map((job) => job.id));
    if (!visible.has(anchor.current)) anchor.current = '';
    setIds((prev) => {
      if (!prev || !visible.size) return null;
      const kept = new Set([...prev].filter((id) => visible.has(id)));
      if (kept.size === prev.size) return prev;
      return kept.size ? kept : null;
    });
  }, [items]);
  function setSelecting(enabled: boolean) {
    anchor.current = '';
    setIds(enabled ? new Set() : null);
  }
  function selectAll(checked: boolean) {
    anchor.current = '';
    setIds(new Set(checked ? items.map((job) => job.id) : []));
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
  return { ids, selecting: ids !== null, selected, all, setSelecting, selectAll, toggle, deselect };
}

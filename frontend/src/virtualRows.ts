// Renders only the rows near the viewport once a queue is long. Rows have one fixed height (the
// density setting), so positions are exact without measuring each row.
import { useCallback, useLayoutEffect, useState, type RefObject } from 'react';

const THRESHOLD = 120;
const headHeight = (el: HTMLElement) => el.querySelector<HTMLElement>('.table-head')?.offsetHeight ?? 0;
const OVERSCAN = 10;

export interface RowWindow {
  start: number;
  end: number;
  /** Height of the rows above and below the rendered slice. */
  before: number;
  after: number;
  /** Scrolls the queue so row `index` is in view (it may not be rendered yet). */
  reveal: (index: number) => void;
}

export function useVirtualRows(
  scrollRef: RefObject<HTMLDivElement | null>,
  count: number,
  rowHeight: number,
): RowWindow {
  const enabled = count > THRESHOLD;
  const [range, setRange] = useState({ start: 0, end: THRESHOLD });
  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const top = Math.max(0, el.scrollTop - headHeight(el));
    const start = Math.max(0, Math.floor(top / rowHeight) - OVERSCAN);
    const end = Math.ceil((top + el.clientHeight) / rowHeight) + OVERSCAN;
    setRange((r) => (r.start === start && r.end === end ? r : { start, end }));
  }, [scrollRef, rowHeight]);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !enabled) return;
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const resize = new ResizeObserver(measure);
    resize.observe(el);
    return () => {
      el.removeEventListener('scroll', measure);
      resize.disconnect();
    };
  }, [scrollRef, enabled, measure, count]);
  const reveal = useCallback(
    (index: number) => {
      const el = scrollRef.current;
      if (!el) return;
      const head = headHeight(el);
      const top = head + index * rowHeight;
      if (top - head < el.scrollTop) el.scrollTop = top - head;
      else if (top + rowHeight > el.scrollTop + el.clientHeight) el.scrollTop = top + rowHeight - el.clientHeight;
      measure();
    },
    [scrollRef, rowHeight, measure],
  );
  if (!enabled) return { start: 0, end: count, before: 0, after: 0, reveal };
  const start = Math.min(range.start, count);
  const end = Math.min(Math.max(range.end, start), count);
  return { start, end, before: start * rowHeight, after: (count - end) * rowHeight, reveal };
}

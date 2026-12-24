import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import {
  columnMinimum,
  columnNames,
  defaults,
  moveColumn,
  useTracks,
  type ChangeLayout,
  type Column,
  type Layout,
} from './layout';
import { ResizeHandle } from './ResizeHandle';
import { columnSort, nextSort, type Sort } from './sortModel';

const ariaSort = (column: Column, sort: Sort) =>
  sort.key === columnSort[column] ? (sort.descending ? 'descending' : 'ascending') : undefined;

/** A column title that sorts the queue: a click sorts, the next click reverses. */
export function SortButton({
  column,
  sort,
  setSort,
  children,
}: {
  column: Column;
  sort: Sort;
  setSort: (sort: Sort) => void;
  children?: ReactNode;
}) {
  const key = columnSort[column];
  const on = sort.key === key;
  const Arrow = sort.descending ? ArrowDown : ArrowUp;
  return (
    <button
      type="button"
      className={'column-sort' + (on ? ' sorted' : '')}
      title={'Sort by ' + columnNames[column].toLowerCase() + '. Drag to move the column, or press Alt with ← or →.'}
      onClick={(e) => {
        // The click that ends a column drag is not a sort.
        if (e.currentTarget.closest('[data-dragged]')) return;
        setSort(nextSort(sort, key));
      }}
    >
      <span>{children ?? columnNames[column]}</span>
      {on && <Arrow size={11} strokeWidth={2} aria-hidden="true" />}
    </button>
  );
}

export default function QueueTable({
  scrollRef,
  fileHeading,
  children,
  layout,
  change,
  visible,
  compact,
  narrow,
  rowCount,
  selecting,
  sort,
  setSort,
}: {
  scrollRef: RefObject<HTMLDivElement | null>;
  fileHeading: ReactNode;
  children: ReactNode;
  layout: Layout;
  change: ChangeLayout;
  visible: Column[];
  compact: boolean;
  narrow: boolean;
  /** Transfers in the list (not only the rendered window); 0 shows the empty state. */
  rowCount: number;
  selecting: boolean;
  sort: Sort;
  setSort: (sort: Sort) => void;
}) {
  // A grid only while there are rows: the empty state is ordinary content.
  const isGrid = rowCount > 0;
  const minimum = compact ? { ...columnMinimum, name: 90, status: 74, actions: 49 } : columnMinimum;
  const keys: (Column | 'actions')[] = [...visible, 'actions'];
  const grid = useTracks(keys, minimum, layout.columnWeights);
  const minimumWidth =
    keys.reduce((sum, k) => sum + minimum[k], 0) +
    visible.length * (narrow ? 5 : 9) +
    (narrow ? 18 : 26);

  // Column drag: past a few pixels a press on a title becomes a move; the marker shows where it
  // lands. The window follows the pointer, so the drag carries on outside the header.
  type Landing = { key: Column; target: Column; after: boolean };
  const [drag, setDrag] = useState<Landing | null>(null);
  const head = grid.ref;
  const land = (x: number, key: Column): Landing | null => {
    const titles = [...(head.current?.querySelectorAll<HTMLElement>('[data-column]') ?? [])];
    for (const title of titles) {
      const box = title.getBoundingClientRect();
      if (x < box.left + box.width / 2) return { key, target: title.dataset.column as Column, after: false };
    }
    const last = titles[titles.length - 1];
    return last ? { key, target: last.dataset.column as Column, after: true } : null;
  };
  const down = (e: PointerEvent<HTMLDivElement>, key: Column) => {
    if (e.button !== 0 || !(e.target instanceof Element) || !e.target.closest('.column-sort')) return;
    const id = e.pointerId;
    const startX = e.clientX;
    const order = layout.columns;
    let landing: Landing | null = null;
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('blur', lost);
    };
    // The release never came (a context menu or another window took it): drop the drag, so the
    // next click cannot move the column.
    const lost = () => {
      stop();
      if (landing) setDrag(null);
    };
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== id) return;
      if (!(ev.buttons & 1)) return lost();
      if (!landing && Math.abs(ev.clientX - startX) < 6) return;
      landing = land(ev.clientX, key);
      setDrag(landing);
    };
    const finish = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== id) return;
      stop();
      if (!landing) return;
      // The marker stays through the click that follows, so that click does not sort.
      setTimeout(() => setDrag(null), 0);
      if (ev.type === 'pointerup') change({ columns: moveColumn(order, landing.key, landing.target, landing.after) });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('blur', lost);
  };
  const nudge = (e: KeyboardEvent<HTMLDivElement>, key: Column) => {
    if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    const at = visible.indexOf(key);
    const target = visible[at + (e.key === 'ArrowRight' ? 1 : -1)];
    if (!target) return;
    e.preventDefault();
    change({ columns: moveColumn(layout.columns, key, target, e.key === 'ArrowRight') });
    requestAnimationFrame(() =>
      head.current?.querySelector<HTMLElement>('[data-column="' + key + '"] .column-sort')?.focus(),
    );
  };

  return (
    <div
      ref={scrollRef}
      className="queue-scroll"
      role={isGrid ? 'grid' : 'region'}
      aria-label="Transfers"
      aria-rowcount={isGrid ? rowCount + 1 : undefined}
      aria-colcount={isGrid ? visible.length + 1 : undefined}
      aria-multiselectable={isGrid && selecting ? true : undefined}
      tabIndex={-1}
      data-compact={compact}
      style={
        { '--queue-tracks': grid.tracks, '--queue-min-width': minimumWidth + 'px' } as CSSProperties
      }
    >
      <div
        ref={grid.ref}
        className={'row table-head' + (drag ? ' column-moving' : '')}
        role={isGrid ? 'row' : undefined}
        aria-rowindex={isGrid ? 1 : undefined}
      >
        {visible.map((key, i) => (
          <div
            key={key}
            data-column={key}
            data-dragged={drag?.key === key ? '' : undefined}
            data-drop={drag && drag.target === key && drag.key !== key ? (drag.after ? 'after' : 'before') : undefined}
            role={isGrid ? 'columnheader' : undefined}
            aria-sort={isGrid ? ariaSort(key, sort) : undefined}
            className={'column-title' + (key === 'name' ? ' file-heading' : '')}
            onPointerDown={(e) => down(e, key)}
            onKeyDown={(e) => nudge(e, key)}
          >
            {key === 'name' ? fileHeading : <SortButton column={key} sort={sort} setSort={setSort} />}

            <ResizeHandle
              className="column-divider"
              axis="vertical"
              label={'Resize ' + columnNames[key] + ' column'}
              {...grid.bounds(i)}
              change={(px) => change({ columnWeights: grid.resize(i, px) })}
              reset={() => change({ columnWeights: defaults.columnWeights })}
            />
          </div>
        ))}
        <span className="sr" role={isGrid ? 'columnheader' : undefined}>
          Actions
        </span>
      </div>
      {children}
    </div>
  );
}

import type { CSSProperties, ReactNode, RefObject } from 'react';
import {
  columnMinimum,
  columnNames,
  defaults,
  useTracks,
  type ChangeLayout,
  type Column,
  type Layout,
} from './layout';
import { ResizeHandle } from './ResizeHandle';

export default function QueueTable({
  scrollRef,
  fileHeading,
  children,
  layout,
  change,
  visible,
  compact,
  narrow,
}: {
  scrollRef: RefObject<HTMLDivElement | null>;
  fileHeading: ReactNode;
  children: ReactNode;
  layout: Layout;
  change: ChangeLayout;
  visible: Column[];
  compact: boolean;
  narrow: boolean;
}) {
  const minimum = compact ? { ...columnMinimum, name: 90, status: 74, actions: 49 } : columnMinimum;
  const keys: (Column | 'actions')[] = [...visible, 'actions'];
  const grid = useTracks(keys, minimum, layout.columnWeights);
  const minimumWidth =
    keys.reduce((sum, k) => sum + minimum[k], 0) +
    visible.length * (narrow ? 5 : 9) +
    (narrow ? 18 : 26);
  return (
    <div
      ref={scrollRef}
      className="queue-scroll"
      role="region"
      aria-label="Transfer list"
      tabIndex={0}
      data-compact={compact}
      style={
        { '--queue-tracks': grid.tracks, '--queue-min-width': minimumWidth + 'px' } as CSSProperties
      }
    >
      <div ref={grid.ref} className="row table-head">
        {visible.map((key, i) => (
          <div key={key} className={'column-title' + (key === 'name' ? ' file-heading' : '')}>
            {key === 'name' ? fileHeading : columnNames[key]}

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
        <span className="sr">Actions</span>
      </div>
      {children}
    </div>
  );
}

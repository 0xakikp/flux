// Tabs as screen readers and keyboards expect them: the list is one tab stop, ← → Home End move
// between tabs and show them, and the panel is labelled by its tab. Used by the inspector, the
// Appearance and layout dialog, the Graphs panel and Media Studio.
import { useRef, type ReactNode } from 'react';
import { panelId, tabFromKey, tabId } from './tabModel';

export function TabList<T extends string>({
  id,
  label,
  tabs,
  selected,
  select,
  className,
  content,
  vertical = false,
}: {
  /** Base for the tab and panel ids (from useId). */
  id: string;
  label: string;
  tabs: readonly T[];
  selected: NoInfer<T>;
  select(tab: NoInfer<T>): void;
  className?: string;
  /** What each tab shows, when it is more than its name. */
  content?(tab: NoInfer<T>): ReactNode;
  /** A column of tabs: ↑ and ↓ move between them (aria-orientation="vertical"). */
  vertical?: boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={list}
      role="tablist"
      aria-label={label}
      aria-orientation={vertical ? 'vertical' : undefined}
      className={className}
      onKeyDown={(event) => {
        const to = tabFromKey(event.key, tabs.indexOf(selected), tabs.length, vertical);
        if (to === null || event.altKey || event.metaKey || event.ctrlKey) return;
        event.preventDefault();
        select(tabs[to]);
        list.current?.querySelector<HTMLElement>('#' + CSS.escape(tabId(id, tabs[to])))?.focus();
      }}
    >
      {tabs.map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          id={tabId(id, tab)}
          aria-selected={tab === selected}
          aria-controls={tab === selected ? panelId(id, tab) : undefined}
          tabIndex={tab === selected ? 0 : -1}
          onClick={() => select(tab)}
        >
          {content ? content(tab) : tab}
        </button>
      ))}
    </div>
  );
}

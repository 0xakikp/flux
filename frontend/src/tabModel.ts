// Ids and keys for Tabs.tsx, apart from the component so fast refresh keeps working.
const slug = (tab: string) => tab.toLowerCase().replace(/[^a-z0-9]+/g, '-');
export const tabId = (base: string, tab: string) => base + '-tab-' + slug(tab);
export const panelId = (base: string, tab: string) => base + '-panel-' + slug(tab);

/** Props for the element that shows `tab`'s content. `base` is the TabList's `id`. */
export function tabPanel(base: string, tab: string) {
  return { role: 'tabpanel', id: panelId(base, tab), 'aria-labelledby': tabId(base, tab) } as const;
}

/**
 * The tab `key` asks for, moving from `at` in a list of `count` tabs, or null for other keys. A
 * vertical list (aria-orientation="vertical") moves with ↑ and ↓ instead of ← and →.
 */
export function tabFromKey(key: string, at: number, count: number, vertical = false) {
  const [next, previous] = vertical ? ['ArrowDown', 'ArrowUp'] : ['ArrowRight', 'ArrowLeft'];
  const to =
    key === next ? at + 1 : key === previous ? at - 1 : key === 'Home' ? 0 : key === 'End' ? count - 1 : null;
  return to === null ? null : (to + count) % count;
}

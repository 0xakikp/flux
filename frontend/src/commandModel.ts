// FLUX Command apart from React: what a query finds, in which order, gathered under which group
// headers, and the keyboard shortcut each entry shows. Pure, so the Node tests load it
// (test/command-model.test.ts). The entries themselves are built in commands.tsx.
import { matcher } from './match.ts';
import { menuAccelerators } from './menuModel.ts';

/** What the ranking needs to know about an entry. */
export interface Entry {
  id: string;
  group: string;
  label: string;
  /** Extra words that should find the entry. */
  keywords?: string;
  /** Its place in the group when scores tie (lower first). */
  order: number;
  /**
   * A score found by the entry's own search (transfers, settings) on the matcher's scale (3 a
   * prefix, 2 a word start, 1 anywhere, 0.5 every word). Replaces the label match.
   */
  score?: number;
}

/**
 * Groups in their order when nothing is typed, and when scores tie: what is about the current
 * context first (the selection, or the workspace's own group), then actions, places, transfers,
 * settings and appearance.
 */
export const groupOrder = ['Selection', 'Media Studio', 'Actions', 'Go to', 'Transfers', 'Settings', 'Appearance'] as const;

/** How many entries a group shows before "Show all"; Selection and Transfers carry more weight. */
export const groupCaps: Record<string, number> = { Selection: 6, 'Media Studio': 5, Transfers: 6 };
export const defaultCap = 5;
/** Inside a scope the group is shown whole, up to this many entries (a long queue stays fast). */
export const scopeCap = 200;

export interface Section<T> {
  name: string;
  items: T[];
  /** Every entry the group found; more than `items.length` when the group is capped. */
  total: number;
}

export interface ArrangeOptions {
  /** Show only this group, whole (the "Transfers ›" scope). */
  scope?: string;
  /** Show every group whole (the shortcuts list). */
  whole?: boolean;
  /** Groups that lead, in this order: the workspace's own ("Settings" in Settings). */
  lead?: readonly string[];
}

/** The score an entry gets for `query`: its own, or the label's, with keywords and group at half. */
export function scoreOf(entry: Entry, score: (text: string) => number) {
  if (entry.score !== undefined) return entry.score;
  return Math.max(score(entry.label), score((entry.keywords ?? '') + ' ' + entry.group) / 2);
}

/**
 * The entries `query` finds, as groups. Within a group the best match comes first and ties keep
 * the group's own order. With a query, the group holding the best match comes first, so Enter on
 * the first row runs the best match; ties keep `groupOrder`. Each group shows up to its cap.
 */
export function arrange<T extends Entry>(entries: readonly T[], query: string, options: ArrangeOptions = {}): Section<T>[] {
  const { scope, whole = false, lead = [] } = options;
  const q = query.trim();
  const score = matcher(q);
  const order = [...lead, ...groupOrder.filter((g) => !lead.includes(g))];
  const place = (group: string) => {
    const at = order.indexOf(group);
    return at < 0 ? order.length : at;
  };
  const found = new Map<string, { entry: T; score: number }[]>();
  for (const entry of entries) {
    if (scope && entry.group !== scope) continue;
    const s = scoreOf(entry, score);
    if (!(s > 0)) continue;
    const list = found.get(entry.group);
    if (list) list.push({ entry, score: s });
    else found.set(entry.group, [{ entry, score: s }]);
  }
  const groups = [...found].map(([name, list]) => {
    list.sort((a, b) => b.score - a.score || a.entry.order - b.entry.order);
    return { name, list, best: list[0].score };
  });
  groups.sort((a, b) => (q ? b.best - a.best : 0) || place(a.name) - place(b.name));
  return groups.map(({ name, list }) => {
    const cap = scope || whole ? scopeCap : (groupCaps[name] ?? defaultCap);
    return { name, items: list.slice(0, cap).map((r) => r.entry), total: list.length };
  });
}

/** The words for "Show all 12 …" under a capped group. */
export function moreLabel(group: string, total: number) {
  const noun: Record<string, string> = {
    Selection: 'actions',
    'Media Studio': 'media files',
    Transfers: 'transfers',
    Settings: 'settings',
    'Go to': 'places',
    Appearance: 'appearance options',
    Actions: 'actions',
  };
  return 'Show all ' + total + ' ' + (noun[group] ?? 'results');
}

/** A row in the flat list the keys move through: an entry, or the "Show all" row after a group. */
export type Row<T> = { kind: 'entry'; entry: T; group: string } | { kind: 'more'; group: string; total: number; id: string };

/** The sections as the rows the keyboard moves through, with each "Show all" row in its place. */
export function rowsOf<T extends Entry>(sections: readonly Section<T>[]): Row<T>[] {
  const rows: Row<T>[] = [];
  for (const section of sections) {
    for (const entry of section.items) rows.push({ kind: 'entry', entry, group: section.name });
    if (section.total > section.items.length)
      rows.push({ kind: 'more', group: section.name, total: section.total, id: 'more:' + section.name });
  }
  return rows;
}

/**
 * Where a key moves the current row (index into `count` rows): ↑ and ↓ wrap, PageUp and PageDown
 * move by `page` and stop at the ends, Home and End go to the ends. Undefined for other keys.
 */
export function moveIndex(key: string, index: number, count: number, page = 8): number | undefined {
  if (!count) return undefined;
  const at = Math.min(Math.max(index, 0), count - 1);
  if (key === 'ArrowDown') return (at + 1) % count;
  if (key === 'ArrowUp') return (at - 1 + count) % count;
  if (key === 'PageDown') return Math.min(count - 1, at + page);
  if (key === 'PageUp') return Math.max(0, at - page);
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return undefined;
}

/** The first row of the next (or previous) group from `index`, for Tab and Shift+Tab. */
export function groupStep<T>(rows: readonly Row<T>[], index: number, back: boolean): number | undefined {
  if (!rows.length) return undefined;
  const starts = rows.flatMap((row, i) => (i === 0 || rows[i - 1].group !== row.group ? [i] : []));
  const current = starts.filter((s) => s <= index).at(-1) ?? 0;
  const at = starts.indexOf(current);
  return starts[(at + (back ? -1 : 1) + starts.length) % starts.length];
}

/**
 * What Escape does, in order: clear the query, then step out of a scope, then close.
 * Backspace in an empty field leaves a scope.
 */
export function escapeStep(query: string, scope: string | undefined): 'clear' | 'leave' | 'close' {
  if (query) return 'clear';
  if (scope) return 'leave';
  return 'close';
}

// ── Keyboard shortcuts: one source, the menu bar's accelerators ──

export interface KeyEnv {
  mac: boolean;
  /** The macOS app, whose menu bar carries the accelerators. */
  menuBar: boolean;
  /** The desktop app (Open and Show in Finder need it). */
  desktop: boolean;
}

/**
 * Accelerators the window handles itself (App.tsx), so they work without a menu bar: everywhere,
 * or only in the desktop app. The others (Show in Finder) work through the macOS menu bar alone.
 */
export const windowShortcuts: Record<string, 'everywhere' | 'desktop'> = {
  command: 'everywhere',
  search: 'everywhere',
  new: 'everywhere',
  settings: 'everywhere',
  'go-downloads': 'everywhere',
  'go-studio': 'everywhere',
  'select-all': 'everywhere',
  open: 'desktop',
};

/** "⌥⌘R" on a Mac, "Ctrl+Alt+R" elsewhere, from a Tauri accelerator such as "Alt+CmdOrCtrl+R". */
export function formatKeys(accelerator: string, mac: boolean) {
  const parts = accelerator.split('+');
  const key = parts.pop() ?? '';
  const mods = new Set(parts.map((p) => (p === 'CmdOrCtrl' ? (mac ? 'Cmd' : 'Ctrl') : p)));
  if (mac) {
    const symbols: [string, string][] = [['Ctrl', '⌃'], ['Alt', '⌥'], ['Shift', '⇧'], ['Cmd', '⌘']];
    return symbols.filter(([m]) => mods.has(m)).map(([, s]) => s).join('') + key;
  }
  return [...['Ctrl', 'Alt', 'Shift'].filter((m) => mods.has(m)), key].join('+');
}

/** The shortcut FLUX Command shows for a menu item id, only where pressing it works. */
export function shortcutOf(id: string, env: KeyEnv): string | undefined {
  const accelerator = menuAccelerators[id];
  if (!accelerator) return undefined;
  const where = windowShortcuts[id];
  const works = env.menuBar || where === 'everywhere' || (where === 'desktop' && env.desktop);
  return works ? formatKeys(accelerator, env.mac) : undefined;
}

export interface ShortcutRow {
  id: string;
  section: 'FLUX' | 'Queue' | 'FLUX Command';
  label: string;
  keys: string;
  /** A FLUX Command entry Enter runs from the shortcuts list. */
  command?: string;
}

/** What each menu shortcut does, in the words of the shortcuts list. */
const shortcutNames: Record<string, string> = {
  command: 'Open or close FLUX Command',
  new: 'New download',
  search: 'Search transfers',
  settings: 'Settings',
  'go-downloads': 'Downloads',
  'go-studio': 'Media Studio',
  open: 'Open the current finished file',
  reveal: 'Show the current file in Finder',
  'select-all': 'Select every listed transfer',
};
/** Menu ids FLUX Command can run from the shortcuts list (the others act on the queue's focus). */
const runnable = new Set(['new', 'search', 'settings', 'go-downloads', 'go-studio']);

/**
 * The shortcuts list inside FLUX Command (type ?): the menu bar's accelerators that work here,
 * then the queue's keys (App.tsx's queue handler), then FLUX Command's own.
 */
export function shortcutRows(env: KeyEnv): ShortcutRow[] {
  const cmd = env.mac ? '⌘' : 'Ctrl+';
  const del = env.mac ? '⌫' : 'Backspace';
  const rows: ShortcutRow[] = [];
  for (const id of Object.keys(shortcutNames)) {
    const keys = shortcutOf(id, env);
    if (keys) rows.push({ id: 'keys-' + id, section: 'FLUX', label: shortcutNames[id], keys, command: runnable.has(id) ? id : undefined });
  }
  const queue: [string, string][] = [
    ['Move to the next or previous transfer', '↑ ↓'],
    ['Extend the selection', '⇧↑ ⇧↓'],
    ['Pause, resume or retry the focused transfer', 'Space'],
    ['Remove the selected transfers', del],
    ['Remove the focused transfer', cmd + del],
    ['Close the inspector, or finish selecting', 'Esc'],
  ];
  const command: [string, string][] = [
    ['Move through results', '↑ ↓'],
    ['Move a page, or to the first or last result', 'PgUp PgDn Home End'],
    ['Jump to the next or previous group', 'Tab ⇧Tab'],
    ['Run the current result', '↵'],
    ['Run its second action (open the file, pause or resume)', env.mac ? '⌘↵' : 'Ctrl+↵'],
    ['Clear, step out of a scope, then close', 'Esc'],
    ['Leave a scope when the field is empty', del],
    ['Show these shortcuts', '?'],
  ];
  queue.forEach(([label, keys], i) => rows.push({ id: 'keys-queue-' + i, section: 'Queue', label, keys }));
  command.forEach(([label, keys], i) => rows.push({ id: 'keys-command-' + i, section: 'FLUX Command', label, keys }));
  return rows;
}

/** Whether what was typed is one or more links (web, magnet or .torrent), for "Add as a download". */
export function linksIn(query: string, read: (text: string) => { kind: string }[]): number {
  const words = query.trim();
  if (!words || !/^(https?:|magnet:)/i.test(words)) return 0;
  const links = read(words);
  return links.length && links.every((l) => l.kind !== 'invalid') ? links.length : 0;
}

// ── Transfers: found by name, address and status ──

export interface TransferFacts {
  filename: string;
  url: string;
  /** Its status in words, as the queue shows it ("Paused", "Waiting for network"). */
  status: string;
}

/**
 * How well a transfer matches: its name counts in full, its status (so "failed" lists failures)
 * a little less, its address at half. An empty query finds nothing; the caller decides what an
 * empty query shows.
 */
export function transferScore(job: TransferFacts, score: (text: string) => number) {
  return Math.max(score(job.filename), score(job.status) * 0.9, score(job.url) * 0.5);
}

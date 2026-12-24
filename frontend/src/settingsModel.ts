// The Settings page's sections, shared with FLUX Command so it can open each one.
// With the extension, so the Node tests can load this file without a bundler.
import { matcher } from './match.ts';

export const settingsSections = ['Transfers', 'Speed', 'Privacy', 'Browser', 'Appearance'] as const;
export type SettingsSection = (typeof settingsSections)[number];
/** Sections whose every row comes from the engine; they wait for it to connect. */
export const engineSections: readonly SettingsSection[] = ['Transfers', 'Speed', 'Privacy'];

/** Search words for each section in FLUX Command. */
export const sectionKeywords: Record<SettingsSection, string> = {
  Transfers:
    'download folder simultaneous concurrent parallel queue retries retry extractor yt-dlp update network offline outage connection wait resume launch startup restart',
  Speed: 'speed limit bandwidth upload throttle throughput connections',
  Privacy: 'tor proxy socks anonymous route',
  Browser: 'extension capture chrome brave edge pair connected',
  Appearance: 'theme dark light density rows layout',
};

/**
 * How long a transfer may wait for a lost network, as the Transfers section offers it (minutes;
 * 0 is off). Only the values within the engine's range, plus the current one if a variable set
 * something else, so the list always shows what applies.
 */
export function networkWaitChoices(current: number, range: readonly [number, number] = [0, 1440]) {
  const choices = [0, 5, 10, 15, 30, 60, 120, 240, 480, 1440].filter((n) => n >= range[0] && n <= range[1]);
  if (!choices.includes(current)) choices.push(current);
  return choices.sort((a, b) => a - b);
}

/** "Off", "45 seconds", "30 minutes", "1 hour", "2 hours" (from minutes). */
export function minutesLabel(minutes: number) {
  if (!(minutes > 0)) return 'Off';
  if (minutes < 1) {
    const seconds = Math.round(minutes * 60);
    return seconds + (seconds === 1 ? ' second' : ' seconds');
  }
  if (minutes < 60 || minutes % 60) return minutes + (minutes === 1 ? ' minute' : ' minutes');
  const hours = minutes / 60;
  return hours + (hours === 1 ? ' hour' : ' hours');
}

// ── Direction D (design review): Settings with groups, explanations that fold, and search. ──

/** What D's Settings needs to know about a row to group, search and explain it. */
export interface SettingText {
  id: string;
  section: SettingsSection;
  /** The group the row sits in within its section (D shows the groups under small labels). */
  group: string;
  label: string;
  note?: string;
  /** Extra words that should find this row. */
  keywords?: string;
}

/** One line per section, under its title in D. */
export const sectionSummaries: Record<SettingsSection, string> = {
  Transfers: 'Where files go, how many run at once, and what happens when the network drops.',
  Speed: 'Limits for web downloads and torrent uploads, and how many connections a transfer opens.',
  Privacy: 'Tor for file and video downloads. Torrents always connect to their peers directly.',
  Browser: 'FLUX Capture sends links and videos from Brave, Chrome or Edge to this queue.',
  Appearance: 'Theme, density and layout. These are kept on this device, not in the engine.',
};

/** Rows in their section's order, gathered under their groups in the order the groups first appear. */
export function groupRows<T extends Pick<SettingText, 'group'>>(rows: readonly T[]) {
  const groups: { name: string; rows: T[] }[] = [];
  for (const row of rows) {
    const last = groups.find((g) => g.name === row.group);
    if (last) last.rows.push(row);
    else groups.push({ name: row.group, rows: [row] });
  }
  return groups;
}

/**
 * Rows that match what was typed in Settings search, best first: a match in the name outranks
 * one in the group or the section, which outranks one only in the explanation or the keywords.
 * Ties keep the page's order. An empty query finds nothing (the page shows its sections instead).
 */
export function searchSettings<T extends SettingText>(rows: readonly T[], query: string) {
  if (!query.trim()) return [];
  const match = matcher(query);
  return rows
    .map((row, order) => ({
      row,
      order,
      rank: Math.max(
        match(row.label) * 3,
        match(row.group + ' ' + row.section) * 2,
        match((row.note ?? '') + ' ' + (row.keywords ?? '') + ' ' + sectionKeywords[row.section]),
      ),
    }))
    .filter((r) => r.rank > 0)
    .sort((a, b) => b.rank - a.rank || a.order - b.order)
    .map((r) => r.row);
}

/**
 * An explanation as its first sentence and the rest, so a long one can fold under "More". Short
 * notes (up to `fold` characters) and single sentences stay whole.
 */
export function splitNote(note: string, fold = 200): [string, string] {
  if (note.length <= fold) return [note, ''];
  const end = /[.!?](?=\s+[A-Z])/.exec(note);
  if (!end) return [note, ''];
  return [note.slice(0, end.index + 1), note.slice(end.index + 1).trim()];
}

/** `text` around the first place `query` appears in it (ignoring case), to mark the match. */
export function highlight(text: string, query: string): [string, string, string] {
  const q = query.trim();
  const at = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (at < 0) return [text, '', ''];
  return [text.slice(0, at), text.slice(at, at + q.length), text.slice(at + q.length)];
}

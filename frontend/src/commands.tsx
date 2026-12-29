// The entries of FLUX Command (⌘K). Every entry calls the same functions the toolbar, menus,
// context menu and dialogs use, so FLUX Command never does anything they cannot. Ranking,
// grouping and shortcuts are in commandModel.ts; the transfer actions' rules in transferActions.ts.
import {
  Activity,
  ArrowUpToLine,
  ChartColumn,
  CircleAlert,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FolderDown,
  FolderOpen,
  Gauge,
  Info,
  Keyboard,
  Link,
  Link2,
  ListChecks,
  ListFilter,
  ListTree,
  Monitor,
  Moon,
  PanelBottom,
  PanelLeft,
  PanelLeftClose,
  PanelRight,
  PanelsTopLeft,
  Pause,
  Play,
  Plus,
  Puzzle,
  RotateCw,
  Rows3,
  ScrollText,
  Search,
  Settings2,
  SlidersHorizontal,
  Sun,
  SunMoon,
  Trash2,
} from 'lucide-react';
import { isMacDesktop } from './api';
import type { Command } from './CommandPalette';
import { linksIn, shortcutOf, shortcutRows, transferScore, type KeyEnv } from './commandModel';
import { kind, remaining, size, speed, statusLabel, type Job } from './downloads';
import { FileIcon } from './FilePreview';
import { densities, densityOf, inspectorDocks, type Density, type InspectorDock, type Layout, type Presentation } from './layout-model';
import { matcher } from './match';
import { readLinks } from './newDownloadModel';
import { transferAction, type TransferAction } from './queueSelection';
import type { SettingRow, SettingsProps } from './settingRows';
import { searchSettings, sectionKeywords, settingsSections, type SettingsSection } from './settingsModel';
import { themes, type Theme } from './theme';
import { actionLabel, commandOrder, type Choice, type ChoiceId } from './actionModel';
import { jobActions, jobChoices, platform } from './transferActions';

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
/** ⌘N on a Mac, Ctrl N elsewhere: for hints written by hand (the toolbar's titles). */
export const keys = (combo: string) => (mac ? '⌘' + combo : 'Ctrl ' + combo);

export interface CommandContext {
  jobs: Job[];
  workspace: 'Downloads' | 'Media Studio' | 'Settings';
  theme: Theme;
  layout: Layout;
  views: string[];
  viewCounts: Record<string, number>;
  /** The desktop app: files can be opened and shown in their folder. */
  desktop: boolean;
  /** The transfer FLUX Command's Selection acts on (the current one, or one of the selected). */
  current?: Job;
  /** The selection `current` belongs to (several when several are selected), else [current]. */
  targets: Job[];
  /** A request for `current`, or a bulk action, is still running: its Pause, Resume and Retry wait. */
  busy?: boolean;
  /** The sidebar as shown in Downloads. */
  sidebar: 'open' | 'rail' | 'hidden';
  /** What Settings needs, so FLUX Command can find a single setting (settingRows.tsx). */
  settings: SettingsProps;
  newDownload(): void;
  /** New download with these links in its field, not yet added. */
  addLinks(text: string): void;
  open(dialog: 'layout' | 'extension' | 'about'): void;
  openSettings(section?: SettingsSection): void;
  goDownloads(): void;
  goStudio(job?: Job): void;
  /** Media Studio's "Shorts & Reels": New download for a short video link. */
  shortLink(): void;
  focusSearch(): void;
  showView(view: string): void;
  setTheme(theme: Theme): void;
  change(patch: Partial<Layout>): void;
  toggleSidebar(): void;
  hideSidebar(): void;
  pauseAll(): void;
  resumeAll(): void;
  retry(jobs: Job[]): void;
  selectTransfers(): void;
  showTransfer(job: Job): void;
  act(job: Job, verb: TransferAction): void;
  openFile(job: Job): void;
  reveal(job: Job): void;
  /** Runs a transfer action exactly as the context menu does. */
  runChoice(job: Job, choice: Choice<Job>): void;
}

/** The scope FLUX Command opens for "Keyboard shortcuts" (or when ? is typed). */
export const shortcutsScope = 'Keyboard shortcuts';

const keyEnv = (ctx: CommandContext): KeyEnv => ({ mac, menuBar: isMacDesktop, desktop: ctx.desktop });
const themeIcon: Record<Theme, typeof Sun> = { system: SunMoon, obsidian: Moon, graphite: Monitor, light: Sun };
const choiceIcon: Record<ChoiceId, typeof Sun> = {
  open: ExternalLink,
  reveal: FolderOpen,
  activity: Activity,
  details: FileText,
  review: SlidersHorizontal,
  studio: Clapperboard,
  limits: Gauge,
  again: Download,
  next: ArrowUpToLine,
  pause: Pause,
  resume: Play,
  retry: RotateCw,
  'copy-link': Link,
  'copy-path': Copy,
  'copy-error': CircleAlert,
  'copy-log': ScrollText,
  remove: Trash2,
};
const choiceWords: Partial<Record<ChoiceId, string>> = {
  open: 'launch file',
  reveal: 'finder folder explorer locate',
  again: 'redownload repeat',
  next: 'priority first front',
  pause: 'stop',
  resume: 'start continue',
  retry: 'again failed',
  'copy-link': 'url address clipboard',
  remove: 'delete trash',
  limits: 'speed upload seed',
  review: 'quality format',
};
const dockName: Record<InspectorDock, string> = { right: 'on the right', bottom: 'at the bottom', collapsed: 'as one line' };
const dockIcon: Record<InspectorDock, typeof Sun> = { right: PanelRight, bottom: PanelBottom, collapsed: PanelBottom };

/** What the queue-wide actions would act on. FLUX Command and the menu bar offer only these. */
export function queueActions(jobs: Job[]) {
  let pausable = false;
  let resumable = false;
  const failed: Job[] = [];
  for (const job of jobs) {
    const verb = transferAction(job);
    if (verb === 'pause') pausable = true;
    else if (verb === 'retry') failed.push(job);
    if (job.status === 'paused') resumable = true;
  }
  return { pausable, resumable, failed };
}

const icon = (Icon: typeof Sun) => <Icon size={16} />;

/** The actions for the current transfer or the selection, in FLUX Command's order. */
function selectionCommands(ctx: CommandContext): Command[] {
  const { current } = ctx;
  if (!current || ctx.workspace !== 'Downloads') return [];
  // The row menu's choices (actionModel.ts), those that can run now.
  const choices = jobChoices(current, ctx.targets, ctx.busy).filter((choice) => choice.enabled);
  return choices.map((choice) => ({
    id: 'selection-' + choice.id,
    group: 'Selection',
    label: choice.label,
    keywords: choiceWords[choice.id],
    order: commandOrder.indexOf(choice.id),
    icon: icon(choiceIcon[choice.id]),
    // Open and Show in Finder have the menu bar's keys; the queue's own keys (Space, ⌘⌫) need a
    // focused row, so they are listed under Keyboard shortcuts instead.
    keys: choice.id === 'open' || choice.id === 'reveal' ? choice.shortcut : undefined,
    danger: choice.danger,
    run: () => ctx.runChoice(current, choice),
  }));
}

/** Media Studio's own entries: finished audio and video to open there, and a short video link. */
function studioCommands(ctx: CommandContext): Command[] {
  if (ctx.workspace !== 'Media Studio') return [];
  const media = ctx.jobs
    .filter((job) => job.status === 'completed' && ['Audio', 'Videos'].includes(kind(job)))
    .sort((a, b) => Date.parse(b.completedAt ?? b.createdAt) - Date.parse(a.completedAt ?? a.createdAt));
  return [
    ...media.map((job, i) => ({
      id: 'studio-' + job.id,
      group: 'Media Studio',
      label: job.filename,
      keywords: 'open edit convert cut trim reframe',
      order: i + 1,
      detail: kind(job) === 'Audio' ? 'Audio · ' + size(job.size) : 'Video · ' + size(job.size),
      icon: <FileIcon job={job} />,
      verb: actionLabel('studio', platform),
      run: () => ctx.goStudio(job),
    })),
    {
      id: 'studio-short',
      group: 'Media Studio',
      label: 'Download a short video…',
      keywords: 'shorts reels tiktok link clip',
      order: 0,
      icon: icon(Link2),
      run: ctx.shortLink,
    },
  ];
}

/** Everything FLUX Command offers whatever is typed; the macOS menu bar runs these by id. */
export function buildCommands(ctx: CommandContext): Command[] {
  const { jobs, layout } = ctx;
  const env = keyEnv(ctx);
  const { pausable, resumable, failed } = queueActions(jobs);
  const list: Command[] = [...selectionCommands(ctx), ...studioCommands(ctx)];
  let n = 0;
  const add = (command: Omit<Command, 'order'>) => list.push({ ...command, order: n++ });

  // Actions
  add({ id: 'new', group: 'Actions', label: 'New download', keys: shortcutOf('new', env), keywords: 'add link url magnet torrent paste', icon: icon(Plus), run: ctx.newDownload });
  if (pausable) add({ id: 'pause-all', group: 'Actions', label: 'Pause all', keywords: 'stop queue', icon: icon(Pause), run: ctx.pauseAll });
  if (resumable) add({ id: 'resume-all', group: 'Actions', label: 'Resume all', keywords: 'start continue queue', icon: icon(Play), run: ctx.resumeAll });
  if (failed.length)
    add({ id: 'retry-failed', group: 'Actions', label: 'Retry failed', hint: String(failed.length), keywords: 'errors again', icon: icon(RotateCw), run: () => ctx.retry(failed) });
  if (jobs.length) add({ id: 'select', group: 'Actions', label: 'Select transfers', keywords: 'multiple bulk', icon: icon(ListChecks), run: ctx.selectTransfers });
  add({ id: 'search', group: 'Actions', label: 'Search transfers', keys: shortcutOf('search', env), keywords: 'find filter', icon: icon(Search), run: ctx.focusSearch });

  // Go to: workspaces, views, dialogs
  add({ id: 'go-downloads', group: 'Go to', label: 'Downloads', keys: shortcutOf('go-downloads', env), keywords: 'queue workspace', icon: icon(FolderDown), checked: ctx.workspace === 'Downloads', run: ctx.goDownloads });
  add({ id: 'go-studio', group: 'Go to', label: 'Media Studio', keys: shortcutOf('go-studio', env), keywords: 'convert cut trim reframe video audio workspace', icon: icon(Clapperboard), checked: ctx.workspace === 'Media Studio', run: () => ctx.goStudio() });
  add({ id: 'settings', group: 'Go to', label: 'Settings', keys: shortcutOf('settings', env), keywords: 'preferences options engine', icon: icon(Settings2), checked: ctx.workspace === 'Settings', run: () => ctx.openSettings() });
  for (const view of ctx.views)
    add({
      id: 'view-' + view,
      group: 'Go to',
      label: view,
      hint: String(ctx.viewCounts[view] ?? 0),
      keywords: 'view filter status transfers',
      icon: icon(ListFilter),
      run: () => ctx.showView(view),
    });
  add({ id: 'layout', group: 'Go to', label: 'Appearance and layout…', keywords: 'columns density theme rows font', icon: icon(PanelsTopLeft), run: () => ctx.open('layout') });
  add({ id: 'extension', group: 'Go to', label: 'Browser extension…', keywords: 'capture chrome brave edge pair connect', icon: icon(Puzzle), run: () => ctx.open('extension') });
  add({ id: 'about', group: 'Go to', label: 'About FLUX', keywords: 'version', icon: icon(Info), run: () => ctx.open('about') });

  // Settings: its sections (single settings are found by what is typed, see findSettings)
  for (const section of settingsSections)
    add({
      id: 'settings-' + section.toLowerCase(),
      group: 'Settings',
      label: section,
      keywords: 'settings ' + section.toLowerCase() + ' ' + sectionKeywords[section],
      icon: icon(Settings2),
      checked: ctx.workspace === 'Settings' && ctx.settings.section === section,
      run: () => ctx.openSettings(section),
    });

  // Appearance
  for (const t of themes)
    add({ id: 'theme-' + t.id, group: 'Appearance', label: 'Theme: ' + t.name, keywords: t.note + ' dark light color', icon: icon(themeIcon[t.id]), checked: ctx.theme === t.id, run: () => ctx.setTheme(t.id) });
  // Flow and Table show the same transfers; the choice is kept with the layout.
  const present = (presentation: Presentation) => () => {
    ctx.change({ presentation });
    ctx.goDownloads();
  };
  add({ id: 'presentation-flow', group: 'Appearance', label: 'Presentation: Flow', keywords: 'view grouped groups list', icon: icon(ListTree), checked: layout.presentation === 'flow', run: present('flow') });
  add({ id: 'presentation-table', group: 'Appearance', label: 'Presentation: Table', keywords: 'view columns sortable rows list', icon: icon(Rows3), checked: layout.presentation === 'table', run: present('table') });
  add({ id: 'pane', group: 'Appearance', label: layout.paneOpen ? 'Hide inspector' : 'Show inspector', keywords: 'activity details pane log', icon: icon(PanelBottom), run: () => ctx.change({ paneOpen: !layout.paneOpen }) });
  for (const dock of inspectorDocks)
    add({
      id: 'dock-' + dock,
      group: 'Appearance',
      label: 'Inspector ' + dockName[dock],
      keywords: 'inspector dock pane place position ' + dock,
      icon: icon(dockIcon[dock]),
      checked: layout.inspectorDock === dock,
      // Choosing where the inspector sits shows it there.
      run: () => {
        ctx.change({ inspectorDock: dock, paneOpen: true });
        ctx.goDownloads();
      },
    });
  add({ id: 'graphs', group: 'Appearance', label: layout.graphsOpen ? 'Hide graphs' : 'Show graphs', keywords: 'pulse charts speed history monitor', icon: icon(ChartColumn), run: () => ctx.change({ graphsOpen: !layout.graphsOpen }) });
  if (ctx.workspace === 'Downloads') {
    // The title bar's sidebar button and the sidebar's Hide, as they read now.
    if (ctx.sidebar !== 'hidden')
      add({ id: 'sidebar-toggle', group: 'Appearance', label: ctx.sidebar === 'open' ? 'Collapse sidebar' : 'Expand sidebar', keywords: 'sidebar rail narrow views', icon: icon(ctx.sidebar === 'open' ? PanelLeftClose : PanelLeft), run: ctx.toggleSidebar });
    if (ctx.sidebar !== 'hidden')
      add({ id: 'sidebar-hide', group: 'Appearance', label: 'Hide sidebar', keywords: 'sidebar away', icon: icon(PanelLeftClose), run: ctx.hideSidebar });
    else add({ id: 'sidebar-toggle', group: 'Appearance', label: 'Show sidebar', keywords: 'sidebar views', icon: icon(PanelLeft), run: ctx.toggleSidebar });
  }
  const density = densityOf(layout);
  for (const name of Object.keys(densities) as Density[])
    add({
      id: 'density-' + name,
      group: 'Appearance',
      label: 'Density: ' + name[0].toUpperCase() + name.slice(1),
      keywords: 'rows height compact spacing',
      icon: icon(Rows3),
      checked: density === name,
      run: () => ctx.change({ ...densities[name] }),
    });
  add({ id: 'shortcuts', group: 'Go to', label: 'Keyboard shortcuts', keys: '?', keywords: 'keys help hotkeys', icon: icon(Keyboard), enter: shortcutsScope });
  return list;
}

/** A transfer's live line, from the engine's figures: "Downloading · 42% · 3.1 MB/s · 1m 05s". */
export function transferLine(job: Job) {
  const parts = [statusLabel(job)];
  if (job.status === 'downloading' || job.status === 'paused' || job.status === 'converting') {
    if (job.progress > 0) parts.push(Math.floor(job.progress) + '%');
  }
  if (job.status === 'downloading' && job.speed > 0) parts.push(speed(job.speed));
  if (job.status === 'seeding' && job.uploadSpeed) parts.push('↑ ' + speed(job.uploadSpeed));
  const left = remaining(job);
  if (left) parts.push(left);
  if (job.status === 'completed' && job.size) parts.push(size(job.size));
  return parts.join(' · ');
}

/**
 * Transfers by name, address or status, best first. With nothing typed: those in motion, or
 * every transfer inside the Transfers scope. ↵ shows one in the queue with its inspector; ⌘↵
 * opens its file, or pauses, resumes or retries it.
 */
export function findTransfers(ctx: CommandContext, query: string, scoped = false): Command[] {
  const q = query.trim();
  const score = matcher(q);
  const found: Command[] = [];
  ctx.jobs.forEach((job, order) => {
    const moving = job.status === 'downloading' || job.status === 'converting' || job.waiting === 'network';
    const s = q ? transferScore({ filename: job.filename, url: job.url, status: statusLabel(job) }, score) : scoped || moving ? 1 : 0;
    if (!(s > 0)) return;
    // ⌘↵: Open, else the state change, else Show in Finder; the rules and labels are the rows'.
    const own = jobActions(job);
    const verb = transferAction(job);
    found.push({
      id: 'job-' + job.id,
      group: 'Transfers',
      label: job.filename,
      order,
      score: s,
      detail: transferLine(job),
      status: job.status,
      progress: ['downloading', 'paused', 'converting'].includes(job.status) && job.progress > 0 ? job.progress : undefined,
      icon: <FileIcon job={job} />,
      verb: 'Show',
      run: () => ctx.showTransfer(job),
      alt: own.includes('open')
        ? { label: actionLabel('open', platform), run: () => ctx.openFile(job) }
        : verb && own.includes(verb)
          ? { label: actionLabel(verb, platform), run: () => ctx.act(job, verb) }
          : own.includes('reveal')
            ? { label: actionLabel('reveal', platform), run: () => ctx.reveal(job) }
            : undefined,
    });
  });
  return found;
}

/** Moves to a setting once Settings shows it: scrolled to, with focus on its control. */
function revealSetting(id: string) {
  let tries = 0;
  const go = () => {
    const row = document.querySelector<HTMLElement>('[data-setting="' + CSS.escape(id) + '"]');
    if (!row) {
      // Engine rows appear once the engine has answered.
      if (tries++ < 30) requestAnimationFrame(go);
      return;
    }
    row.scrollIntoView({ block: 'center' });
    row
      .querySelector<HTMLElement>('.settings-control :is(input, select, button, [role=radio][aria-checked=true]):not(:disabled)')
      ?.focus({ preventScroll: true });
  };
  requestAnimationFrame(go);
}

/** Single settings, found with Settings' own search (searchSettings), each a deep link. */
export function findSettings(ctx: CommandContext, rows: readonly SettingRow[], query: string): Command[] {
  const score = matcher(query);
  return searchSettings(rows, query).map((row, order) => ({
    id: 'setting-' + row.id,
    group: 'Settings',
    label: row.label,
    order,
    // A match in the name counts in full, in its group or section less, in its own explanation or
    // search words at half (as a command's keywords do); one found only through its section's
    // words still shows, after the rest.
    score: Math.max(
      score(row.label),
      score(row.group + ' ' + row.section) * 0.67,
      score((row.note ?? '') + ' ' + (row.keywords ?? '')) / 2,
      0.3,
    ),
    detail: row.section + ' › ' + row.group,
    icon: icon(Settings2),
    verb: 'Go to setting',
    run: () => {
      ctx.openSettings(row.section);
      revealSetting(row.id);
    },
  }));
}

/** A query that is a link (or several): New download with it in the field, not added yet. */
export function linkCommand(ctx: CommandContext, query: string): Command[] {
  const count = linksIn(query, readLinks);
  if (!count) return [];
  const [first] = readLinks(query);
  return [
    {
      id: 'add-link',
      group: 'Actions',
      label: count === 1 ? 'Add as a download' : 'Add ' + count + ' links as downloads',
      order: -1,
      // Above every other match: this is what a pasted link is for.
      score: 4,
      detail: count === 1 ? first.name + (first.host && first.host !== first.name ? ' · ' + first.host : '') : 'Review them in New download',
      icon: icon(Plus),
      verb: 'Review',
      run: () => ctx.addLinks(query.trim()),
    },
  ];
}

/** The shortcuts list (type ?): Enter runs the entries that are FLUX Command entries too. */
export function shortcutCommands(ctx: CommandContext, commands: readonly Command[]): Command[] {
  return shortcutRows(keyEnv(ctx)).map((row, order) => {
    const command = row.command ? commands.find((c) => c.id === row.command) : undefined;
    return {
      id: row.id,
      group: row.section,
      label: row.label,
      order,
      keys: row.keys,
      run: command?.run,
      // Keys for the queue or for FLUX Command itself: a reference, not something to run here.
      note: command ? undefined : row.section === 'Queue' ? 'In the queue' : 'Here',
    };
  });
}


// The entries of FLUX Command (the ⌘K palette). Every entry calls the same functions
// the toolbar, menus and dialogs use, so the palette never does anything they cannot.
import {
  ChartColumn,
  Clapperboard,
  FolderDown,
  Info,
  ListChecks,
  ListFilter,
  ListTree,
  Monitor,
  Moon,
  PanelBottom,
  PanelsTopLeft,
  Pause,
  Play,
  Plus,
  Puzzle,
  RotateCw,
  Rows3,
  Search,
  Settings2,
  Sun,
  SunMoon,
} from 'lucide-react';
import type { Command } from './CommandPalette';
import { matcher } from './match';
import { labels, size, type Job } from './downloads';
import { FileIcon } from './FilePreview';
import { densities, densityOf, type Density } from './layout-model';
import type { Layout, Presentation } from './layout-model';
import { transferAction, type TransferAction } from './queueSelection';
import { themes, type Theme } from './theme';
import { sectionKeywords, settingsSections, type SettingsSection } from './settingsModel';

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const keys = (combo: string) => (mac ? '⌘' + combo : 'Ctrl ' + combo);

export interface CommandContext {
  jobs: Job[];
  workspace: 'Downloads' | 'Media Studio' | 'Settings';
  theme: Theme;
  layout: Layout;
  views: string[];
  viewCounts: Record<string, number>;
  canReveal: boolean;
  newDownload(): void;
  open(dialog: 'layout' | 'extension' | 'about'): void;
  openSettings(section?: SettingsSection): void;
  goDownloads(): void;
  goStudio(): void;
  focusSearch(): void;
  showView(view: string): void;
  setTheme(theme: Theme): void;
  change(patch: Partial<Layout>): void;
  pauseAll(): void;
  resumeAll(): void;
  retry(jobs: Job[]): void;
  selectTransfers(): void;
  showTransfer(job: Job): void;
  act(job: Job, verb: TransferAction): void;
  reveal(job: Job): void;
}

const verbLabel: Record<TransferAction, string> = { pause: 'Pause', resume: 'Resume', retry: 'Retry' };
const themeIcon: Record<Theme, typeof Sun> = { system: SunMoon, obsidian: Moon, graphite: Monitor, light: Sun };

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

export function buildCommands(ctx: CommandContext): Command[] {
  const { jobs, layout } = ctx;
  const { pausable, resumable, failed } = queueActions(jobs);
  const list: Command[] = [
    { id: 'new', group: 'Actions', label: 'New download', hint: keys('N'), keywords: 'add link url magnet torrent paste', icon: <Plus size={15} />, run: ctx.newDownload },
  ];
  if (pausable) list.push({ id: 'pause-all', group: 'Actions', label: 'Pause all', keywords: 'stop queue', icon: <Pause size={15} />, run: ctx.pauseAll });
  if (resumable) list.push({ id: 'resume-all', group: 'Actions', label: 'Resume all', keywords: 'start continue queue', icon: <Play size={15} />, run: ctx.resumeAll });
  if (failed.length)
    list.push({ id: 'retry-failed', group: 'Actions', label: 'Retry failed', hint: String(failed.length), keywords: 'errors again', icon: <RotateCw size={15} />, run: () => ctx.retry(failed) });
  if (jobs.length)
    list.push({ id: 'select', group: 'Actions', label: 'Select transfers', keywords: 'multiple bulk', icon: <ListChecks size={15} />, run: ctx.selectTransfers });
  list.push(
    { id: 'search', group: 'Actions', label: 'Search transfers', hint: keys('F'), keywords: 'find filter', icon: <Search size={15} />, run: ctx.focusSearch },
    { id: 'graphs', group: 'Actions', label: layout.graphsOpen ? 'Hide graphs' : 'Show graphs', keywords: 'pulse charts speed history', icon: <ChartColumn size={15} />, run: () => ctx.change({ graphsOpen: !layout.graphsOpen }) },
    { id: 'pane', group: 'Actions', label: layout.paneOpen ? 'Hide inspector' : 'Show inspector', keywords: 'activity details pane log', icon: <PanelBottom size={15} />, run: () => ctx.change({ paneOpen: !layout.paneOpen }) },
    { id: 'go-downloads', group: 'Go to', label: 'Downloads', hint: keys('1'), keywords: 'queue workspace', icon: <FolderDown size={15} />, checked: ctx.workspace === 'Downloads', run: ctx.goDownloads },
    { id: 'go-studio', group: 'Go to', label: 'Media Studio', hint: keys('2'), keywords: 'convert cut trim reframe video audio workspace', icon: <Clapperboard size={15} />, checked: ctx.workspace === 'Media Studio', run: ctx.goStudio },
    { id: 'settings', group: 'Go to', label: 'Settings', hint: keys(','), keywords: 'preferences options engine', icon: <Settings2 size={15} />, checked: ctx.workspace === 'Settings', run: () => ctx.openSettings() },
    { id: 'layout', group: 'Go to', label: 'Appearance and layout', keywords: 'columns density theme rows font', icon: <PanelsTopLeft size={15} />, run: () => ctx.open('layout') },
    { id: 'extension', group: 'Go to', label: 'Browser extension', keywords: 'capture chrome brave edge pair connect', icon: <Puzzle size={15} />, run: () => ctx.open('extension') },
    { id: 'about', group: 'Go to', label: 'About FLUX', keywords: 'version', icon: <Info size={15} />, run: () => ctx.open('about') },
  );
  for (const section of settingsSections)
    list.push({
      id: 'settings-' + section.toLowerCase(),
      group: 'Settings',
      label: 'Settings: ' + section,
      keywords: sectionKeywords[section],
      icon: <Settings2 size={15} />,
      run: () => ctx.openSettings(section),
    });
  for (const view of ctx.views)
    list.push({
      id: 'view-' + view,
      group: 'Show',
      label: view,
      hint: String(ctx.viewCounts[view] ?? 0),
      keywords: 'view filter status',
      icon: <ListFilter size={15} />,
      run: () => ctx.showView(view),
    });
  for (const t of themes) {
    const Icon = themeIcon[t.id];
    list.push({ id: 'theme-' + t.id, group: 'Appearance', label: 'Theme: ' + t.name, keywords: t.note + ' dark light color', icon: <Icon size={15} />, checked: ctx.theme === t.id, run: () => ctx.setTheme(t.id) });
  }
  // Flow and Table show the same transfers; the choice is kept with the layout.
  const present = (presentation: Presentation) => () => {
    ctx.change({ presentation });
    ctx.goDownloads();
  };
  list.push(
    { id: 'presentation-flow', group: 'Appearance', label: 'Presentation: Flow', keywords: 'view grouped groups list', icon: <ListTree size={15} />, checked: layout.presentation === 'flow', run: present('flow') },
    { id: 'presentation-table', group: 'Appearance', label: 'Presentation: Table', keywords: 'view columns sortable rows list', icon: <Rows3 size={15} />, checked: layout.presentation === 'table', run: present('table') },
  );
  const density = densityOf(layout);
  for (const name of Object.keys(densities) as Density[])
    list.push({
      id: 'density-' + name,
      group: 'Appearance',
      label: 'Density: ' + name[0].toUpperCase() + name.slice(1),
      keywords: 'rows height compact spacing',
      icon: <Rows3 size={15} />,
      checked: density === name,
      run: () => ctx.change({ ...densities[name] }),
    });
  return list;
}

/** Transfers whose name matches, best first; ↵ shows one, ⌘↵ pauses, resumes or retries it. */
export function findTransfers(ctx: CommandContext, query: string, limit = 8): Command[] {
  const score = matcher(query);
  return ctx.jobs
    .map((job) => ({ job, score: score(job.filename) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ job }) => {
      const verb = transferAction(job);
      const reveal = ctx.canReveal && job.status === 'completed' && job.outputPath;
      return {
        id: 'job-' + job.id,
        group: 'Transfers',
        label: job.filename,
        hint: labels[job.status] + (job.size ? ' · ' + size(job.size) : ''),
        icon: <FileIcon job={job} />,
        run: () => ctx.showTransfer(job),
        alt: verb
          ? { label: verbLabel[verb], run: () => ctx.act(job, verb) }
          : reveal
            ? { label: 'Show in folder', run: () => ctx.reveal(job) }
            : undefined,
      };
    });
}

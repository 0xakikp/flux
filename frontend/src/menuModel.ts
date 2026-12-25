// What the macOS menu bar shows: which items apply and which are checked. The items carry FLUX
// Command's ids (desktop/src-tauri/src/menu.rs builds the menu; test/nativeMenu.test.ts keeps the
// two lists equal). Kept free of browser code so the rules can be tested on their own.
import type { Density, Presentation } from './layout-model';
import type { Theme } from './theme';

/** Ids of the items the menu bar sends to the app. */
export const menuItems = [
  'about', 'settings', 'extension', 'new', 'open', 'reveal', 'select-all', 'search', 'command',
  'go-downloads', 'go-studio', 'presentation-flow', 'presentation-table', 'graphs', 'pane', 'layout',
  'pause-all', 'resume-all', 'retry-failed', 'select',
  'theme-system', 'theme-obsidian', 'theme-graphite', 'theme-light',
  'density-compact', 'density-balanced', 'density-relaxed',
];

/**
 * The menu bar's keyboard shortcuts (the accelerators in menu.rs), by item id. FLUX Command shows
 * them beside its entries (commandModel.ts); test/command-model.test.ts keeps the lists equal.
 */
export const menuAccelerators: Record<string, string> = {
  settings: 'CmdOrCtrl+,',
  new: 'CmdOrCtrl+N',
  open: 'CmdOrCtrl+O',
  reveal: 'Alt+CmdOrCtrl+R',
  'select-all': 'CmdOrCtrl+A',
  search: 'CmdOrCtrl+F',
  command: 'CmdOrCtrl+K',
  'go-downloads': 'CmdOrCtrl+1',
  'go-studio': 'CmdOrCtrl+2',
};

export interface MenuFacts {
  /** A dialog is open, so only text editing applies. */
  blocked: boolean;
  workspace: 'Downloads' | 'Media Studio' | 'Settings';
  theme: Theme;
  density: Density | 'custom';
  presentation: Presentation;
  graphs: boolean;
  pane: boolean;
  transfers: number;
  pausable: boolean;
  resumable: boolean;
  failed: number;
  /** The current transfer is a finished file FLUX can open, or show in its folder. */
  open: boolean;
  reveal: boolean;
}

export function menuState(f: MenuFacts) {
  const applies: Record<string, boolean> = {
    open: f.open,
    reveal: f.reveal,
    'pause-all': f.pausable,
    'resume-all': f.resumable,
    'retry-failed': f.failed > 0,
    select: f.transfers > 0,
  };
  const enabled: Record<string, boolean> = {};
  const checked: Record<string, boolean> = {
    'go-downloads': f.workspace === 'Downloads',
    'go-studio': f.workspace === 'Media Studio',
    'presentation-flow': f.presentation === 'flow',
    'presentation-table': f.presentation === 'table',
    graphs: f.graphs,
    pane: f.pane,
  };
  for (const id of menuItems) {
    enabled[id] = id === 'select-all' || (!f.blocked && (applies[id] ?? true));
    if (id.startsWith('theme-')) checked[id] = id === 'theme-' + f.theme;
    else if (id.startsWith('density-')) checked[id] = id === 'density-' + f.density;
  }
  return { enabled, checked };
}

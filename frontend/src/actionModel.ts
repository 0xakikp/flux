// The actions a transfer offers, in one place: which apply, their labels, order, groups, enabled
// state and shortcuts. Flow rows, Table rows, the inspector, the row menu (TransferMenu) and the
// macOS menu bar (desktop/src-tauri/src/menu.rs: Open, Show in Finder) all read this list, so they
// cannot drift apart. Kept free of browser code so it can be tested (test/actionModel.test.ts).
import type { Job } from './downloads';
import { canOpen } from './openable.ts';
import { transferAction } from './queueSelection.ts';

export type ActionId = 'pause' | 'resume' | 'retry' | 'open' | 'reveal' | 'copy-link' | 'again' | 'studio' | 'remove';

/** The order everywhere: state, then the file, then the source, then removal. */
export const actionOrder: readonly ActionId[] = [
  'pause',
  'resume',
  'retry',
  'open',
  'reveal',
  'copy-link',
  'again',
  'studio',
  'remove',
];

/**
 * `primary`: what you do with the transfer or its file (a row's buttons, the inspector's first
 * line); `secondary`: the inspector's quieter line and the menu's middle; `danger`: Remove, last.
 */
export const actionGroup: Record<ActionId, 'primary' | 'secondary' | 'danger'> = {
  pause: 'primary',
  resume: 'primary',
  retry: 'primary',
  open: 'primary',
  reveal: 'primary',
  'copy-link': 'secondary',
  again: 'secondary',
  studio: 'secondary',
  remove: 'danger',
};

export interface Platform {
  /** The desktop app: files can be opened and shown in their folder. */
  desktop: boolean;
  mac: boolean;
}

/** What the rules read from a transfer; `media` is a finished file Media Studio can take (audio, video). */
export type TransferFacts = Pick<Job, 'status' | 'type' | 'url' | 'outputPath'> & { media: boolean };

export function actionLabel(id: ActionId, platform: Platform): string {
  switch (id) {
    case 'pause':
      return 'Pause';
    case 'resume':
      return 'Resume';
    case 'retry':
      return 'Retry';
    case 'open':
      return 'Open';
    case 'reveal':
      return platform.mac ? 'Show in Finder' : 'Show in folder';
    case 'copy-link':
      return 'Copy link';
    case 'again':
      return 'Download again';
    case 'studio':
      return 'Open in Media Studio';
    case 'remove':
      // It asks what to do with the files first.
      return 'Remove…';
  }
}

/** The key that does the same, where one does: Space on a focused row, and the menu bar's keys. */
export function actionShortcut(id: ActionId, platform: Platform): string | undefined {
  if (id === 'pause' || id === 'resume' || id === 'retry') return 'Space';
  if (id === 'open') return platform.desktop ? (platform.mac ? '⌘O' : 'Ctrl+O') : undefined;
  // Only the macOS menu bar has Show in Finder on a key.
  if (id === 'reveal') return platform.desktop && platform.mac ? '⌥⌘R' : undefined;
  if (id === 'remove') return platform.mac ? '⌘⌫' : 'Ctrl+Delete';
}

/** A label with its shortcut, for a button's tooltip. */
export const actionTitle = (id: ActionId, platform: Platform) => {
  const key = actionShortcut(id, platform);
  return actionLabel(id, platform) + (key ? ' (' + key + ')' : '');
};

export const hasLink = (url: string) => /^(https?:|magnet:)/i.test(url);

/** Every action that applies to the transfer, in `actionOrder`. */
export function transferActions(job: TransferFacts, platform: Platform): ActionId[] {
  const state = transferAction(job);
  const finished = job.status === 'completed';
  const applies: Record<ActionId, boolean> = {
    pause: state === 'pause',
    resume: state === 'resume',
    retry: state === 'retry',
    open: platform.desktop && canOpen(job),
    reveal: platform.desktop && finished && !!job.outputPath,
    'copy-link': hasLink(job.url),
    again: finished && job.type !== 'convert',
    studio: finished && job.media,
    remove: true,
  };
  return actionOrder.filter((id) => applies[id]);
}

/** The buttons on a Flow or Table row: the primary group, in the same order. */
export const rowActions = (job: TransferFacts, platform: Platform) =>
  transferActions(job, platform).filter((id) => actionGroup[id] === 'primary');

/** Whether an action that applies can run now. A conversion in progress cannot be removed. */
export function actionEnabled(id: ActionId, job: Pick<Job, 'status'>, busy = false): boolean {
  if (id === 'pause' || id === 'resume' || id === 'retry') return !busy;
  if (id === 'remove') return job.status !== 'converting';
  return true;
}

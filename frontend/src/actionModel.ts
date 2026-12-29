// The actions a transfer offers, in one place: which apply, their labels, order, groups, enabled
// state and shortcuts. Flow rows, Table rows, the inspector, the row menu (TransferMenu), FLUX
// Command's Selection group and the macOS menu bar (desktop/src-tauri/src/menu.rs: Open, Show in
// Finder) all read this list, so they cannot drift apart. Kept free of browser code so it can be
// tested (test/actionModel.test.ts).
import type { Job } from './downloads';
import { formatKeys } from './commandModel.ts';
import { menuAccelerators } from './menuModel.ts';
import { canOpen } from './openable.ts';
import { transferAction } from './queueSelection.ts';

export type ActionId = 'pause' | 'resume' | 'retry' | 'open' | 'reveal' | 'copy-link' | 'again' | 'studio' | 'remove';
/** What the row menu and FLUX Command offer besides a transfer's own actions. */
export type MenuOnlyId = 'next' | 'copy-path' | 'copy-error' | 'copy-log' | 'review' | 'limits' | 'activity' | 'details';
export type ChoiceId = ActionId | MenuOnlyId;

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

/** `job` names the review choice: "Choose quality…" for a video page, "Review download…" otherwise. */
export function actionLabel(id: ChoiceId, platform: Platform, job?: Pick<Job, 'type'>): string {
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
    case 'next':
      return 'Download next';
    case 'copy-path':
      return 'Copy file path';
    case 'copy-error':
      return 'Copy error';
    case 'copy-log':
      return 'Copy activity log';
    case 'review':
      return job?.type === 'youtube' ? 'Choose quality…' : 'Review download…';
    case 'limits':
      return 'Torrent limits…';
    case 'activity':
      return 'Show activity';
    case 'details':
      return 'Show details';
  }
}

/**
 * The key that does the same, where one does: Space on a focused row, and the menu bar's keys,
 * spelled from its own accelerators (menuModel.ts, checked against menu.rs).
 */
export function actionShortcut(id: ChoiceId, platform: Platform): string | undefined {
  if (id === 'pause' || id === 'resume' || id === 'retry') return 'Space';
  if (id === 'open') return platform.desktop ? formatKeys(menuAccelerators.open, platform.mac) : undefined;
  // Only the macOS menu bar has Show in Finder on a key.
  if (id === 'reveal') return platform.desktop && platform.mac ? formatKeys(menuAccelerators.reveal, true) : undefined;
  if (id === 'remove') return platform.mac ? '⌘⌫' : 'Ctrl+Delete';
}

/** A label with its shortcut, for a button's tooltip. */
export const actionTitle = (id: ChoiceId, platform: Platform) => {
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
export function actionEnabled(id: ChoiceId, job: Pick<Job, 'status'>, busy = false): boolean {
  if (id === 'pause' || id === 'resume' || id === 'retry') return !busy;
  if (id === 'remove') return job.status !== 'converting';
  return true;
}

/** What the row menu's rules read from a transfer, besides the facts above. */
export type ChoiceFacts = TransferFacts & Pick<Job, 'error'>;

export interface Choice<T> {
  id: ChoiceId;
  label: string;
  /** The transfers it acts on: the one, or those of the selection it applies to. */
  targets: T[];
  /**
   * The row menu's group, each set off by a rule: 0 the state and the file, 1 copies, 2 the
   * source, 3 the inspector's sections, 4 removal.
   */
  group: 0 | 1 | 2 | 3 | 4;
  enabled: boolean;
  shortcut?: string;
  danger?: boolean;
  /** Pause, Resume or Retry for several selected transfers at once. */
  bulk?: boolean;
}

/**
 * Everything the row menu offers for `job`, in its order: the transfer's own actions with what
 * only the menu adds, each beside the group it belongs to. `targets` is the selection the job is
 * part of (or just the job); with several, only what applies to a selection is offered, each
 * counting the transfers it would change. FLUX Command lists the same choices (`commandOrder`).
 */
export function transferChoices<T>(
  job: T,
  targets: readonly T[],
  facts: (job: T) => ChoiceFacts,
  platform: Platform,
  busy = false,
): Choice<T>[] {
  const list: Choice<T>[] = [];
  const own = facts(job);
  const add = (id: ChoiceId, group: Choice<T>['group'], extra: Partial<Choice<T>> = {}) =>
    list.push({
      id,
      group,
      label: actionLabel(id, platform, own),
      targets: [job],
      // Pause, Resume and Retry wait while a request for this transfer or a bulk action runs.
      enabled: actionEnabled(id, own, busy),
      shortcut: actionShortcut(id, platform),
      danger: id === 'remove' || undefined,
      ...extra,
    });
  if (targets.length <= 1) {
    const actions = transferActions(own, platform);
    for (const verb of ['pause', 'resume', 'retry'] as const) if (actions.includes(verb)) add(verb, 0);
    if (own.status === 'queued') add('next', 0);
    if (actions.includes('open')) add('open', 0);
    if (actions.includes('reveal')) add('reveal', 0);
    if (actions.includes('copy-link')) add('copy-link', 1);
    if (own.outputPath && own.status === 'completed') add('copy-path', 1);
    if (own.error) add('copy-error', 1);
    add('copy-log', 1);
    if (actions.includes('again')) add('again', 2);
    if (own.type === 'http' || own.type === 'youtube') add('review', 2);
    if (actions.includes('studio')) add('studio', 2);
    if (own.type === 'torrent' || own.type === 'magnet') add('limits', 2);
    add('activity', 3);
    add('details', 3);
    add('remove', 4);
    return list;
  }
  const several = (id: ChoiceId, group: Choice<T>['group'], chosen: T[], label: string, enabled: boolean) =>
    list.push({ id, group, label, targets: chosen, enabled, danger: id === 'remove' || undefined, bulk: true });
  for (const verb of ['pause', 'resume', 'retry'] as const) {
    const eligible = targets.filter((each) => transferAction(facts(each)) === verb);
    if (eligible.length) several(verb, 0, eligible, actionLabel(verb, platform) + ' (' + eligible.length + ')', !busy);
  }
  const linked = targets.filter((each) => hasLink(facts(each).url));
  if (linked.length) several('copy-link', 1, linked, 'Copy links (' + linked.length + ')', true);
  const removable = targets.filter((each) => actionEnabled('remove', facts(each)));
  several('remove', 4, removable, 'Remove selected…', removable.length > 0);
  return list;
}

/**
 * FLUX Command lists the row menu's choices with what is most often wanted first: the transfer's
 * state, opening it, then the rest. The row menu keeps its own order.
 */
export const commandOrder: readonly ChoiceId[] = [
  'pause',
  'resume',
  'retry',
  'open',
  'reveal',
  'studio',
  'again',
  'copy-link',
  'next',
  'review',
  'limits',
  'activity',
  'details',
  'copy-path',
  'copy-error',
  'copy-log',
  'remove',
];

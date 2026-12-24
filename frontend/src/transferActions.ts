// What can be done with a transfer, or with several selected ones: one set of rules for the
// transfer's context menu and for FLUX Command's Selection group, so both always offer the same
// actions under the same conditions. App.tsx runs each choice. Pure, so the Node tests load it.
import type { Job } from './downloads';
import { canOpen } from './openable.ts';
import { transferAction } from './queueSelection.ts';

export type ChoiceId =
  | 'open'
  | 'reveal'
  | 'activity'
  | 'details'
  | 'review'
  | 'studio'
  | 'limits'
  | 'again'
  | 'next'
  | 'pause'
  | 'resume'
  | 'retry'
  | 'copy-link'
  | 'copy-path'
  | 'copy-error'
  | 'copy-log'
  | 'remove';

export interface Choice {
  id: ChoiceId;
  label: string;
  /** The transfers it acts on: the one, or those of the selection it applies to. */
  targets: Job[];
  danger?: boolean;
  /** A rule above it in the context menu. */
  divider?: boolean;
  /** Pause, Resume or Retry for several selected transfers at once. */
  bulk?: boolean;
}

export interface ChoiceEnv {
  /** The desktop app, which can open files and show them in their folder. */
  desktop: boolean;
  mac: boolean;
  /** The file type FLUX sorts the transfer under (downloads.ts `kind`). */
  kind(job: Job): string;
}

/**
 * The actions for `job`, in the context menu's order. `targets` is the selection the job belongs
 * to (or just the job): with several, only the actions that apply to a selection are offered,
 * each counting the transfers it would change.
 */
export function transferChoices(job: Job, targets: readonly Job[], env: ChoiceEnv): Choice[] {
  const single = targets.length <= 1;
  const all = single ? [job] : [...targets];
  const list: Choice[] = [];
  const add = (id: ChoiceId, label: string) => list.push({ id, label, targets: [job] });
  if (single) {
    if (env.desktop && job.status === 'completed') {
      if (canOpen(job)) add('open', 'Open');
      add('reveal', env.mac ? 'Show in Finder' : 'Show in folder');
    }
    add('activity', 'Show activity');
    add('details', 'Show details');
    if (job.type === 'http' || job.type === 'youtube') add('review', job.type === 'youtube' ? 'Choose quality…' : 'Review download…');
    if (job.status === 'completed' && ['Audio', 'Videos'].includes(env.kind(job))) add('studio', 'Open in Media Studio');
    if (job.type === 'torrent' || job.type === 'magnet') add('limits', 'Torrent limits…');
    if (job.status === 'completed' && job.type !== 'convert') add('again', 'Download again');
    if (job.status === 'queued') add('next', 'Download next');
  }
  for (const verb of ['pause', 'resume', 'retry'] as const) {
    const eligible = all.filter((j) => transferAction(j) === verb);
    if (eligible.length)
      list.push({
        id: verb,
        label: verb[0].toUpperCase() + verb.slice(1) + (single ? '' : ' (' + eligible.length + ')'),
        targets: eligible,
        bulk: !single,
      });
  }
  list.push({ id: 'copy-link', label: single ? 'Copy source link' : 'Copy source links', targets: all, divider: true });
  if (single && job.outputPath && job.status === 'completed') add('copy-path', 'Copy file path');
  if (single && job.error) add('copy-error', 'Copy error');
  if (single) add('copy-log', 'Copy activity log');
  const removable = all.filter((j) => j.status !== 'converting');
  if (removable.length)
    list.push({ id: 'remove', label: single ? 'Remove…' : 'Remove selected…', targets: removable, danger: true, divider: true });
  return list;
}

/**
 * FLUX Command lists the same choices with what is most often wanted first: the transfer's state
 * change, opening it, then the rest. The context menu keeps its own order.
 */
export const commandOrder: ChoiceId[] = [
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

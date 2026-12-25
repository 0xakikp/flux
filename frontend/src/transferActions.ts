// The transfer actions as the interface shows them: where FLUX runs, the facts the rules in
// actionModel.ts read from a transfer, and one icon per action, shared by Flow and Table rows,
// the inspector, the row menu, FLUX Command and the menu bar's state.
import {
  ArrowDownToLine,
  Clapperboard,
  Copy,
  FolderOpen,
  Pause,
  Play,
  RotateCw,
  SquareArrowOutUpRight,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { isMacDesktop, isTauri } from './api';
import { kind, type Job } from './downloads';
import {
  rowActions,
  transferActions,
  transferChoices,
  type ActionId,
  type ChoiceFacts,
  type Platform,
} from './actionModel';

/** Where FLUX runs, for the action labels and keys. */
export const platform: Platform = {
  desktop: isTauri,
  mac: isMacDesktop || (typeof navigator !== 'undefined' && /Mac/.test(navigator.platform)),
};

/** What the action rules read from a transfer. */
export const actionFacts = (job: Job): ChoiceFacts => ({
  status: job.status,
  type: job.type,
  url: job.url,
  outputPath: job.outputPath,
  error: job.error,
  media: ['Audio', 'Videos'].includes(kind(job)),
});
/** Every action the transfer offers here, in order; and the ones its row shows as buttons. */
export const jobActions = (job: Job) => transferActions(actionFacts(job), platform);
export const jobRowActions = (job: Job) => rowActions(actionFacts(job), platform);
/** The row menu's and FLUX Command's choices for a transfer and the selection it is part of. */
export const jobChoices = (job: Job, targets: readonly Job[], busy = false) =>
  transferChoices(job, targets, actionFacts, platform, busy);

/** One icon per action, the same on rows, in the inspector and in this menu. */
export const actionIcons: Record<ActionId, LucideIcon> = {
  pause: Pause,
  resume: Play,
  retry: RotateCw,
  open: SquareArrowOutUpRight,
  reveal: FolderOpen,
  'copy-link': Copy,
  again: ArrowDownToLine,
  studio: Clapperboard,
  remove: Trash2,
};


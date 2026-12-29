// Flow groups the queue by what each transfer needs from the person. Kept free of browser code so
// it can be tested (test/flowGroups.test.ts).
import type { Job } from './downloads';
import { isStoppedExport, isWaiting } from './transferStatus.ts';
import { transferAction } from './queueSelection.ts';

export type Group = 'motion' | 'attention' | 'next' | 'finished';
export const groupNames: Record<Group, string> = {
  motion: 'In motion',
  attention: 'Needs attention',
  next: 'Up next',
  finished: 'Finished',
};
const rank: Record<Group, number> = { motion: 0, attention: 1, next: 2, finished: 3 };
export function groupOf(job: Job): Group {
  // Waiting for its network: it stays in Up next while each check runs, instead of jumping to In
  // motion and back.
  if (isWaiting(job)) return 'next';
  if (job.status === 'downloading' || job.status === 'converting' || job.status === 'seeding') return 'motion';
  // An export the person stopped ended as asked: nothing is needed from them.
  if (job.status === 'error') return isStoppedExport(job) ? 'finished' : 'attention';
  if (job.status === 'completed') return 'finished';
  return 'next';
}
/** Sorts by group first; `then` keeps the person's chosen order inside each group. */
export const byGroup = (then: (a: Job, b: Job) => number) => (a: Job, b: Job) =>
  rank[groupOf(a)] - rank[groupOf(b)] || then(a, b);
/**
 * What Flow's "Retry all" retries: the transfers in Needs attention that offer Retry, by the same
 * rule as their rows, the toolbar's Retry failed and FLUX Command. A failed export has none (Media
 * Studio exports it again), so it is left out.
 */
export const retryAllTargets = (items: readonly Job[]) =>
  items.filter((job) => groupOf(job) === 'attention' && transferAction(job) === 'retry');

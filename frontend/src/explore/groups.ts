// Flow (direction C) groups the queue by what each transfer needs from the person.
import { isWaiting, type Job } from '../downloads';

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
  if (job.status === 'error') return 'attention';
  if (job.status === 'completed') return 'finished';
  return 'next';
}
/** Sorts by group first; `then` keeps the person's chosen order inside each group. */
export const byGroup = (then: (a: Job, b: Job) => number) => (a: Job, b: Job) =>
  rank[groupOf(a)] - rank[groupOf(b)] || then(a, b);

// Engine lists leave out speed histories (only the inspector draws them); progress messages and
// single records carry them. Pure, so the Node tests can load it.
import type { Job } from './downloads';

/** A listed transfer, with the speed history an earlier progress message brought for it. */
export function withKnownHistory(job: Job, known?: Job): Job {
  if (job.speedHistory || job.uploadHistory || !known || (!known.speedHistory && !known.uploadHistory)) return job;
  return { ...job, speedHistory: known.speedHistory, uploadHistory: known.uploadHistory };
}

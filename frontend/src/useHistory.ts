import { useEffect, useState } from 'react';
import { jobPath, request } from './api';
import type { Job } from './downloads';

type History = Pick<Job, 'speedHistory' | 'uploadHistory'>;

/** The transfer with its speed history. Lists leave histories out and progress messages bring them
 *  only while a transfer moves, so for any other transfer the record is read once. */
export function useHistory(job: Job, online: boolean): Job {
  const [loaded, setLoaded] = useState<{ id: string } & History>();
  const missing = !job.speedHistory && !job.uploadHistory;
  useEffect(() => {
    if (!missing || !online) return;
    let current = true;
    request<Job>(jobPath(job.id))
      .then((full) => {
        if (current) setLoaded({ id: job.id, speedHistory: full.speedHistory, uploadHistory: full.uploadHistory });
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [job.id, missing, online]);
  if (!missing || loaded?.id !== job.id) return job;
  return { ...job, speedHistory: loaded.speedHistory, uploadHistory: loaded.uploadHistory };
}

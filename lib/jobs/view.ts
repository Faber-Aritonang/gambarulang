import type { PublicJob } from '@/lib/api-types';
import type { Job } from './store';

export function publicJob(job: Job, hasSource: boolean): PublicJob {
  return {
    id: job.id,
    status: job.status,
    createdAt: job.createdAt,
    revision: job.revision,
    sourceName: job.sourceName,
    width: job.width,
    height: job.height,
    hasSource,
    spec: job.spec,
    validation: job.validation,
    model: job.model,
    error: job.error,
  };
}

import { NextResponse } from 'next/server';
import { toErrorResponse } from '@/lib/errors';
import { SAMPLE_SPEC } from '@/lib/geometry/sample';
import { createJob, updateJob } from '@/lib/jobs/store';
import { publicJob } from '@/lib/jobs/view';
import { validateSpec } from '@/lib/validation';
import type { JobResponse } from '@/lib/api-types';

export const runtime = 'nodejs';

/**
 * Opens the reference drawing from the PRD without an API key, so the geometry,
 * validation and export paths can be checked end to end.
 */
export async function POST() {
  try {
    const job = createJob({
      hash: 'sample-le-minerale-4x5l',
      sourceName: 'LE MINERALE 4x5L (contoh PRD)',
      width: 0,
      height: 0,
    });

    const updated =
      updateJob(job.id, {
        status: 'ready',
        spec: SAMPLE_SPEC,
        validation: validateSpec(SAMPLE_SPEC),
        model: 'sample',
      }) ?? job;

    const body: JobResponse = { ok: true, job: publicJob(updated, false) };
    return NextResponse.json(body);
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return NextResponse.json(body, { status });
  }
}

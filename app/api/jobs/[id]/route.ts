import { NextResponse } from 'next/server';
import { AppError, toErrorResponse } from '@/lib/errors';
import { getJob, purgeExpired, readSource } from '@/lib/jobs/store';
import { publicJob } from '@/lib/jobs/view';
import type { JobResponse } from '@/lib/api-types';

export const runtime = 'nodejs';

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    purgeExpired();
    const { id } = await context.params;
    const job = getJob(id);
    if (!job) throw new AppError('JOB_NOT_FOUND', 'That job does not exist.', 404);

    const source = await readSource(id);
    const body: JobResponse = { ok: true, job: publicJob(job, source !== null) };
    return NextResponse.json(body);
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return NextResponse.json(body, { status });
  }
}

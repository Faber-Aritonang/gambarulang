import { NextResponse } from 'next/server';
import { AppError, toErrorResponse } from '@/lib/errors';
import { DielineSpecSchema } from '@/types/dieline';
import { bumpRevision, getJob, updateJob } from '@/lib/jobs/store';
import { publicJob } from '@/lib/jobs/view';
import { validateSpec } from '@/lib/validation';
import type { JobResponse } from '@/lib/api-types';

export const runtime = 'nodejs';

/** Saves the user's corrections and re-runs validation (PRD §10). */
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const job = getJob(id);
    if (!job) throw new AppError('JOB_NOT_FOUND', 'That job does not exist.', 404);

    const payload = (await request.json().catch(() => null)) as { spec?: unknown } | null;
    if (!payload || typeof payload.spec !== 'object' || payload.spec === null) {
      throw new AppError('SPEC_INVALID', 'The request carries no spec.', 400);
    }

    const parsed = DielineSpecSchema.safeParse(payload.spec);
    if (!parsed.success) {
      throw new AppError('SPEC_INVALID', 'The spec is not valid.', 422, {
        reason: parsed.error.issues
          .slice(0, 5)
          .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
          .join('; '),
      });
    }

    const validation = validateSpec(parsed.data);
    const revision = bumpRevision(id);
    const updated = updateJob(id, { spec: parsed.data, validation, status: 'ready' });

    const body: JobResponse = { ok: true, job: publicJob(updated ?? job, true) };
    return NextResponse.json(body);
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return NextResponse.json(body, { status });
  }
}

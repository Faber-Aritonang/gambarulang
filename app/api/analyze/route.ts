import { NextResponse } from 'next/server';
import { AppError, toErrorResponse } from '@/lib/errors';
import { analyzeDieline } from '@/lib/ai';
import { bumpRevision, getJob, purgeExpired, readApiImage, updateJob } from '@/lib/jobs/store';
import { publicJob } from '@/lib/jobs/view';
import { validateSpec } from '@/lib/validation';
import { clientKey, rateLimit } from '@/lib/rate-limit';
import type { AnalyzeResponse } from '@/lib/api-types';

export const runtime = 'nodejs';
export const maxDuration = 120;

export async function POST(request: Request) {
  try {
    purgeExpired();

    const limit = rateLimit(clientKey(request, 'analyze'), 12, 60_000);
    if (!limit.ok) {
      throw new AppError('RATE_LIMITED', 'Too many analyses. Try again in a moment.', 429, {
        retryAfter: limit.retryAfter,
      });
    }

    const payload = (await request.json().catch(() => ({}))) as {
      jobId?: string;
      /** Re-analyse a completed job instead of returning its cached spec. */
      force?: boolean;
    };
    const jobId = String(payload.jobId ?? '');
    const job = getJob(jobId);
    if (!job) throw new AppError('JOB_NOT_FOUND', 'That job does not exist.', 404);

    if (!payload.force && job.status === 'ready' && job.spec) {
      const body: AnalyzeResponse = {
        ok: true,
        job: publicJob(job, true),
        notes: [],
        durationMs: 0,
        cached: true,
      };
      return NextResponse.json(body);
    }

    if (job.status === 'analyzing') {
      throw new AppError('JOB_BUSY', 'This drawing is already being analysed.', 409);
    }

    const image = await readApiImage(jobId);
    if (!image) throw new AppError('JOB_EXPIRED', 'The uploaded image is no longer available.', 410);

    updateJob(jobId, { status: 'analyzing', error: null });

    try {
      const result = await analyzeDieline(image);
      const validation = validateSpec(result.spec);
      if (job.status === 'ready') bumpRevision(jobId);
      const updated = updateJob(jobId, {
        status: 'ready',
        spec: result.spec,
        validation,
        model: result.model,
        error: null,
      });

      const body: AnalyzeResponse = {
        ok: true,
        job: publicJob(updated ?? job, true),
        notes: result.notes,
        durationMs: result.durationMs,
        cached: false,
      };
      return NextResponse.json(body);
    } catch (error) {
      const { body } = toErrorResponse(error);
      updateJob(jobId, {
        status: 'failed',
        error: body.error.code,
      });
      throw error;
    }
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return NextResponse.json(body, { status });
  }
}

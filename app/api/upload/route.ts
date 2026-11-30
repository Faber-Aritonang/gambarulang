import { NextResponse } from 'next/server';
import { AppError, toErrorResponse } from '@/lib/errors';
import { preprocess } from '@/lib/preprocess';
import {
  createJob,
  findByHash,
  purgeExpired,
  saveJobFiles,
  updateJob,
  type Job,
} from '@/lib/jobs/store';
import { clientKey, rateLimit } from '@/lib/rate-limit';
import type { UploadResponse } from '@/lib/api-types';
import { publicJob } from '@/lib/jobs/view';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    purgeExpired();

    const limit = rateLimit(clientKey(request, 'upload'), 20, 60_000);
    if (!limit.ok) {
      throw new AppError('RATE_LIMITED', 'Too many uploads. Try again in a moment.', 429, {
        retryAfter: limit.retryAfter,
      });
    }

    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      throw new AppError('NO_FILE', 'No file was uploaded.');
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const prepared = await preprocess(buffer, file.type);

    const job = createJob({
      hash: prepared.hash,
      sourceName: file.name.slice(0, 160) || 'gambar',
      width: prepared.width,
      height: prepared.height,
    });

    await saveJobFiles(job.id, { full: prepared.full, api: prepared.api });

    // Identical files reuse the previous extraction (PRD §14 cost control).
    const cached = findByHash(prepared.hash);
    let ready: Job = job;
    if (cached?.spec && cached.validation) {
      ready =
        updateJob(job.id, {
          status: 'ready',
          spec: cached.spec,
          validation: cached.validation,
          model: cached.model,
        }) ?? job;
    }

    const body: UploadResponse = { ok: true, job: publicJob(ready, true) };
    return NextResponse.json(body);
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return NextResponse.json(body, { status });
  }
}

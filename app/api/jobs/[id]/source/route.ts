import { NextResponse } from 'next/server';
import { AppError, toErrorResponse } from '@/lib/errors';
import { getJob, readSource } from '@/lib/jobs/store';

export const runtime = 'nodejs';

/** The normalised source photo, used by the review overlay. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const job = getJob(id);
    if (!job) throw new AppError('JOB_NOT_FOUND', 'That job does not exist.', 404);

    const image = await readSource(id);
    if (!image) throw new AppError('JOB_EXPIRED', 'The uploaded image is no longer available.', 404);

    return new NextResponse(new Uint8Array(image), {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return NextResponse.json(body, { status });
  }
}

import { NextResponse } from 'next/server';
import { AppError, toErrorResponse } from '@/lib/errors';
import { getJob } from '@/lib/jobs/store';
import { buildDieline, missingFields } from '@/lib/geometry';
import { validateSpec } from '@/lib/validation';
import { buildExport, exportFileName, type ExportFormat, type ExportRequest } from '@/lib/export';
import { publicJob } from '@/lib/jobs/view';
import { clientKey, rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 60;

const FORMATS: ExportFormat[] = ['svg', 'pdf', 'dxf', 'png'];

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const limit = rateLimit(clientKey(request, 'export'), 30, 60_000);
    if (!limit.ok) {
      throw new AppError('RATE_LIMITED', 'Too many exports. Try again in a moment.', 429, {
        retryAfter: limit.retryAfter,
      });
    }

    const { id } = await context.params;
    const url = new URL(request.url);
    const requested = (url.searchParams.get('format') ?? 'svg').toLowerCase() as ExportFormat;
    if (!FORMATS.includes(requested)) {
      throw new AppError('EXPORT_FAILED', 'That export format is not supported.', 400);
    }

    const job = getJob(id);
    if (!job) throw new AppError('JOB_NOT_FOUND', 'That job does not exist.', 404);
    if (!job.spec) throw new AppError('SPEC_INVALID', 'This job has no dieline spec yet.', 409);

    const missing = missingFields(job.spec);
    if (missing.length > 0) {
      throw new AppError('SPEC_INVALID', 'Some required numbers are still missing.', 422, {
        fields: missing.slice(0, 8).join(', '),
      });
    }

    // A spec that still fails an arithmetic rule must be confirmed first.
    const validation = validateSpec(job.spec);
    if (validation.level === 'error') {
      throw new AppError(
        'SPEC_INVALID',
        'Validation errors are still open; fix them before exporting.',
        422,
        { rules: validation.issues.filter((issue) => issue.level === 'error').map((issue) => issue.code).join(', ') },
      );
    }

    const geometry = buildDieline(job.spec);
    if (!geometry) throw new AppError('SPEC_INVALID', 'The dieline cannot be built.', 422);

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const paper = body.paper === 'A4' ? 'A4' : 'A3';
    const fit = body.fit === '1:1' ? '1:1' : 'fit';

    const exportRequest: ExportRequest = {
      format: requested,
      paper,
      fit,
      dimensions: asBool(body.dimensions, true),
      safeGuides: asBool(body.safeGuides, true),
      printAreas: asBool(body.printAreas, true),
      titleBlock: asBool(body.titleBlock, true),
      textScale: Math.min(2, Math.max(0.5, Number(body.textScale) || 1)),
      scale: 1,
    };

    const result = await buildExport(geometry, job.spec, exportRequest);
    const fileName = exportFileName(job.spec, job.revision, requested);

    console.info(
      JSON.stringify({
        event: 'export',
        jobId: id,
        format: requested,
        bytes: result.data.byteLength,
        revision: job.revision,
      }),
    );

    return new NextResponse(new Uint8Array(result.data), {
      headers: {
        'Content-Type': result.mime,
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
        'X-Dieline-Revision': String(job.revision),
        'X-Dieline-Job': publicJob(job, false).id,
      },
    });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return NextResponse.json(body, { status });
  }
}

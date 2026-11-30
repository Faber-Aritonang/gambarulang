import { NextResponse } from 'next/server';
import { readAiConfig } from '@/lib/ai';
import { LIMITS } from '@/lib/geometry/config';
import type { StatusResponse } from '@/lib/api-types';

export const runtime = 'nodejs';

export async function GET() {
  const config = readAiConfig();
  const body: StatusResponse = {
    ok: true,
    ai: {
      configured: Boolean(config.apiKey),
      model: config.model,
      secondPass: config.secondPass,
    },
    limits: {
      maxBytes: LIMITS.maxUploadBytes,
      ttlHours: Math.round(LIMITS.jobTtlMs / 3_600_000),
    },
  };
  return NextResponse.json(body);
}

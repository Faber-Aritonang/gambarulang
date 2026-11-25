import { ACCEPTED_EXTENSIONS, MAX_UPLOAD_BYTES, publicAiStatus } from '@/lib/config';
import type { StatusResponse } from '@/lib/api-types';

export const runtime = 'nodejs';

export async function GET() {
  const payload: StatusResponse = {
    ai: publicAiStatus(),
    formats: [...ACCEPTED_EXTENSIONS],
    maxBytes: MAX_UPLOAD_BYTES,
  };

  return Response.json(payload, { headers: { 'cache-control': 'no-store' } });
}

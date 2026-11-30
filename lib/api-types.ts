import type { DielineSpec } from '@/types/dieline';
import type { ValidationResult } from '@/lib/validation';
import type { ErrorCode } from '@/lib/errors';
import type { JobStatus } from '@/lib/jobs/store';

export type PublicJob = {
  id: string;
  status: JobStatus;
  createdAt: number;
  revision: number;
  sourceName: string;
  width: number | null;
  height: number | null;
  hasSource: boolean;
  spec: DielineSpec | null;
  validation: ValidationResult | null;
  model: string | null;
  error: string | null;
};

export type ApiErrorBody = {
  ok: false;
  error: { code: ErrorCode; message: string; params?: Record<string, string | number> };
};

export type UploadResponse = { ok: true; job: PublicJob };

export type AnalyzeResponse = {
  ok: true;
  job: PublicJob;
  notes: string[];
  durationMs: number;
  cached: boolean;
};

export type JobResponse = { ok: true; job: PublicJob };

export type StatusResponse = {
  ok: true;
  ai: { configured: boolean; model: string; secondPass: boolean };
  limits: { maxBytes: number; ttlHours: number };
};

export type ExportFormatName = 'svg' | 'pdf' | 'dxf' | 'png';

export type ExportOptionsBody = {
  format: ExportFormatName;
  paper: 'A3' | 'A4';
  fit: '1:1' | 'fit';
  dimensions: boolean;
  safeGuides: boolean;
  printAreas: boolean;
  titleBlock: boolean;
  textScale: number;
};

export type ErrorCode =
  | 'NO_FILE'
  | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_FORMAT'
  | 'PARSE_FAILED'
  | 'RASTER_TOOL_MISSING'
  | 'DWG_PARSE_FAILED'
  | 'AI_NOT_CONFIGURED'
  | 'AI_REQUEST_FAILED'
  | 'AI_INVALID_SVG'
  | 'SVG_RENDER_FAILED'
  | 'TRACE_FAILED'
  | 'PDF_FAILED'
  | 'INTERNAL';

export class AppError extends Error {
  code: ErrorCode;
  hint?: string;
  status: number;

  constructor(code: ErrorCode, message: string, hint?: string, status = 400) {
    super(message);
    this.code = code;
    this.hint = hint;
    this.status = status;
  }
}

export function toErrorPayload(error: unknown) {
  if (error instanceof AppError) {
    return {
      status: error.status,
      body: {
        ok: false as const,
        error: { code: error.code, message: error.message, hint: error.hint },
      },
    };
  }

  console.error('[generate] unexpected error', error);
  return {
    status: 500,
    body: {
      ok: false as const,
      error: {
        code: 'INTERNAL' as const,
        message: 'Proses berhenti karena kesalahan internal.',
        hint: 'Coba lagi dengan berkas lain. Kalau tetap gagal, periksa log server.',
      },
    },
  };
}

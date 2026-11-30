export type ErrorCode =
  | 'NO_FILE'
  | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_FORMAT'
  | 'PREPROCESS_FAILED'
  | 'JOB_NOT_FOUND'
  | 'JOB_EXPIRED'
  | 'JOB_BUSY'
  | 'SPEC_INVALID'
  | 'BOX_UNSUPPORTED'
  | 'AI_NOT_CONFIGURED'
  | 'AI_REQUEST_FAILED'
  | 'AI_INVALID_OUTPUT'
  | 'AI_VISION_UNSUPPORTED'
  | 'EXPORT_FAILED'
  | 'RATE_LIMITED'
  | 'INTERNAL';

export class AppError extends Error {
  code: ErrorCode;
  status: number;
  params?: Record<string, string | number>;

  constructor(
    code: ErrorCode,
    message: string,
    status = 400,
    params?: Record<string, string | number>,
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.params = params;
  }
}

export type ErrorPayload = {
  ok: false;
  error: {
    code: ErrorCode;
    message: string;
    params?: Record<string, string | number>;
  };
};

export function toErrorResponse(error: unknown): { status: number; body: ErrorPayload } {
  if (error instanceof AppError) {
    return {
      status: error.status,
      body: {
        ok: false,
        error: { code: error.code, message: error.message, params: error.params },
      },
    };
  }

  console.error('[dieline] unexpected error', error);
  return {
    status: 500,
    body: {
      ok: false,
      error: {
        code: 'INTERNAL',
        message: 'The process stopped because of an internal error.',
      },
    },
  };
}

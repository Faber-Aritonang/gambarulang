import sharp from 'sharp';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { AppError } from './errors';
import { LIMITS, MIME } from './geometry/config';

const run = promisify(execFile);

export type PreparedImage = {
  /** Full resolution PNG kept for the review overlay. */
  full: Buffer;
  /** Downscaled PNG sent to the vision model. */
  api: Buffer;
  apiMediaType: 'image/png';
  width: number;
  height: number;
  hash: string;
};

function looksLikePdf(buffer: Buffer): boolean {
  return buffer.subarray(0, 5).toString('latin1') === '%PDF-';
}

/** First page of a PDF at 200 DPI, through Ghostscript (PRD FR-1). */
async function pdfToPng(buffer: Buffer): Promise<Buffer> {
  const dir = await mkdtemp(path.join(tmpdir(), 'dieline-pdf-'));
  const input = path.join(dir, 'input.pdf');
  const output = path.join(dir, 'page.png');

  try {
    await writeFile(input, buffer);
    await run('gs', [
      '-dNOPAUSE',
      '-dBATCH',
      '-dSAFER',
      '-sDEVICE=png16m',
      `-r${LIMITS.pdfDpi}`,
      '-dFirstPage=1',
      '-dLastPage=1',
      `-sOutputFile=${output}`,
      input,
    ]);
    return await readFile(output);
  } catch {
    throw new AppError(
      'PREPROCESS_FAILED',
      'The PDF could not be converted to an image.',
      422,
      { reason: 'pdf' },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function detectMime(buffer: Buffer, declared: string): keyof typeof MIME {
  const magic = buffer.subarray(0, 12);
  if (looksLikePdf(buffer)) return 'application/pdf';
  if (magic[0] === 0xff && magic[1] === 0xd8) return 'image/jpeg';
  if (magic[0] === 0x89 && magic[1] === 0x50) return 'image/png';
  if (magic.subarray(0, 4).toString() === 'RIFF' && magic.subarray(8, 12).toString() === 'WEBP') {
    return 'image/webp';
  }
  const declaredClean = declared.split(';')[0].trim().toLowerCase();
  if (declaredClean in MIME) return declaredClean as keyof typeof MIME;
  throw new AppError('UNSUPPORTED_FORMAT', 'Only JPG, PNG, WEBP or a one-page PDF is accepted.');
}

/**
 * Normalises EXIF orientation, converts PDF to an image, and produces both the
 * full-resolution copy and the API-sized copy (PRD FR-1).
 */
export async function preprocess(buffer: Buffer, declaredMime: string): Promise<PreparedImage> {
  if (buffer.byteLength === 0) {
    throw new AppError('NO_FILE', 'The uploaded file is empty.');
  }
  if (buffer.byteLength > LIMITS.maxUploadBytes) {
    throw new AppError('FILE_TOO_LARGE', 'The file is larger than 10 MB.', 413);
  }

  const mime = detectMime(buffer, declaredMime);
  const source = mime === 'application/pdf' ? await pdfToPng(buffer) : buffer;

  let full: Buffer;
  let api: Buffer;
  let width = 0;
  let height = 0;

  try {
    const pipeline = sharp(source, { limitInputPixels: 120_000_000 }).rotate();
    const metadata = await pipeline.metadata();
    width = metadata.width ?? 0;
    height = metadata.height ?? 0;

    full = await pipeline
      .clone()
      .resize({
        width: LIMITS.fullLongSide,
        height: LIMITS.fullLongSide,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .png({ compressionLevel: 8 })
      .toBuffer();

    api = await pipeline
      .clone()
      .resize({
        width: LIMITS.apiLongSide,
        height: LIMITS.apiLongSide,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .png({ compressionLevel: 8 })
      .toBuffer();

    const apiMeta = await sharp(api).metadata();
    width = apiMeta.width ?? width;
    height = apiMeta.height ?? height;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('PREPROCESS_FAILED', 'The image could not be read.', 422);
  }

  const { createHash } = await import('node:crypto');
  const hash = createHash('sha256').update(source).digest('hex');

  return { full, api, apiMediaType: 'image/png', width, height, hash };
}

export async function cropForZoom(
  image: Buffer,
  region: { left: number; top: number; width: number; height: number },
): Promise<Buffer> {
  return sharp(image)
    .extract(region)
    .resize({ width: 1400, withoutEnlargement: false })
    .png()
    .toBuffer();
}

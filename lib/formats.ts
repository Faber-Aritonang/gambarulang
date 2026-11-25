import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Helper } from 'dxf';
import { createCanvas } from '@napi-rs/canvas';
import { initializeCanvas, readPsd } from 'ag-psd';
import sharp from 'sharp';
import { MAX_UPLOAD_BYTES } from './config';
import { readDwg } from './dwg';
import { AppError } from './errors';
import { normalizeSvg, rasterizeSvg } from './svg';

const run = promisify(execFile);

// PSD composite decoding in ag-psd needs a canvas implementation on the server.
initializeCanvas(createCanvas as never);

export type SourceKind = 'dxf' | 'dwg' | 'psd' | 'ai' | 'pdf' | 'svg' | 'raster';

export type PreparedSource = {
  kind: SourceKind;
  kindLabel: string;
  name: string;
  size: number;
  svg?: string;
  png: Buffer;
  width: number;
  height: number;
  notes: string[];
};

const FORMATS: Record<string, { kind: SourceKind; label: string }> = {
  dxf: { kind: 'dxf', label: 'DXF, vektor CAD' },
  dwg: { kind: 'dwg', label: 'DWG, vektor CAD' },
  psd: { kind: 'psd', label: 'PSD, Photoshop' },
  ai: { kind: 'ai', label: 'AI, Illustrator' },
  pdf: { kind: 'pdf', label: 'PDF, halaman pertama' },
  svg: { kind: 'svg', label: 'SVG, vektor' },
  jpg: { kind: 'raster', label: 'Gambar raster' },
  jpeg: { kind: 'raster', label: 'Gambar raster' },
  png: { kind: 'raster', label: 'Gambar raster' },
  webp: { kind: 'raster', label: 'Gambar raster' },
  tif: { kind: 'raster', label: 'Gambar raster' },
  tiff: { kind: 'raster', label: 'Gambar raster' },
};

function extensionOf(name: string): string {
  return name.toLowerCase().split('.').pop() ?? '';
}

async function withTempDir<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'meja-gambar-'));
  try {
    return await work(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function runTool(command: string, args: string[], missingCode: 'RASTER_TOOL_MISSING') {
  try {
    await run(command, args, { timeout: 90_000 });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      throw new AppError(
        missingCode,
        `Alat konversi "${command}" tidak tersedia di server.`,
        'Pasang Ghostscript (perintah gs) agar berkas PDF dan AI bisa dibaca.',
        501,
      );
    }
    throw error;
  }
}

async function ghostscriptPng(buffer: Buffer, suffix: string): Promise<Buffer> {
  let source = buffer;
  const pdfOffset = source.indexOf('%PDF');
  if (pdfOffset > 0) source = source.subarray(pdfOffset);

  return withTempDir(async (dir) => {
    const inputPath = path.join(dir, `source.${suffix}`);
    const outputPath = path.join(dir, 'page.png');
    await fs.writeFile(inputPath, source);

    try {
      await runTool(
        'gs',
        [
          '-dSAFER',
          '-dBATCH',
          '-dNOPAUSE',
          '-sDEVICE=png16m',
          '-r200',
          '-dFirstPage=1',
          '-dLastPage=1',
          `-sOutputFile=${outputPath}`,
          inputPath,
        ],
        'RASTER_TOOL_MISSING',
      );
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        'PARSE_FAILED',
        'Halaman pertama berkas tidak bisa dibaca Ghostscript.',
        'Simpan ulang berkas sebagai PDF atau PNG, lalu unggah lagi.',
        422,
      );
    }

    return fs.readFile(outputPath);
  });
}

async function normalizeRaster(buffer: Buffer): Promise<{ png: Buffer; width: number; height: number }> {
  try {
    const png = await sharp(buffer, { failOn: 'none' })
      .rotate()
      .resize({ width: 4000, height: 4000, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();

    const meta = await sharp(png).metadata();
    if (!meta.width || !meta.height) throw new Error('missing dimensions');

    return { png, width: meta.width, height: meta.height };
  } catch (error) {
    console.error('[formats] raster failed', error);
    throw new AppError(
      'PARSE_FAILED',
      'Isi gambar tidak bisa dibaca.',
      'Coba simpan ulang sebagai JPG atau PNG, lalu unggah lagi.',
      422,
    );
  }
}

function decodeText(buffer: Buffer): string {
  const utf8 = buffer.toString('utf8');
  return utf8.includes('\uFFFD') ? buffer.toString('latin1') : utf8;
}

async function fromDxf(text: string): Promise<PreparedSource> {
  try {
    const helper = new Helper(text);
    const rawSvg = helper.toSVG();
    const normalized = normalizeSvg(rawSvg, { padRatio: 0.02 });
    const raster = await rasterizeSvg(normalized.svg, 1600);

    return {
      kind: 'dxf',
      kindLabel: FORMATS.dxf.label,
      name: '',
      size: 0,
      svg: normalized.svg,
      png: raster.png,
      width: normalized.width,
      height: normalized.height,
      notes: ['Geometri DXF dipakai langsung, tanpa rasterisasi untuk PDF.'],
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[formats] dxf failed', error);
    throw new AppError(
      'PARSE_FAILED',
      'DXF tidak bisa dibaca.',
      'Pastikan berkas DXF tidak rusak dan memakai format ASCII.',
      422,
    );
  }
}

export async function prepareSource(file: File): Promise<PreparedSource> {
  const name = file.name || 'berkas';
  const ext = extensionOf(name);
  const format = FORMATS[ext];

  if (!format) {
    throw new AppError(
      'UNSUPPORTED_FORMAT',
      `Format .${ext || '?'} belum didukung.`,
      'Gunakan DWG, DXF, PSD, AI, PDF, SVG, JPG, PNG, WebP, atau TIFF.',
      415,
    );
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    throw new AppError(
      'FILE_TOO_LARGE',
      `Ukuran berkas melebihi ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB.`,
      'Kecilkan gambar atau simpan ulang pada resolusi yang lebih rendah.',
      413,
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length === 0) {
    throw new AppError('PARSE_FAILED', 'Berkas kosong.', undefined, 422);
  }

  let prepared: PreparedSource;

  switch (format.kind) {
    case 'dxf': {
      prepared = await fromDxf(decodeText(buffer));
      break;
    }

    case 'dwg': {
      const signature = buffer.subarray(0, 6).toString('latin1');
      if (!/^AC10\d\d$/.test(signature)) {
        throw new AppError(
          'PARSE_FAILED',
          'Berkas ini bukan DWG yang valid.',
          'Periksa bahwa berkas belum diubah namanya dari format lain.',
          422,
        );
      }

      const dwg = await readDwg(buffer);
      const normalized = normalizeSvg(dwg.svg, { padRatio: 0.01 });
      const raster = await rasterizeSvg(normalized.svg, 1600);

      prepared = {
        kind: 'dwg',
        kindLabel: FORMATS.dwg.label,
        name,
        size: buffer.length,
        svg: normalized.svg,
        png: raster.png,
        width: normalized.width,
        height: normalized.height,
        notes: dwg.notes,
      };
      break;
    }

    case 'psd': {
      if (buffer.subarray(0, 4).toString('latin1') !== '8BPS') {
        throw new AppError('PARSE_FAILED', 'Berkas ini bukan PSD yang valid.', undefined, 422);
      }

      try {
        const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
        const psd = readPsd(arrayBuffer as ArrayBuffer, {
          skipLayerImageData: true,
          skipThumbnail: true,
          useImageData: true,
        });

        let compositePng: Buffer;

        if (psd.imageData) {
          const composite = psd.imageData;
          const raw = Buffer.from(composite.data.buffer, composite.data.byteOffset, composite.data.byteLength);
          compositePng = await sharp(raw, {
            raw: { width: composite.width, height: composite.height, channels: 4 },
          })
            .png()
            .toBuffer();
        } else if (psd.canvas) {
          const canvas = psd.canvas as unknown as { toBuffer: (mime: string) => Buffer };
          compositePng = Buffer.from(canvas.toBuffer('image/png'));
        } else {
          throw new AppError(
            'PARSE_FAILED',
            'PSD tidak punya gambar komposit yang bisa dibaca.',
            'Simpan ulang PSD dalam keadaan flatten, atau ekspor sebagai PNG.',
            422,
          );
        }

        const raster = await normalizeRaster(compositePng);

        prepared = {
          kind: 'psd',
          kindLabel: FORMATS.psd.label,
          name,
          size: buffer.length,
          png: raster.png,
          width: raster.width,
          height: raster.height,
          notes: ['Gambar komposit PSD dipakai, bukan lapisan terpisah.'],
        };
      } catch (error) {
        if (error instanceof AppError) throw error;
        console.error('[formats] psd failed', error);
        throw new AppError(
          'PARSE_FAILED',
          'PSD tidak bisa dibaca.',
          'Simpan ulang sebagai PNG atau TIFF, lalu unggah lagi.',
          422,
        );
      }
      break;
    }

    case 'ai':
    case 'pdf': {
      const png = await ghostscriptPng(buffer, format.kind);
      const raster = await normalizeRaster(png);
      prepared = {
        kind: format.kind,
        kindLabel: format.label,
        name,
        size: buffer.length,
        png: raster.png,
        width: raster.width,
        height: raster.height,
        notes: ['Halaman pertama dirender pada 200 dpi.'],
      };
      break;
    }

    case 'svg': {
      const text = decodeText(buffer);
      const normalized = normalizeSvg(text);
      const raster = await rasterizeSvg(normalized.svg, 1600);
      prepared = {
        kind: 'svg',
        kindLabel: format.label,
        name,
        size: buffer.length,
        svg: normalized.svg,
        png: raster.png,
        width: normalized.width,
        height: normalized.height,
        notes: normalized.removedRaster
          ? ['Elemen raster di dalam SVG dihapus agar hasil tetap vektor.']
          : [],
      };
      break;
    }

    default: {
      const raster = await normalizeRaster(buffer);
      prepared = {
        kind: 'raster',
        kindLabel: format.label,
        name,
        size: buffer.length,
        png: raster.png,
        width: raster.width,
        height: raster.height,
        notes: [],
      };
    }
  }

  prepared.name = name;
  prepared.size = buffer.length;
  return prepared;
}

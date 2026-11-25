import sharp from 'sharp';
import { readAiConfig } from '@/lib/config';
import { requestSvgFromModel } from '@/lib/ai';
import type { GenerateFailure, GenerateSuccess } from '@/lib/api-types';
import { AppError, toErrorPayload } from '@/lib/errors';
import { prepareSource } from '@/lib/formats';
import { buildPdf, resolveOrientation, resolvePaper, sheetSize } from '@/lib/pdf';
import { normalizeSvg, rasterizeSvg } from '@/lib/svg';
import { traceToSvg } from '@/lib/trace';

export const runtime = 'nodejs';
export const maxDuration = 300;

function baseName(name: string): string {
  const cleaned = name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 60);
  return cleaned || 'gambar';
}

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const file = form.get('file');
    const mode = form.get('mode') === 'ai' ? 'ai' : 'trace';
    const prompt = String(form.get('prompt') ?? '').slice(0, 1000);
    const paperName = resolvePaper(form.get('paper'));
    const orientation = resolveOrientation(form.get('orientation'));
    const titleBlock = ['1', 'true', 'on'].includes(String(form.get('titleBlock') ?? ''));
    const sheet = sheetSize(paperName, orientation);
    const titleBlockData = {
      project: String(form.get('project') ?? ''),
      title: String(form.get('drawingTitle') ?? ''),
      number: String(form.get('drawingNumber') ?? ''),
      author: String(form.get('author') ?? ''),
      scale: String(form.get('scale') ?? ''),
      revision: String(form.get('revision') ?? ''),
      date: String(form.get('drawingDate') ?? ''),
    };

    if (!(file instanceof File)) {
      throw new AppError('NO_FILE', 'Belum ada berkas yang dikirim.', 'Pilih berkas gambar terlebih dahulu.');
    }

    const source = await prepareSource(file);
    const notes = [...source.notes];
    let svg: string;
    let width: number;
    let height: number;
    let engine: string;

    if (mode === 'ai') {
      const config = readAiConfig();
      if (!config) {
        throw new AppError(
          'AI_NOT_CONFIGURED',
          'Endpoint model belum diatur.',
          'Isi AI_API_KEY, AI_BASE_URL, dan AI_MODEL di .env.local, atau pilih mode Jejak vektor.',
          503,
        );
      }

      const input = await sharp(source.png)
        .resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
      const meta = await sharp(input).metadata();
      if (!meta.width || !meta.height) {
        throw new AppError('PARSE_FAILED', 'Ukuran gambar masukan tidak terbaca.', undefined, 422);
      }

      const raw = await requestSvgFromModel(config, input, meta.width, meta.height, prompt);
      const normalized = normalizeSvg(raw, { padRatio: 0.015 });
      if (normalized.removedRaster) {
        notes.push('Elemen raster dari model dihapus agar PDF tetap murni vektor.');
      }

      svg = normalized.svg;
      width = normalized.width;
      height = normalized.height;
      engine = `${config.model}, protokol ${config.protocol}`;
    } else if (source.svg) {
      svg = source.svg;
      width = source.width;
      height = source.height;
      engine = 'Vektor sumber dipakai langsung';
    } else {
      const traced = await traceToSvg(source.png);
      if (traced.inverted) {
        notes.push('Latar gelap terdeteksi, gambar dibalik sebelum dijejak.');
      }
      notes.push(`Ambang jejak ${traced.threshold}, tanpa penskalaan ulang garis.`);

      svg = traced.svg;
      width = traced.width;
      height = traced.height;
      engine = 'Jejak vektor potrace';
    }

    const pdf = await buildPdf(svg, {
      width,
      height,
      title: titleBlockData.title.trim() || baseName(source.name),
      source: source.name,
      paper: paperName,
      orientation,
      titleBlock,
      titleBlockData,
    });

    const preview = await rasterizeSvg(svg, 1400);

    const payload: GenerateSuccess = {
      ok: true,
      pdfBase64: pdf.toString('base64'),
      fileName: `${baseName(source.name)}-${paperName}-${orientation === 'portrait' ? 'potret' : 'lanskap'}.pdf`,
      preview: `data:image/png;base64,${preview.png.toString('base64')}`,
      previewWidth: preview.width,
      previewHeight: preview.height,
      mode,
      engine,
      notes: [...new Set(notes)],
      source: {
        name: source.name,
        kindLabel: source.kindLabel,
        size: source.size,
        width: source.width,
        height: source.height,
      },
      page: {
        name: sheet.name,
        paper: paperName,
        orientation,
        width: sheet.width,
        height: sheet.height,
        titleBlock,
      },
    };

    return Response.json(payload);
  } catch (error) {
    const { status, body } = toErrorPayload(error);
    return Response.json(body satisfies GenerateFailure, { status });
  }
}

import type { DielineSpec } from '@/types/dieline';
import type { DielineGeometry } from '@/lib/geometry';
import { buildDielinePdf, type PdfOptions } from './pdf';
import { buildDielineDxf } from './dxf';
import { buildDielinePng } from './png';
import { buildDielineSvg, type RenderOptions } from './svg';
import { PAGE } from '@/lib/geometry/config';
import type { PaperName } from '@/lib/geometry/config';

export type ExportFormat = 'svg' | 'pdf' | 'dxf' | 'png';

export const EXPORT_FORMATS: ExportFormat[] = ['svg', 'pdf', 'dxf', 'png'];

export type ExportRequest = RenderOptions & {
  format: ExportFormat;
  paper: PaperName;
  fit: '1:1' | 'fit';
};

export function boxName(spec: DielineSpec): string {
  const source = spec.titleBlock.title || spec.titleBlock.company || 'dieline';
  const slug = source
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'dieline';
}

/** `{namaKotak}_dieline_v{n}.{ext}` (PRD FR-6). */
export function exportFileName(spec: DielineSpec, revision: number, format: ExportFormat): string {
  return `${boxName(spec)}_dieline_v${Math.max(1, Math.round(revision))}.${format}`;
}

export const MIME_BY_FORMAT: Record<ExportFormat, string> = {
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  dxf: 'application/dxf',
  png: 'image/png',
};

export async function buildExport(
  geometry: DielineGeometry,
  spec: DielineSpec,
  request: ExportRequest,
): Promise<{ data: Buffer; mime: string; fileName: string; revision: number }> {
  const { format, paper, fit, ...render } = request;
  let data: Buffer;

  switch (format) {
    case 'svg':
      data = Buffer.from(buildDielineSvg(geometry, spec, render).svg, 'utf8');
      break;
    case 'pdf':
      data = await buildDielinePdf(geometry, spec, { ...render, paper, fit } as PdfOptions);
      break;
    case 'dxf':
      data = Buffer.from(buildDielineDxf(geometry, spec, render), 'utf8');
      break;
    case 'png':
      data = buildDielinePng(geometry, spec, { ...render, paper, fit });
      break;
    default:
      throw new Error(`Unsupported export format: ${String(format)}`);
  }

  return { data, mime: MIME_BY_FORMAT[format], fileName: exportFileName(spec, 1, format), revision: 1 };
}

export { PAGE };

import sharp from 'sharp';
import { AppError } from './errors';

const BLOCKED_TAGS = 'script|foreignObject|iframe|object|embed|canvas|video|audio';

export type NormalizedSvg = { svg: string; width: number; height: number; removedRaster: boolean };

function attr(tag: string, name: string): string | null {
  const pattern = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = tag.match(pattern);
  if (!match) return null;
  return match[2] ?? match[3] ?? match[4] ?? null;
}

function toNumber(value: string | null): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.endsWith('%')) return null;
  const parsed = Number.parseFloat(trimmed.replace(/px$/i, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

export function sanitizeSvg(input: string): { svg: string; removedRaster: boolean } {
  let svg = input;
  let removedRaster = false;

  svg = svg.replace(new RegExp(`<\\s*(${BLOCKED_TAGS})\\b[\\s\\S]*?<\\s*\\/\\s*\\1\\s*>`, 'gi'), '');
  svg = svg.replace(new RegExp(`<\\s*(${BLOCKED_TAGS})\\b[^>]*\\/?>`, 'gi'), '');
  svg = svg.replace(/<style\b[\s\S]*?<\s*\/\s*style\s*>/gi, '');

  if (/<\s*image\b/i.test(svg)) removedRaster = true;
  svg = svg.replace(/<\s*image\b[\s\S]*?(\/>|<\s*\/\s*image\s*>)/gi, '');

  svg = svg.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  svg = svg.replace(/(href|xlink:href)\s*=\s*("javascript:[^"]*"|'javascript:[^']*')/gi, '');

  return { svg, removedRaster };
}

/**
 * Extracts a single SVG root, removes unsafe or raster content, and forces a
 * numeric width/height plus a viewBox so the PDF writer can place it exactly.
 */
export function normalizeSvg(input: string, options: { padRatio?: number } = {}): NormalizedSvg {
  const start = input.search(/<svg\b/i);
  const end = input.toLowerCase().lastIndexOf('</svg>');
  if (start === -1 || end === -1) {
    throw new AppError(
      'AI_INVALID_SVG',
      'Model tidak mengembalikan elemen SVG yang utuh.',
      'Ulangi proses, atau pilih mode Jejak vektor yang tidak bergantung pada model.',
      422,
    );
  }

  const raw = input.slice(start, end + 6);
  const { svg: cleaned, removedRaster } = sanitizeSvg(raw);

  const rootMatch = cleaned.match(/<svg\b[^>]*>/i);
  if (!rootMatch) {
    throw new AppError('AI_INVALID_SVG', 'Elemen SVG tidak bisa dibaca.', undefined, 422);
  }

  const root = rootMatch[0];
  const viewBox = attr(root, 'viewBox');
  const parts = viewBox?.split(/[\s,]+/).map((n) => Number.parseFloat(n));
  const hasViewBox = Boolean(
    parts && parts.length === 4 && parts.every((n) => Number.isFinite(n)) && parts[2] > 0 && parts[3] > 0,
  );

  const minX = hasViewBox ? parts![0] : 0;
  const minY = hasViewBox ? parts![1] : 0;
  const attrWidth = toNumber(attr(root, 'width'));
  const attrHeight = toNumber(attr(root, 'height'));
  let width = attrWidth && attrHeight ? attrWidth : null;
  let height = attrWidth && attrHeight ? attrHeight : null;

  if ((!width || !height) && hasViewBox && parts![2] > 0 && parts![3] > 0) {
    width = parts![2];
    height = parts![3];
  }

  if (!width || !height || width <= 0 || height <= 0) {
    throw new AppError(
      'AI_INVALID_SVG',
      'SVG tidak punya ukuran atau viewBox yang bisa dipakai.',
      'Model perlu mengembalikan atribut width, height, dan viewBox.',
      422,
    );
  }

  if (width > 100000 || height > 100000) {
    throw new AppError('AI_INVALID_SVG', 'Ukuran SVG di luar batas yang wajar.', undefined, 422);
  }

  const baseWidth = hasViewBox ? parts![2] : width;
  const baseHeight = hasViewBox ? parts![3] : height;

  // Strokes centred on the viewBox edge lose half their width, or disappear.
  // A proportional inset keeps every line inside the page.
  const padRatio = options.padRatio ?? 0;
  const pad = padRatio > 0 ? Math.max(baseWidth, baseHeight) * padRatio : 0;
  const boxX = minX - pad;
  const boxY = minY - pad;
  const boxWidth = baseWidth + pad * 2;
  const boxHeight = baseHeight + pad * 2;
  const viewBoxValue = `${boxX} ${boxY} ${boxWidth} ${boxHeight}`;
  const inner = cleaned.slice(rootMatch.index! + root.length);

  // CAD viewBoxes are often 100 units wide, which renders hairline strokes and
  // a tiny preview. Scaling the viewport (not the geometry) keeps vectors exact.
  const longest = Math.max(baseWidth, baseHeight);
  const boost = longest > 0 && longest < 600 ? 1200 / longest : 1;
  const displayWidth = Math.round((width + pad * 2) * boost * 100) / 100;
  const displayHeight = Math.round((height + pad * 2) * boost * 100) / 100;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${displayWidth}" height="${displayHeight}" viewBox="${viewBoxValue}">${inner}`;

  return { svg, width: displayWidth, height: displayHeight, removedRaster };
}

export async function rasterizeSvg(
  svg: string,
  maxWidth = 1400,
): Promise<{ png: Buffer; width: number; height: number }> {
  const root = svg.match(/<svg\b[^>]*>/i)?.[0] ?? '';
  const width = toNumber(attr(root, 'width')) ?? 1000;
  const height = toNumber(attr(root, 'height')) ?? 1000;

  try {
    const { data, info } = await sharp(Buffer.from(svg), { density: 96 })
      .resize({ width: Math.min(Math.round(maxWidth), Math.round(width)), withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .png()
      .toBuffer({ resolveWithObject: true });

    return { png: data, width: info.width, height: info.height };
  } catch (error) {
    console.error('[svg] rasterize failed', error);
    throw new AppError(
      'SVG_RENDER_FAILED',
      'Isi SVG tidak bisa digambar ulang.',
      'Coba mode Jejak vektor, atau ulangi dengan prompt yang lebih sederhana.',
      422,
    );
  }
}

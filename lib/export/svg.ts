import type { DielineSpec } from '@/types/dieline';
import { assumptionFields } from '@/types/dieline';
import { buildDieline, type Dimension, type DielineGeometry, type Pt, type Rect } from '@/lib/geometry';
import { DIMENSION, PAGE, STYLE } from '@/lib/geometry/config';
import type { PaperName } from '@/lib/geometry/config';

/**
 * SVG renderer for the dieline. Pure string generation so the same code serves
 * the browser preview, the SVG download and the PNG rasteriser.
 *
 * Coordinates are millimetres; the page uses a 1:1 millimetre viewBox, so a
 * 1 pt stroke is always stroke-width = 0.3528 user units.
 */

export type RenderOptions = {
  dimensions: boolean;
  safeGuides: boolean;
  printAreas: boolean;
  titleBlock: boolean;
  textScale: number;
  /** Output millimetres per model millimetre (1 for the 1:1 SVG page). */
  scale: number;
};

export const DEFAULT_RENDER_OPTIONS: RenderOptions = {
  dimensions: true,
  safeGuides: true,
  printAreas: true,
  titleBlock: true,
  textScale: 1,
  scale: 1,
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function num(value: number): string {
  return (Math.round(value * 1000) / 1000).toString();
}

export function formatValue(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, '');
}

function arrowPolygon(tipX: number, tipY: number, dirX: number, dirY: number, size: number): string {
  const backX = tipX - dirX * size;
  const backY = tipY - dirY * size;
  const px = -dirY;
  const py = dirX;
  const half = size * 0.3;
  return `${num(tipX)},${num(tipY)} ${num(backX + px * half)},${num(backY + py * half)} ${num(backX - px * half)},${num(backY - py * half)}`;
}

/** One CAD-style linear dimension with extension lines, arrows and value. */
function dimensionMarkup(dim: Dimension, scale: number, textScale: number): string {
  const toModel = 1 / scale;
  const fontSize = DIMENSION.textMm * textScale * toModel;
  const arrow = DIMENSION.arrowMm * toModel;
  const overshoot = DIMENSION.extensionOvershootMm * toModel;
  const short = dim.value < DIMENSION.shortThresholdMm;
  const text = `${formatValue(dim.value)}${dim.label ? ` (${dim.label})` : ''}${dim.assumed ? ' *' : ''}`;
  const stroke = `stroke="${STYLE.dimension}" stroke-width="${num(STYLE.lineWidthMm * toModel)}" fill="none"`;
  const parts: string[] = [];

  if (dim.direction === 'horizontal') {
    const y = dim.line;
    const x1 = Math.min(dim.from.x, dim.to.x);
    const x2 = Math.max(dim.from.x, dim.to.x);
    const dir = Math.sign(y - dim.from.y) || -1;

    parts.push(
      `<line x1="${num(x1)}" y1="${num(dim.from.y)}" x2="${num(x1)}" y2="${num(y + dir * overshoot)}" ${stroke}/>`,
      `<line x1="${num(x2)}" y1="${num(dim.to.y)}" x2="${num(x2)}" y2="${num(y + dir * overshoot)}" ${stroke}/>`,
    );

    const start = short ? x1 - arrow * 2 : x1;
    const end = short ? x2 + arrow * 2 : x2;
    parts.push(`<line x1="${num(start)}" y1="${num(y)}" x2="${num(end)}" y2="${num(y)}" ${stroke}/>`);

    parts.push(
      `<polygon points="${arrowPolygon(x1, y, short ? 1 : -1, 0, arrow)}" fill="${STYLE.dimension}"/>`,
      `<polygon points="${arrowPolygon(x2, y, short ? -1 : 1, 0, arrow)}" fill="${STYLE.dimension}"/>`,
    );

    const textX = short ? x2 + arrow * 2.6 : (x1 + x2) / 2;
    const textY = y - fontSize * 0.42;
    parts.push(
      `<text x="${num(textX)}" y="${num(textY)}" font-family="Helvetica, Arial, sans-serif" font-size="${num(fontSize)}" fill="${STYLE.dimension}" text-anchor="${short ? 'start' : 'middle'}">${escapeXml(text)}</text>`,
    );
    return parts.join('');
  }

  const x = dim.line;
  const y1 = Math.min(dim.from.y, dim.to.y);
  const y2 = Math.max(dim.from.y, dim.to.y);
  const dir = Math.sign(x - dim.from.x) || -1;

  parts.push(
    `<line x1="${num(dim.from.x)}" y1="${num(y1)}" x2="${num(x + dir * overshoot)}" y2="${num(y1)}" ${stroke}/>`,
    `<line x1="${num(dim.to.x)}" y1="${num(y2)}" x2="${num(x + dir * overshoot)}" y2="${num(y2)}" ${stroke}/>`,
  );

  const start = short ? y1 - arrow * 2 : y1;
  const end = short ? y2 + arrow * 2 : y2;
  parts.push(`<line x1="${num(x)}" y1="${num(start)}" x2="${num(x)}" y2="${num(end)}" ${stroke}/>`);

  parts.push(
    `<polygon points="${arrowPolygon(x, y1, 0, short ? 1 : -1, arrow)}" fill="${STYLE.dimension}"/>`,
    `<polygon points="${arrowPolygon(x, y2, 0, short ? -1 : 1, arrow)}" fill="${STYLE.dimension}"/>`,
  );

  const midY = (y1 + y2) / 2;
  const textX = short ? x - fontSize * 0.42 : x - fontSize * 0.42;
  const textY = short ? y2 + arrow * 2.6 : midY;
  parts.push(
    `<text x="${num(textX)}" y="${num(textY)}" font-family="Helvetica, Arial, sans-serif" font-size="${num(fontSize)}" fill="${STYLE.dimension}" text-anchor="middle" transform="rotate(-90 ${num(textX)} ${num(textY)})">${escapeXml(text)}</text>`,
  );
  return parts.join('');
}

function clipText(value: string, widthMm: number, fontSize: number): string {
  const maxChars = Math.max(3, Math.floor(widthMm / (fontSize * 0.52)));
  return value.length > maxChars ? `${value.slice(0, maxChars - 1)}…` : value;
}

type TitleRow = [string, string, string, string];

function titleRows(spec: DielineSpec): TitleRow[] {
  const block = spec.titleBlock;
  const weight = block.grossWeightKg !== null ? `${formatValue(block.grossWeightKg)} kg` : '';
  const volume = block.volumeM3 !== null ? `${formatValue(block.volumeM3)} m³` : '';
  const pallet = block.pallet;
  return [
    ['COMPANY', block.company, 'TITLE', block.title],
    ['STATUS', block.status, 'DATE', block.date],
    ['PREPARED BY', block.preparedBy, 'CHECKED BY', block.checkedBy],
    ['INNER DIM', block.innerDim, 'OUTER DIM', block.outerDim],
    ['MATERIAL', block.material, 'FLUTE', block.flute],
    ['TYPE', block.type, 'UNIT', block.unit],
    ['G. WEIGHT', weight, 'VOLUME', volume],
    ['PALLET', pallet.size, 'MAX STACK', pallet.maxStack !== null ? String(pallet.maxStack) : ''],
    [
      'PER TIER',
      pallet.cartonPerTier !== null ? String(pallet.cartonPerTier) : '',
      'PER PALLET',
      pallet.cartonPerPallet !== null ? String(pallet.cartonPerPallet) : '',
    ],
    ['NOTES', block.notes.join(' · '), '', ''],
  ];
}

/** Title block table. Returns the markup and the height it occupies. */
export function titleBlockMarkup(
  spec: DielineSpec,
  x: number,
  y: number,
  width: number,
): { markup: string; height: number } {
  const rowHeight = PAGE.titleBlockRowMm;
  const rows = titleRows(spec);
  const height = rows.length * rowHeight;
  const labelWidth = width * 0.19;
  const valueWidth = width * 0.31;
  const half = width / 2;
  const fontSize = 2.7;
  const labelSize = 2.1;
  const stroke = `stroke="${STYLE.titleBlock}" stroke-width="${num(STYLE.lineWidthMm)}" fill="none"`;

  const parts: string[] = [
    `<rect x="${num(x)}" y="${num(y)}" width="${num(width)}" height="${num(height)}" ${stroke}/>`,
    `<line x1="${num(x + labelWidth)}" y1="${num(y)}" x2="${num(x + labelWidth)}" y2="${num(y + height)}" ${stroke}/>`,
    `<line x1="${num(x + half)}" y1="${num(y)}" x2="${num(x + half)}" y2="${num(y + height)}" ${stroke}/>`,
    `<line x1="${num(x + half + labelWidth)}" y1="${num(y)}" x2="${num(x + half + labelWidth)}" y2="${num(y + height)}" ${stroke}/>`,
  ];

  rows.forEach((row, index) => {
    const top = y + index * rowHeight;
    if (index > 0) {
      parts.push(
        `<line x1="${num(x)}" y1="${num(top)}" x2="${num(x + width)}" y2="${num(top)}" ${stroke}/>`,
      );
    }
    const cells: Array<{ label: string; value: string; x: number; width: number }> = [
      { label: row[0], value: row[1], x, width: labelWidth + valueWidth },
      { label: row[2], value: row[3], x: x + half, width: labelWidth + valueWidth },
    ];

    cells.forEach((cell) => {
      if (cell.label) {
        parts.push(
          `<text x="${num(cell.x + 1.6)}" y="${num(top + 2.7)}" font-family="Helvetica, Arial, sans-serif" font-size="${labelSize}" fill="${STYLE.titleBlock}" letter-spacing="0.25">${escapeXml(cell.label)}</text>`,
        );
      }
      if (cell.value) {
        parts.push(
          `<text x="${num(cell.x + labelWidth + 1.6)}" y="${num(top + rowHeight / 2 + fontSize * 0.35)}" font-family="Helvetica, Arial, sans-serif" font-size="${fontSize}" fill="${STYLE.titleBlock}">${escapeXml(clipText(cell.value, valueWidth - 3.2, fontSize))}</text>`,
        );
      }
    });
  });

  return { markup: parts.join(''), height };
}

function rectMarkup(
  rect: Rect,
  className: string,
  dash: readonly number[] | null,
  stroke: string,
  width: number,
): string {
  return `<rect class="${className}" x="${num(rect.x)}" y="${num(rect.y)}" width="${num(rect.width)}" height="${num(rect.height)}" fill="none" stroke="${stroke}" stroke-width="${num(width)}"${dash ? ` stroke-dasharray="${dash.join(' ')}"` : ''}/>`;
}

/**
 * Drawing content only (model coordinates). The caller places it on a page.
 */
export function renderDieline(
  geometry: DielineGeometry,
  spec: DielineSpec,
  options: RenderOptions,
  titleBlockPosition?: Pt,
): { markup: string; titleBlockHeight: number } {
  const { scale, textScale } = options;
  const lw = STYLE.lineWidthMm / scale;
  const layers: string[] = [];
  let titleBlockHeight = 0;

  // Guides and print areas share the single GUIDE layer required by the PRD.
  const guideParts: string[] = [];

  if (options.safeGuides) {
    for (const guide of geometry.guides) {
      guideParts.push(rectMarkup(guide, 'guide', STYLE.guideDashMm, STYLE.guide, lw));
    }
  }

  if (options.printAreas) {
    for (const area of geometry.printAreas) {
      guideParts.push(rectMarkup(area, 'print-area', STYLE.printAreaDashMm, STYLE.guide, lw));
      guideParts.push(
        `<text x="${num(area.x + 2)}" y="${num(area.y + 2.6)}" font-family="Helvetica, Arial, sans-serif" font-size="${num(2.2 / scale)}" fill="${STYLE.guide}">${escapeXml(area.label)}</text>`,
      );
    }
  }

  if (guideParts.length > 0) {
    layers.push(
      `<g id="GUIDE" data-layer="GUIDE" inkscape:groupmode="layer" inkscape:label="GUIDE">${guideParts.join('')}</g>`,
    );
  }

  const cut = geometry.cutPaths
    .map((path) => {
      const d = path.map((point, index) => `${index === 0 ? 'M' : 'L'} ${num(point.x)} ${num(point.y)}`).join(' ');
      return `<path d="${d} Z" fill="none" stroke="${STYLE.cut}" stroke-width="${num(lw)}" stroke-linejoin="miter" stroke-linecap="square"/>`;
    })
    .join('');
  layers.push(`<g id="CUT" data-layer="CUT" inkscape:groupmode="layer" inkscape:label="CUT">${cut}</g>`);

  const crease = geometry.creasePaths
    .map(
      (segment) =>
        `<line x1="${num(segment.x1)}" y1="${num(segment.y1)}" x2="${num(segment.x2)}" y2="${num(segment.y2)}" stroke="${STYLE.crease}" stroke-width="${num(lw)}" stroke-dasharray="${STYLE.creaseDashMm.join(' ')}"/>`,
    )
    .join('');
  layers.push(
    `<g id="CREASE" data-layer="CREASE" inkscape:groupmode="layer" inkscape:label="CREASE">${crease}</g>`,
  );

  if (options.dimensions) {
    const dims = geometry.dimensions.map((dim) => dimensionMarkup(dim, scale, textScale)).join('');
    // FR-8: assumed values are named on the drawing itself, not only in metadata.
    const assumedFields = assumptionFields(spec).slice(0, 4);
    const assumed = assumedFields.length
      ? `<text x="0" y="${num(geometry.height + 9)}" font-family="Helvetica, Arial, sans-serif" font-size="${num(DIMENSION.textMm * textScale / scale)}" fill="${STYLE.dimension}">* asumsi / assumed: ${escapeXml(assumedFields.join(', '))}</text>`
      : '';
    layers.push(
      `<g id="DIMENSIONS" data-layer="DIMENSIONS" inkscape:groupmode="layer" inkscape:label="DIMENSIONS">${dims}${assumed}</g>`,
    );
  }

  if (options.titleBlock) {
    const position = titleBlockPosition ?? { x: 0, y: geometry.height + 14 };
    const block = titleBlockMarkup(spec, position.x, position.y, PAGE.titleBlockWidthMm);
    titleBlockHeight = block.height;
    layers.push(
      `<g id="TITLEBLOCK" data-layer="TITLEBLOCK" inkscape:groupmode="layer" inkscape:label="TITLEBLOCK">${block.markup}</g>`,
    );
  }

  return { markup: layers.join(''), titleBlockHeight };
}

/** Bounding box of every drawn element, used to size pages and previews. */
export function contentBounds(
  geometry: DielineGeometry,
  spec: DielineSpec,
  options: RenderOptions,
): Rect {
  let minX = 0;
  let minY = 0;
  let maxX = geometry.width;
  let maxY = geometry.height;

  if (options.dimensions) {
    // `line` is a Y for horizontal dimensions and an X for vertical ones; mixing
    // the two axes would blow the page up to a square.
    const pad = 14;
    for (const dim of geometry.dimensions) {
      if (dim.direction === 'horizontal') {
        minX = Math.min(minX, dim.from.x, dim.to.x);
        maxX = Math.max(maxX, dim.from.x, dim.to.x);
        minY = Math.min(minY, dim.line - pad);
        maxY = Math.max(maxY, dim.line + pad);
      } else {
        minY = Math.min(minY, dim.from.y, dim.to.y);
        maxY = Math.max(maxY, dim.from.y, dim.to.y);
        minX = Math.min(minX, dim.line - pad);
        maxX = Math.max(maxX, dim.line + pad);
      }
    }
    // Room for the assumption legend below the blank.
    maxY = Math.max(maxY, geometry.height + 14);
  }

  if (options.titleBlock) {
    maxX = Math.max(maxX, PAGE.titleBlockWidthMm);
    maxY = Math.max(maxY, geometry.height + 14 + titleRows(spec).length * PAGE.titleBlockRowMm);
  }

  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export type SvgDocument = { svg: string; widthMm: number; heightMm: number };

/** Standalone SVG page: white background, 1 pt lines, named layers. */
export function buildDielineSvg(
  geometry: DielineGeometry,
  spec: DielineSpec,
  options: Partial<RenderOptions> = {},
): SvgDocument {
  const merged: RenderOptions = { ...DEFAULT_RENDER_OPTIONS, ...options, scale: 1 };
  const bounds = contentBounds(geometry, spec, merged);
  const pad = DIMENSION.contentPadMm;
  const widthMm = bounds.width + pad * 2;
  const heightMm = bounds.height + pad * 2;

  const titleBlockPosition: Pt = {
    x: bounds.x + bounds.width - PAGE.titleBlockWidthMm,
    y: bounds.y + bounds.height - titleRows(spec).length * PAGE.titleBlockRowMm,
  };

  const { markup } = renderDieline(geometry, spec, merged, titleBlockPosition);

  const assumed = [
    ...new Set([
      ...assumptionFields(spec),
      ...geometry.dimensions.filter((dim) => dim.assumed).map((dim) => dim.label ?? 'dimension'),
    ]),
  ];

  const metadata = {
    generator: 'Dieline AI Converter',
    unit: 'mm',
    boxType: spec.boxType,
    width: geometry.width,
    height: geometry.height,
    assumedFields: assumed,
    lineWidth: '1pt',
    model: spec.titleBlock.title || 'RSC dieline',
  };

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${num(widthMm)}mm" height="${num(heightMm)}mm" viewBox="0 0 ${num(widthMm)} ${num(heightMm)}">`,
    `<title>${escapeXml(spec.titleBlock.title || 'RSC dieline')}</title>`,
    `<metadata>${escapeXml(JSON.stringify(metadata))}</metadata>`,
    `<rect width="${num(widthMm)}" height="${num(heightMm)}" fill="${STYLE.background}"/>`,
    `<g transform="translate(${num(pad - bounds.x)} ${num(pad - bounds.y)})">${markup}</g>`,
    '</svg>',
  ].join('');

  return { svg, widthMm, heightMm };
}

/**
 * Paper-sized SVG: the drawing is scaled onto A3/A4 with the title block printed
 * at page scale, exactly like the PDF. Used for PNG rasterising.
 */
export function buildPageSvg(
  geometry: DielineGeometry,
  spec: DielineSpec,
  options: RenderOptions & { paper: PaperName; fit: '1:1' | 'fit' },
): SvgDocument {
  const paper = PAGE.paper[options.paper];
  const margin = PAGE.marginMm;
  const blockHeight = options.titleBlock ? 10 * PAGE.titleBlockRowMm : 0;
  const bounds = contentBounds(geometry, spec, { ...options, titleBlock: false, scale: 1 });
  const availableWidth = paper.width - margin * 2;
  const availableHeight = paper.height - margin * 2 - blockHeight - 3;

  let scale =
    options.fit === '1:1'
      ? 1
      : Math.min(availableWidth / bounds.width, availableHeight / bounds.height);
  if (options.fit === '1:1' && (bounds.width > availableWidth || bounds.height > availableHeight)) {
    scale = Math.min(availableWidth / bounds.width, availableHeight / bounds.height);
  }

  const drawWidth = bounds.width * scale;
  const drawHeight = bounds.height * scale;
  const offsetX = margin + (availableWidth - drawWidth) / 2;
  const offsetY = margin + (availableHeight - drawHeight) / 2;

  const { markup } = renderDieline(geometry, spec, {
    ...options,
    titleBlock: false,
    scale,
  });

  const titleBlock = options.titleBlock
    ? `<g id="TITLEBLOCK" data-layer="TITLEBLOCK" inkscape:groupmode="layer" inkscape:label="TITLEBLOCK">${titleBlockMarkup(
        spec,
        paper.width - margin - PAGE.titleBlockWidthMm,
        paper.height - margin - blockHeight,
        PAGE.titleBlockWidthMm,
      ).markup}</g>`
    : '';

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${num(paper.width)}mm" height="${num(paper.height)}mm" viewBox="0 0 ${num(paper.width)} ${num(paper.height)}">`,
    `<title>${escapeXml(spec.titleBlock.title || 'RSC dieline')}</title>`,
    `<rect width="${num(paper.width)}" height="${num(paper.height)}" fill="${STYLE.background}"/>`,
    `<g transform="translate(${num(offsetX - bounds.x * scale)} ${num(offsetY - bounds.y * scale)}) scale(${num(scale)})">${markup}</g>`,
    titleBlock,
    '</svg>',
  ].join('');

  return { svg, widthMm: paper.width, heightMm: paper.height };
}

export { buildDieline };

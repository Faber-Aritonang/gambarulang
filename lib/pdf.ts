import PDFDocument from 'pdfkit';
import SVGtoPDF from 'svg-to-pdfkit';
import { AppError } from './errors';

export type PaperName = 'A4' | 'A3' | 'A2' | 'A1' | 'A0';
export type Orientation = 'landscape' | 'portrait';

// ISO A-series in millimetres (portrait). One millimetre is 2.834645 pt.
const PAPER_MM: Record<PaperName, { short: number; long: number }> = {
  A4: { short: 210, long: 297 },
  A3: { short: 297, long: 420 },
  A2: { short: 420, long: 594 },
  A1: { short: 594, long: 841 },
  A0: { short: 841, long: 1189 },
};

const MM = 2.834645669;
const round = (value: number) => Math.round(value * 100) / 100;

export const DEFAULT_PAPER: PaperName = 'A3';
export const DEFAULT_ORIENTATION: Orientation = 'landscape';

export function resolvePaper(value: unknown): PaperName {
  const key = String(value ?? '').toUpperCase();
  return Object.hasOwn(PAPER_MM, key) ? (key as PaperName) : DEFAULT_PAPER;
}

export function resolveOrientation(value: unknown): Orientation {
  return String(value ?? '').toLowerCase() === 'portrait' ? 'portrait' : DEFAULT_ORIENTATION;
}

export function sheetSize(paper: PaperName, orientation: Orientation) {
  const { short, long } = PAPER_MM[paper];
  const width = (orientation === 'portrait' ? short : long) * MM;
  const height = (orientation === 'portrait' ? long : short) * MM;

  return {
    paper,
    orientation,
    name: `${paper} ${orientation === 'portrait' ? 'potret' : 'lanskap'}`,
    width: round(width),
    height: round(height),
  };
}

export type TitleBlockData = {
  project?: string;
  title?: string;
  number?: string;
  author?: string;
  scale?: string;
  revision?: string;
  date?: string;
};

type ResolvedTitleBlock = {
  project: string;
  title: string;
  number: string;
  author: string;
  scale: string;
  revision: string;
  date: string;
};

const EMPTY = '—';

function clean(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function formatDate(value: unknown): string {
  const raw = clean(value, 10);
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return `${iso[3]}.${iso[2]}.${iso[1]}`;

  const today = new Date();
  const day = String(today.getDate()).padStart(2, '0');
  const month = String(today.getMonth() + 1).padStart(2, '0');
  return `${day}.${month}.${today.getFullYear()}`;
}

export function resolveTitleBlock(data: TitleBlockData, fallbackTitle: string): ResolvedTitleBlock {
  return {
    project: clean(data.project, 60) || EMPTY,
    title: clean(data.title, 80) || fallbackTitle,
    number: clean(data.number, 24) || EMPTY,
    author: clean(data.author, 40) || EMPTY,
    scale: clean(data.scale, 16) || 'NTS',
    revision: clean(data.revision, 8) || EMPTY,
    date: formatDate(data.date),
  };
}

const MARGIN = 34; // 12 mm
const BLOCK_GAP = 14;
const BLOCK_HEIGHT = 84;
const STAMP_WIDTH = 96;

function fit(doc: PDFKit.PDFDocument, value: string, maxWidth: number, font: string, size: number): string {
  doc.font(font).fontSize(size);
  if (doc.widthOfString(value) <= maxWidth) return value;

  let text = value;
  while (text.length > 2 && doc.widthOfString(`${text}…`) > maxWidth) {
    text = text.slice(0, -1);
  }
  return `${text}…`;
}

function drawTitleBlock(
  doc: PDFKit.PDFDocument,
  block: { x: number; y: number; width: number; height: number },
  data: ResolvedTitleBlock & { sourceFile: string },
  sheet: { name: string },
) {
  const { x, y, width, height } = block;
  const pad = 7;
  const topRow = 17;
  const midRow = 41;
  const infoY = y + topRow + midRow;
  const dividerX = x + width - STAMP_WIDTH;

  doc.save();
  doc.fillColor('#17150f');
  doc.strokeColor('#17150f');
  doc.lineWidth(0.9);
  doc.rect(x, y, width, height).stroke();

  doc.lineWidth(0.6);
  doc.moveTo(x, y + topRow).lineTo(x + width, y + topRow).stroke();
  doc.moveTo(x, infoY).lineTo(x + width, infoY).stroke();
  doc.moveTo(dividerX, y + topRow).lineTo(dividerX, infoY).stroke();

  const topCells = [0.52, 0.3];
  let cursor = x;
  for (const share of topCells) {
    cursor += width * share;
    doc.moveTo(cursor, y).lineTo(cursor, y + topRow).stroke();
  }

  const infoCells = [0.3, 0.32, 0.16];
  cursor = x;
  for (const share of infoCells) {
    cursor += width * share;
    doc.moveTo(cursor, infoY).lineTo(cursor, y + height).stroke();
  }

  // Row 1: project, drawing number, revision.
  const top: Array<[string, string, number]> = [
    ['PROYEK', data.project, topCells[0]],
    ['NO. GAMBAR', data.number, topCells[1]],
    ['REVISI', data.revision, 1 - topCells[0] - topCells[1]],
  ];
  cursor = x;
  for (const [label, value, share] of top) {
    const cellWidth = width * share;
    doc.fillColor('#57504a').font('Helvetica').fontSize(5.2);
    doc.text(label, cursor + pad, y + 4, { lineBreak: false });
    doc.fillColor('#17150f').font('Helvetica').fontSize(7.4);
    doc.text(fit(doc, value, cellWidth - pad * 2, 'Helvetica', 7.4), cursor + pad, y + 8, {
      width: cellWidth - pad * 2,
      lineBreak: false,
    });
    cursor += cellWidth;
  }

  // Row 2: drawing title, plus the stamp column.
  const titleWidth = dividerX - x - pad * 2;
  doc.fillColor('#57504a').font('Helvetica').fontSize(5.2);
  doc.text('JUDUL GAMBAR', x + pad, y + topRow + 5, { lineBreak: false });
  doc.fillColor('#17150f').font('Helvetica-Bold').fontSize(11);
  doc.text(fit(doc, data.title, titleWidth, 'Helvetica-Bold', 11), x + pad, y + topRow + 13, {
    width: titleWidth,
    height: midRow - 20,
    lineGap: 1,
  });

  doc.fillColor('#57504a').font('Helvetica-Bold').fontSize(5.8);
  doc.text('MEJA GAMBAR', dividerX + 8, y + topRow + 5, { lineBreak: false });
  doc.font('Helvetica').fontSize(6);
  doc.text('Gambar teknik, vektor', dividerX + 8, y + topRow + 14, { width: STAMP_WIDTH - 14 });
  doc.text('Lembar 1 / 1', dividerX + 8, y + topRow + 23, { width: STAMP_WIDTH - 14 });
  doc.text(sheet.name, dividerX + 8, y + topRow + 32, { width: STAMP_WIDTH - 14 });

  // Row 3: author, source file, scale, date.
  const info: Array<[string, string, number]> = [
    ['DIGAMBAR', data.author, infoCells[0]],
    ['SUMBER', data.sourceFile, infoCells[1]],
    ['SKALA', data.scale, infoCells[2]],
    ['TANGGAL', data.date, 1 - infoCells[0] - infoCells[1] - infoCells[2]],
  ];
  cursor = x;
  for (const [label, value, share] of info) {
    const cellWidth = width * share;
    doc.fillColor('#57504a').font('Helvetica').fontSize(5.2);
    doc.text(label, cursor + pad, infoY + 5, { lineBreak: false });
    doc.fillColor('#17150f').font('Helvetica').fontSize(7.2);
    doc.text(fit(doc, value, cellWidth - pad * 2, 'Helvetica', 7.2), cursor + pad, infoY + 12, {
      width: cellWidth - pad * 2,
      lineBreak: false,
    });
    cursor += cellWidth;
  }

  doc.restore();
}

export async function buildPdf(
  svg: string,
  meta: {
    width: number;
    height: number;
    title: string;
    source: string;
    paper?: PaperName;
    orientation?: Orientation;
    titleBlock?: boolean;
    titleBlockData?: TitleBlockData;
  },
): Promise<Buffer> {
  const sheet = sheetSize(meta.paper ?? DEFAULT_PAPER, meta.orientation ?? DEFAULT_ORIENTATION);
  const withBlock = meta.titleBlock ?? false;

  try {
    const doc = new PDFDocument({
      size: [sheet.width, sheet.height],
      margin: 0,
      info: {
        Title: meta.title,
        Creator: 'Meja Gambar',
        Producer: 'Meja Gambar',
        Subject: `Gambar vektor dari ${meta.source}`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    const finished = new Promise<Buffer>((resolve, reject) => {
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });

    doc.rect(0, 0, sheet.width, sheet.height).fill('#ffffff');

    const blockWidth = Math.min(sheet.width - MARGIN * 2, 510);
    const block = {
      x: sheet.width - MARGIN - blockWidth,
      y: sheet.height - MARGIN - BLOCK_HEIGHT,
      width: blockWidth,
      height: BLOCK_HEIGHT,
    };

    // The drawing keeps clear of the title block instead of running under it.
    const areaBottom = withBlock ? block.y - BLOCK_GAP : sheet.height - MARGIN;
    const availableWidth = sheet.width - MARGIN * 2;
    const availableHeight = areaBottom - MARGIN;
    const scale = Math.min(availableWidth / meta.width, availableHeight / meta.height);
    const drawWidth = meta.width * scale;
    const drawHeight = meta.height * scale;
    const x = MARGIN + (availableWidth - drawWidth) / 2;
    const y = MARGIN + (availableHeight - drawHeight) / 2;

    SVGtoPDF(doc, svg, x, y, {
      width: drawWidth,
      height: drawHeight,
      preserveAspectRatio: 'xMidYMid meet',
      assumePt: false,
      fontCallback: (_family, bold, italic) => {
        if (bold && italic) return 'Helvetica-BoldOblique';
        if (bold) return 'Helvetica-Bold';
        if (italic) return 'Helvetica-Oblique';
        return 'Helvetica';
      },
    });

    if (withBlock) {
      const data = { ...resolveTitleBlock(meta.titleBlockData ?? {}, meta.title), sourceFile: meta.source };
      drawTitleBlock(doc, block, data, sheet);
    }

    doc.end();
    return await finished;
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[pdf] failed', error);
    throw new AppError('PDF_FAILED', 'PDF gagal disusun dari vektor hasil.', undefined, 500);
  }
}

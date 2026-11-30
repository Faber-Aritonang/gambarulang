import PDFDocument from 'pdfkit';
import type { DielineSpec } from '@/types/dieline';
import { contentBounds, formatValue, type RenderOptions } from './svg';
import type { DielineGeometry } from '@/lib/geometry';
import { PAGE, STYLE } from '@/lib/geometry/config';
import type { PaperName } from '@/lib/geometry/config';

const MM = 72 / 25.4;

export type PdfOptions = RenderOptions & {
  paper: PaperName;
  fit: '1:1' | 'fit';
};

const mmToPt = (value: number) => value * MM;

type Row = [string, string, string, string];

function titleRows(spec: DielineSpec): Row[] {
  const block = spec.titleBlock;
  const pallet = block.pallet;
  return [
    ['COMPANY', block.company, 'TITLE', block.title],
    ['STATUS', block.status, 'DATE', block.date],
    ['PREPARED BY', block.preparedBy, 'CHECKED BY', block.checkedBy],
    ['INNER DIM', block.innerDim, 'OUTER DIM', block.outerDim],
    ['MATERIAL', block.material, 'FLUTE', block.flute],
    ['TYPE', block.type, 'UNIT', block.unit],
    [
      'G. WEIGHT',
      block.grossWeightKg !== null ? `${formatValue(block.grossWeightKg)} kg` : '',
      'VOLUME',
      block.volumeM3 !== null ? `${formatValue(block.volumeM3)} m³` : '',
    ],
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

/** Grid first, then text: text calls must not disturb the stroke path. */
function drawTitleBlock(
  doc: PDFKit.PDFDocument,
  spec: DielineSpec,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const rows = titleRows(spec);
  const rowHeight = height / rows.length;
  const half = width / 2;
  const labelWidth = width * 0.19;

  doc.save();
  doc.lineWidth(1).strokeColor(STYLE.titleBlock);
  doc.rect(x, y, width, height).stroke();

  for (let index = 1; index < rows.length; index += 1) {
    const top = y + index * rowHeight;
    doc.moveTo(x, top).lineTo(x + width, top).stroke();
  }
  for (const columnX of [x + labelWidth, x + half, x + half + labelWidth]) {
    doc.moveTo(columnX, y).lineTo(columnX, y + height).stroke();
  }
  doc.restore();

  doc.fillColor(STYLE.titleBlock);
  rows.forEach((row, index) => {
    const top = y + index * rowHeight;
    const cells: Array<{ labelX: number; valueX: number; label: string; value: string }> = [
      { labelX: x + 3, valueX: x + labelWidth + 3, label: row[0], value: row[1] },
      { labelX: x + half + 3, valueX: x + half + labelWidth + 3, label: row[2], value: row[3] },
    ];

    for (const cell of cells) {
      if (cell.label) {
        doc.font('Helvetica').fontSize(5.6).fillColor(STYLE.titleBlock);
        doc.text(cell.label, cell.labelX, top + rowHeight / 2 + 2, { lineBreak: false });
      }
      if (cell.value) {
        doc.font('Helvetica').fontSize(7.4).fillColor(STYLE.titleBlock);
        doc.text(cell.value, cell.valueX, top + rowHeight / 2 - 1.6, {
          width: width / 2 - labelWidth - 6,
          height: rowHeight - 1,
          ellipsis: true,
        });
      }
    }
  });
}

export async function buildDielinePdf(
  geometry: DielineGeometry,
  spec: DielineSpec,
  options: PdfOptions,
): Promise<Buffer> {
  const paper = PAGE.paper[options.paper];
  const margin = PAGE.marginMm;
  const pageWidth = mmToPt(paper.width);
  const pageHeight = mmToPt(paper.height);

  const doc = new PDFDocument({
    size: [pageWidth, pageHeight],
    margin: 0,
    info: {
      Title: spec.titleBlock.title || 'RSC dieline',
      Author: 'Dieline AI Converter',
      Creator: 'Dieline AI Converter',
      Subject: 'Carton box dieline, units in millimetres',
    },
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
  });

  const blockHeight = options.titleBlock ? PAGE.titleBlockRowMm * 10 : 0;
  const bounds = contentBounds(geometry, spec, { ...options, titleBlock: false, scale: 1 });
  const availableWidth = paper.width - margin * 2;
  const availableHeight = paper.height - margin * 2 - (blockHeight > 0 ? blockHeight + 6 : 0);

  let mmPerModelMm = Math.min(availableWidth / bounds.width, availableHeight / bounds.height);
  if (options.fit === '1:1') {
    mmPerModelMm = 1;
    if (bounds.width > availableWidth + 0.5 || bounds.height > availableHeight + 0.5) {
      mmPerModelMm = Math.min(availableWidth / bounds.width, availableHeight / bounds.height);
    }
  }

  const drawWidth = bounds.width * mmPerModelMm;
  const drawHeight = bounds.height * mmPerModelMm;
  const offsetX = margin + (availableWidth - drawWidth) / 2;
  const offsetY = margin + (availableHeight - drawHeight) / 2;
  const pointsPerMm = mmPerModelMm * MM;

  doc.save();
  doc.translate(mmToPt(offsetX), mmToPt(offsetY));
  doc.scale(pointsPerMm);
  doc.lineJoin('miter').lineCap('square');

  /* guides */
  if (options.safeGuides) {
    doc.lineWidth(STYLE.lineWidthMm).strokeColor(STYLE.guide);
    doc.dash(4, { space: 3 });
    for (const guide of geometry.guides) {
      doc.rect(guide.x - bounds.x, guide.y - bounds.y, guide.width, guide.height).stroke();
    }
    if (options.printAreas) {
      doc.dash(2, { space: 2 });
      for (const area of geometry.printAreas) {
        doc.rect(area.x - bounds.x, area.y - bounds.y, area.width, area.height).stroke();
      }
    }
    doc.undash();
  }

  /* cut */
  doc.strokeColor(STYLE.cut).lineWidth(STYLE.lineWidthMm);
  for (const path of geometry.cutPaths) {
    path.forEach((point, index) => {
      if (index === 0) doc.moveTo(point.x - bounds.x, point.y - bounds.y);
      else doc.lineTo(point.x - bounds.x, point.y - bounds.y);
    });
    doc.closePath().stroke();
  }

  /* crease */
  doc.strokeColor(STYLE.crease).lineWidth(STYLE.lineWidthMm);
  doc.dash(6, { space: 3 });
  for (const crease of geometry.creasePaths) {
    doc
      .moveTo(crease.x1 - bounds.x, crease.y1 - bounds.y)
      .lineTo(crease.x2 - bounds.x, crease.y2 - bounds.y)
      .stroke();
  }
  doc.undash();

  /* dimensions */
  if (options.dimensions) {
    // Everything below is expressed in model millimetres, so it must be divided
    // by the page scale to keep a constant printed size.
    const toModel = 1 / mmPerModelMm;
    const fontSize = 3.4 * options.textScale * toModel;
    const arrow = 2.6 * toModel;
    const overshoot = 2 * toModel;

    doc.strokeColor(STYLE.dimension).lineWidth(STYLE.lineWidthMm * toModel);

    for (const dim of geometry.dimensions) {
      const short = dim.value < 60;
      const label = `${formatValue(dim.value)}${dim.label ? ` (${dim.label})` : ''}${dim.assumed ? ' *' : ''}`;

      if (dim.direction === 'horizontal') {
        const y = dim.line - bounds.y;
        const x1 = Math.min(dim.from.x, dim.to.x) - bounds.x;
        const x2 = Math.max(dim.from.x, dim.to.x) - bounds.x;
        const dir = Math.sign(dim.line - dim.from.y) || -1;

        doc
          .moveTo(x1, dim.from.y - bounds.y)
          .lineTo(x1, y + dir * overshoot)
          .stroke();
        doc
          .moveTo(x2, dim.to.y - bounds.y)
          .lineTo(x2, y + dir * overshoot)
          .stroke();

        const start = short ? x1 - arrow * 2 : x1;
        const end = short ? x2 + arrow * 2 : x2;
        doc.moveTo(start, y).lineTo(end, y).stroke();

        const triangle = (tip: number, direction: number) => {
          doc
            .moveTo(tip, y)
            .lineTo(tip - direction * arrow, y - arrow * 0.3)
            .lineTo(tip - direction * arrow, y + arrow * 0.3)
            .closePath()
            .fillColor(STYLE.dimension)
            .fill();
        };
        triangle(x1, short ? -1 : 1);
        triangle(x2, short ? 1 : -1);

        doc.font('Helvetica').fontSize(fontSize).fillColor(STYLE.dimension);
        const textY = y - fontSize * 1.25;
        if (short) {
          doc.text(label, x2 + arrow * 2.2, y - fontSize * 0.4, { lineBreak: false });
        } else {
          doc.text(label, x1, textY, {
            width: x2 - x1,
            align: 'center',
            lineBreak: false,
          });
        }
      } else {
        const x = dim.line - bounds.x;
        const y1 = Math.min(dim.from.y, dim.to.y) - bounds.y;
        const y2 = Math.max(dim.from.y, dim.to.y) - bounds.y;
        const dir = Math.sign(dim.line - dim.from.x) || -1;

        doc
          .moveTo(dim.from.x - bounds.x, y1)
          .lineTo(x + dir * overshoot, y1)
          .stroke();
        doc
          .moveTo(dim.to.x - bounds.x, y2)
          .lineTo(x + dir * overshoot, y2)
          .stroke();

        const start = short ? y1 - arrow * 2 : y1;
        const end = short ? y2 + arrow * 2 : y2;
        doc.moveTo(x, start).lineTo(x, end).stroke();

        const triangle = (tip: number, direction: number) => {
          doc
            .moveTo(x, tip)
            .lineTo(x - arrow * 0.3, tip - direction * arrow)
            .lineTo(x + arrow * 0.3, tip - direction * arrow)
            .closePath()
            .fillColor(STYLE.dimension)
            .fill();
        };
        triangle(y1, short ? -1 : 1);
        triangle(y2, short ? 1 : -1);

        doc.font('Helvetica').fontSize(fontSize).fillColor(STYLE.dimension);
        const labelWidth = doc.widthOfString(label);
        const midY = (y1 + y2) / 2;

        // Rotate around a point left of the dimension line; the glyphs then run
        // upward through that point, clear of the line itself.
        doc.save();
        doc.translate(x - fontSize * 1.2, midY);
        doc.rotate(-90);
        doc.text(label, -labelWidth / 2, 0, {
          width: labelWidth,
          align: 'center',
          lineBreak: false,
        });
        doc.restore();
      }
    }
  }

  doc.restore();

  if (options.titleBlock) {
    const width = PAGE.titleBlockWidthMm;
    drawTitleBlock(
      doc,
      spec,
      mmToPt(paper.width - margin - width),
      mmToPt(paper.height - margin - blockHeight),
      mmToPt(width),
      mmToPt(blockHeight),
    );
  }

  doc.end();
  return finished;
}

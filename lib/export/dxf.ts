import Drawing from 'dxf-writer';
import type { DielineSpec } from '@/types/dieline';
import type { DielineGeometry } from '@/lib/geometry';
import { formatValue, type RenderOptions } from './svg';

export type DxfOptions = RenderOptions;

/**
 * DXF R12 with the same layer names as the SVG and millimetres as drawing
 * units (PRD FR-6). DXF has Y pointing up, so the model is flipped once here.
 */
export function buildDielineDxf(
  geometry: DielineGeometry,
  spec: DielineSpec,
  options: DxfOptions,
): string {
  const drawing = new Drawing();
  drawing.setUnits('Millimeters');

  drawing.addLayer('CUT', Drawing.ACI.WHITE, 'CONTINUOUS');
  drawing.addLayer('CREASE', Drawing.ACI.WHITE, 'DASHED');
  drawing.addLayer('GUIDE', Drawing.ACI.WHITE, 'DASHED');
  drawing.addLayer('DIMENSIONS', Drawing.ACI.WHITE, 'CONTINUOUS');
  drawing.addLayer('TITLEBLOCK', Drawing.ACI.WHITE, 'CONTINUOUS');

  const flip = (y: number) => geometry.height - y;

  drawing.setActiveLayer('CUT');
  for (const path of geometry.cutPaths) {
    const points = path.map((point) => [point.x, flip(point.y)] as [number, number]);
    drawing.drawPolyline(points, true);
  }

  drawing.setActiveLayer('CREASE');
  for (const crease of geometry.creasePaths) {
    drawing.drawLine(crease.x1, flip(crease.y1), crease.x2, flip(crease.y2));
  }

  if (options.safeGuides) {
    drawing.setActiveLayer('GUIDE');
    for (const guide of geometry.guides) {
      drawing.drawRect(guide.x, flip(guide.y + guide.height), guide.x + guide.width, flip(guide.y));
    }
    if (options.printAreas) {
      for (const area of geometry.printAreas) {
        drawing.drawRect(area.x, flip(area.y + area.height), area.x + area.width, flip(area.y));
      }
    }
  }

  if (options.dimensions) {
    drawing.setActiveLayer('DIMENSIONS');
    for (const dim of geometry.dimensions) {
      const text = `${formatValue(dim.value)}${dim.label ? ` (${dim.label})` : ''}${dim.assumed ? ' *' : ''}`;
      if (dim.direction === 'horizontal') {
        const y = flip(dim.line);
        const x1 = Math.min(dim.from.x, dim.to.x);
        const x2 = Math.max(dim.from.x, dim.to.x);
        drawing.drawLine(x1, y, x2, y);
        drawing.drawLine(x1, flip(dim.from.y), x1, y);
        drawing.drawLine(x2, flip(dim.to.y), x2, y);
        drawing.drawText((x1 + x2) / 2, y + 1.2, 3, 0, text, 'center', 'bottom');
      } else {
        const x = dim.line;
        const y1 = flip(dim.to.y);
        const y2 = flip(dim.from.y);
        drawing.drawLine(x, Math.min(y1, y2), x, Math.max(y1, y2));
        drawing.drawLine(dim.from.x, flip(dim.from.y), x, flip(dim.from.y));
        drawing.drawLine(dim.to.x, flip(dim.to.y), x, flip(dim.to.y));
        drawing.drawText(x - 1.2, (y1 + y2) / 2, 3, 90, text, 'center', 'bottom');
      }
    }
  }

  if (options.titleBlock) {
    drawing.setActiveLayer('TITLEBLOCK');
    const block = spec.titleBlock;
    const width = 150;
    const x = geometry.width - width;
    const y = -42;
    const rows: Array<[string, string]> = [
      ['COMPANY', block.company],
      ['TITLE', block.title],
      ['STATUS', block.status],
      ['DATE', block.date],
      ['PREPARED BY', block.preparedBy],
      ['CHECKED BY', block.checkedBy],
      ['INNER DIM', block.innerDim],
      ['OUTER DIM', block.outerDim],
      ['MATERIAL', block.material],
      ['FLUTE', block.flute],
      ['TYPE', block.type],
      ['UNIT', block.unit],
    ];
    drawing.drawRect(x, y, x + width, y + rows.length * 6 + 4);
    rows.forEach((row, index) => {
      const rowY = y + 4 + index * 6;
      drawing.drawText(x + 2, rowY, 2, 0, row[0]);
      drawing.drawText(x + 42, rowY, 2.6, 0, row[1]);
    });
  }

  return drawing.toDxfString();
}

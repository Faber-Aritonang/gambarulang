import { describe, expect, it } from 'vitest';
import { buildDieline } from '@/lib/geometry';
import { SAMPLE_SPEC } from '@/lib/geometry/sample';
import { buildDielineSvg, DEFAULT_RENDER_OPTIONS } from '@/lib/export/svg';
import { buildDielineDxf } from '@/lib/export/dxf';
import { buildDielinePdf } from '@/lib/export/pdf';
import { buildDielinePng } from '@/lib/export/png';
import { exportFileName } from '@/lib/export';
import { assumptionFields } from '@/types/dieline';

const geometry = buildDieline(SAMPLE_SPEC)!;
const options = DEFAULT_RENDER_OPTIONS;

describe('SVG export (PRD §12.3)', () => {
  const { svg, widthMm, heightMm } = buildDielineSvg(geometry, SAMPLE_SPEC);

  it('names every layer', () => {
    for (const layer of ['CUT', 'CREASE', 'GUIDE', 'DIMENSIONS', 'TITLEBLOCK']) {
      expect(svg).toContain(`id="${layer}"`);
    }
  });

  it('uses a uniform 1 pt stroke and a white sheet', () => {
    // 1 pt = 0.352777 mm; the renderer rounds to 0.353.
    expect(svg).toContain('stroke-width="0.353"');
    expect(svg).toContain('fill="#ffffff"');
    expect(svg).not.toContain('gradient');
  });

  it('dashes creases and keeps cuts solid', () => {
    const crease = svg.slice(svg.indexOf('id="CREASE"'), svg.indexOf('id="DIMENSIONS"'));
    expect(crease).toContain('stroke-dasharray="6 3"');
    const cut = svg.slice(svg.indexOf('id="CUT"'), svg.indexOf('id="CREASE"'));
    expect(cut).not.toContain('stroke-dasharray');
  });

  it('carries one page in millimetres and metadata with assumptions', () => {
    expect(widthMm).toBeGreaterThan(1384);
    expect(heightMm).toBeGreaterThan(707);
    expect(svg).toContain('width="' + widthMm + 'mm"');
    expect(svg).toContain('assumedFields');
  });

  it('flags the FR-8 ambiguous fields and puts them in the metadata', () => {
    const fields = assumptionFields(SAMPLE_SPEC);
    expect(fields).toEqual(expect.arrayContaining(['glueTab.bevel', 'flap.slotWidth', 'printAreas']));
    expect(svg).toContain('glueTab.bevel');
  });
});

describe('DXF export (PRD §12.5)', () => {
  const dxf = buildDielineDxf(geometry, SAMPLE_SPEC, options);

  it('declares millimetres', () => {
    expect(dxf).toContain('$INSUNITS');
    expect(dxf).toMatch(/\$INSUNITS[\s\S]{0,40}4/);
  });

  it('defines the five layers', () => {
    for (const layer of ['CUT', 'CREASE', 'GUIDE', 'DIMENSIONS', 'TITLEBLOCK']) {
      expect(dxf).toContain(layer);
    }
  });

  it('contains the blank outline as a polyline', () => {
    expect(dxf).toContain('POLYLINE');
  });
});

describe('raster and print exports', () => {
  it('renders a 300 DPI white PNG', () => {
    const png = buildDielinePng(geometry, SAMPLE_SPEC);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    const width = png.readUInt32BE(16);
    // A3 landscape at 300 DPI: 420 mm / 25.4 * 300 = 4961 px.
    expect(Math.abs(width - 4961)).toBeLessThanOrEqual(2);
  });

  it('produces a vector PDF with the page size requested', async () => {
    const pdf = await buildDielinePdf(geometry, SAMPLE_SPEC, {
      ...options,
      paper: 'A3',
      fit: 'fit',
    });
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.byteLength).toBeGreaterThan(800);
  });

  it('names files as {box}_dieline_v{n}.{ext}', () => {
    expect(exportFileName(SAMPLE_SPEC, 3, 'dxf')).toBe(
      'TECHNICAL-DRAWING-CARTON-BOX-OF-LE-MINERALE-4X5L_dieline_v3.dxf',
    );
  });
});

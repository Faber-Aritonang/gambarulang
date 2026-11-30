import { describe, expect, it } from 'vitest';
import { buildDieline } from '@/lib/geometry';
import { SAMPLE_SPEC } from '@/lib/geometry/sample';
import { validateSpec } from '@/lib/validation';
import { parseSpec } from '@/types/dieline';

describe('buildDieline with the Le Minerale sample (PRD §7)', () => {
  const geometry = buildDieline(SAMPLE_SPEC)!;

  it('spans the declared totals', () => {
    expect(geometry.width).toBe(1384);
    expect(geometry.height).toBe(707);
  });

  it('places the panel creases at the declared heights', () => {
    const [p1, p2] = geometry.panels;
    expect(p1.bodyTop).toBe(169);
    expect(p1.bodyBottom).toBe(538);
    expect(p2.bodyTop).toBe(172);
    expect(p2.bodyBottom).toBe(535);
  });

  it('cuts the trapezoid flap 9 mm inside the panel-1 outline', () => {
    const [, p2] = geometry.panels;
    expect(p2.topOuter).toBe(9);
    expect(p2.bottomOuter).toBe(698);
    expect(geometry.panels[1].bottomOuter).toBe(geometry.height - 9);
  });

  it('insets the flap crest by the slope inset (30 mm)', () => {
    const [, p2] = geometry.panels;
    expect(p2.crestLeft - p2.x).toBe(30);
    expect(p2.x + p2.width - p2.crestRight).toBe(30);
  });

  it('adds the glue tab at the right edge with the bevel', () => {
    const contour = geometry.cutPaths[0];
    expect(contour.some((point) => point.x === 1384)).toBe(true);
    const bevelPoints = contour.filter((point) => point.x === 1384).map((point) => point.y);
    expect(bevelPoints.sort((a, b) => a - b)).toEqual([184, 523]);
  });

  it('draws one closed cut path and internal creases only', () => {
    expect(geometry.cutPaths).toHaveLength(1);
    expect(geometry.creasePaths.length).toBeGreaterThan(0);
    expect(geometry.creasePaths.every((crease) => crease.x1 !== crease.x2 || crease.y1 !== crease.y2)).toBe(true);
  });

  it('insets the safe margins by 10 mm', () => {
    expect(geometry.guides[0]).toEqual({ x: 10, y: 179, width: 315, height: 349 });
  });

  it('reports every dimension from the source', () => {
    const values = geometry.dimensions.map((dimension) => dimension.value);
    for (const expected of [335, 338, 1384, 169, 369, 163, 363, 707, 689, 35, 30, 9, 10]) {
      expect(values).toContain(expected);
    }
  });

  it('is deterministic', () => {
    const again = buildDieline(SAMPLE_SPEC)!;
    expect(JSON.stringify(again)).toBe(JSON.stringify(geometry));
  });

  it('returns null while a required number is missing', () => {
    const spec = parseSpec({ ...SAMPLE_SPEC, panels: [{ ...SAMPLE_SPEC.panels[0], width: null }] });
    expect(buildDieline(spec)).toBeNull();
  });
});

describe('validateSpec on the sample (PRD FR-3 / §12.2)', () => {
  it('passes every rule', () => {
    const result = validateSpec(SAMPLE_SPEC);
    expect(result.issues).toEqual([]);
    expect(result.level).toBe('ok');
  });

  it('flags a broken panel width sum and suggests the right total', () => {
    const spec = parseSpec({ ...SAMPLE_SPEC, totals: { ...SAMPLE_SPEC.totals, width: 1400 } });
    const result = validateSpec(spec);
    expect(result.level).toBe('error');
    const issue = result.issues.find((item) => item.code === 'totalWidthMismatch');
    expect(issue?.suggestion).toBe(1384);
  });

  it('flags a broken cut offset rule', () => {
    const spec = parseSpec({ ...SAMPLE_SPEC, flap: { ...SAMPLE_SPEC.flap, cutOffset: 12 } });
    const result = validateSpec(spec);
    expect(result.issues.some((issue) => issue.code === 'cutOffsetMismatch')).toBe(true);
  });

  it('treats inner/outer dimensions as a warning only', () => {
    const spec = parseSpec({
      ...SAMPLE_SPEC,
      titleBlock: { ...SAMPLE_SPEC.titleBlock, outerDim: '320 x 345 x 369' },
    });
    const result = validateSpec(spec);
    expect(result.level).toBe('warning');
  });

  it('flags missing numbers as errors', () => {
    const spec = parseSpec({
      ...SAMPLE_SPEC,
      panels: [{ ...SAMPLE_SPEC.panels[0], body: null }, ...SAMPLE_SPEC.panels.slice(1)],
    });
    const result = validateSpec(spec);
    expect(result.issues.some((issue) => issue.code === 'missing')).toBe(true);
  });
});

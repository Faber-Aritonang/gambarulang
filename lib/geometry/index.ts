import type { DielineSpec, Panel } from '@/types/dieline';
import { DIMENSION } from './config';

/**
 * Pure RSC geometry. No UI, no I/O, no AI: the same spec always produces the
 * same coordinates (PRD §10, §11).
 *
 * Coordinate system: millimetres, origin at the top-left corner of panel 1,
 * Y pointing down. Panel 1 is the first panel reading left to right.
 */

export type Pt = { x: number; y: number };
export type Rect = { x: number; y: number; width: number; height: number };
export type Segment = { x1: number; y1: number; x2: number; y2: number };

export type PanelFrame = {
  id: string;
  index: number;
  shape: Panel['flapShape'];
  x: number;
  width: number;
  /** Crease lines: top and bottom of the body. */
  bodyTop: number;
  bodyBottom: number;
  /** Outer cut edge of the top and bottom flaps. */
  topOuter: number;
  bottomOuter: number;
  /** Flap corners along the crease (base) and along the outer edge (crest). */
  baseLeft: number;
  baseRight: number;
  crestLeft: number;
  crestRight: number;
};

export type Dimension = {
  value: number;
  direction: 'horizontal' | 'vertical';
  /** Measured feature points; their extension lines run to the dimension line. */
  from: Pt;
  to: Pt;
  /** Coordinate of the dimension line: y for horizontal, x for vertical. */
  line: number;
  label?: string;
  assumed?: boolean;
};

export type DielineGeometry = {
  unit: 'mm';
  width: number;
  height: number;
  panels: PanelFrame[];
  cutPaths: Pt[][];
  creasePaths: Segment[];
  guides: Rect[];
  printAreas: Array<Rect & { panel: string; zone: string; label: string }>;
  dimensions: Dimension[];
  /** Body extents, used by the overlay to line the drawing up with the photo. */
  blank: Rect;
};

const isNumber = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** Fields the geometry cannot be built without, as dotted paths. */
export function missingFields(spec: DielineSpec): string[] {
  const out: string[] = [];
  spec.panels.forEach((panel, index) => {
    for (const key of ['width', 'topFlap', 'body', 'bottomFlap'] as const) {
      if (!isNumber(panel[key])) out.push(`panels.${index}.${key}`);
    }
  });
  if (!isNumber(spec.glueTab.width)) out.push('glueTab.width');
  if (!isNumber(spec.glueTab.bevel)) out.push('glueTab.bevel');
  for (const key of ['slopeInset', 'cutOffset', 'slotWidth'] as const) {
    if (!isNumber(spec.flap[key])) out.push(`flap.${key}`);
  }
  return out;
}

function dedupe(points: Pt[]): Pt[] {
  return points.filter(
    (point, index) =>
      index === 0 ||
      Math.abs(point.x - points[index - 1].x) > 1e-9 ||
      Math.abs(point.y - points[index - 1].y) > 1e-9,
  );
}

function zoneRect(frame: PanelFrame, spec: DielineSpec, zone: string): Rect | null {
  const panel = spec.panels[frame.index];
  const top = zone === 'topFlap' ? frame.topOuter : zone === 'bottomFlap' ? frame.bodyBottom : frame.bodyTop;
  const height =
    zone === 'topFlap'
      ? panel.topFlap ?? 0
      : zone === 'bottomFlap'
        ? panel.bottomFlap ?? 0
        : panel.body ?? 0;
  if (height <= 0) return null;
  return { x: frame.x, y: top, width: frame.width, height };
}

function inset(rect: Rect, margin: number): Rect {
  return {
    x: rect.x + margin,
    y: rect.y + margin,
    width: rect.width - margin * 2,
    height: rect.height - margin * 2,
  };
}

/**
 * Builds the blank of a regular slotted container: four panels left to right
 * with a glue tab, rectangular flaps on panel 1, trapezoidal flaps on the
 * others, and the flap ends cut `cutOffset` inside the panel-1 outline (PRD FR-4).
 */
export function buildDieline(spec: DielineSpec): DielineGeometry | null {
  if (missingFields(spec).length > 0) return null;

  const panelCount = spec.panels.length;
  const tabWidth = spec.glueTab.width as number;
  const bevel = Math.min(spec.glueTab.bevel as number, 1000);
  const slopeInset = spec.flap.slopeInset as number;
  const slotWidth = spec.flap.slotWidth as number;
  const tabLeft = spec.glueTab.side === 'left';
  const shift = tabLeft ? tabWidth : 0;

  const first = spec.panels[0];
  const firstBodyTop = first.topFlap as number;
  const firstBodyBottom = firstBodyTop + (first.body as number);
  const centre = firstBodyTop + (first.body as number) / 2;

  let cursor = shift;
  const panels: PanelFrame[] = spec.panels.map((panel, index) => {
    const width = panel.width as number;
    const isFirst = index === 0;
    const bodyTop = isFirst ? firstBodyTop : centre - (panel.body as number) / 2;
    const bodyBottom = isFirst ? firstBodyBottom : centre + (panel.body as number) / 2;
    const tapered = panel.flapShape === 'trapezoid';
    const taper = tapered ? Math.min(slopeInset, width / 2 - 0.5) : 0;
    const gap = tapered ? Math.min(slotWidth / 2, Math.max(0, width / 2 - taper - 0.5)) : 0;

    const frame: PanelFrame = {
      id: panel.id,
      index,
      shape: panel.flapShape,
      x: cursor,
      width,
      bodyTop,
      bodyBottom,
      topOuter: bodyTop - (panel.topFlap as number),
      bottomOuter: bodyBottom + (panel.bottomFlap as number),
      baseLeft: cursor + gap,
      baseRight: cursor + width - gap,
      crestLeft: cursor + taper,
      crestRight: cursor + width - taper,
    };
    cursor += width;
    return frame;
  });

  const panelsRight = cursor;
  const width = panelsRight + (tabLeft ? 0 : tabWidth);
  const last = panels[panelCount - 1];
  const height = Math.max(...panels.map((panel) => panel.bottomOuter));

  /* ---- outer contour (one closed cut path) ------------------------------ */

  const contour: Pt[] = [];

  if (tabLeft) {
    contour.push({ x: 0, y: panels[0].bodyTop + bevel });
    contour.push({ x: tabWidth, y: panels[0].bodyTop });
  }

  panels.forEach((frame, index) => {
    contour.push({ x: frame.crestLeft, y: frame.topOuter });
    contour.push({ x: frame.crestRight, y: frame.topOuter });
    contour.push({ x: frame.baseRight, y: frame.bodyTop });

    const next = panels[index + 1];
    if (next) {
      // The 4 mm slot between neighbouring flaps, cut across the crease.
      contour.push({ x: next.baseLeft, y: next.bodyTop });
    }
  });

  if (!tabLeft) {
    contour.push({ x: last.x + last.width, y: last.bodyTop });
    contour.push({ x: panelsRight + tabWidth, y: last.bodyTop + bevel });
    contour.push({ x: panelsRight + tabWidth, y: last.bodyBottom - bevel });
    contour.push({ x: panelsRight, y: last.bodyBottom });
  }

  for (let index = panelCount - 1; index >= 0; index -= 1) {
    const frame = panels[index];
    contour.push({ x: frame.crestRight, y: frame.bottomOuter });
    contour.push({ x: frame.crestLeft, y: frame.bottomOuter });
    contour.push({ x: frame.baseLeft, y: frame.bodyBottom });

    if (index > 0) {
      const previous = panels[index - 1];
      contour.push({ x: previous.baseRight, y: previous.bodyBottom });
    }
  }

  const cutPaths: Pt[][] = [dedupe(contour)];

  /* ---- creases ---------------------------------------------------------- */

  const tabCreaseY = { top: last.bodyTop, bottom: last.bodyBottom };
  const creasePaths: Segment[] = [];

  for (const frame of panels) {
    creasePaths.push({
      x1: frame.x,
      y1: frame.bodyTop,
      x2: frame.x + frame.width,
      y2: frame.bodyTop,
    });
    creasePaths.push({
      x1: frame.x,
      y1: frame.bodyBottom,
      x2: frame.x + frame.width,
      y2: frame.bodyBottom,
    });
  }

  for (let index = 0; index < panelCount - 1; index += 1) {
    const left = panels[index];
    const right = panels[index + 1];
    const top = Math.max(left.bodyTop, right.bodyTop);
    const bottom = Math.min(left.bodyBottom, right.bodyBottom);
    if (bottom - top <= 0) continue;
    creasePaths.push({ x1: right.x, y1: top, x2: right.x, y2: bottom });
  }

  creasePaths.push({
    x1: tabLeft ? tabWidth : panelsRight,
    y1: tabCreaseY.top,
    x2: tabLeft ? tabWidth : panelsRight,
    y2: tabCreaseY.bottom,
  });

  /* ---- print / design areas and safe margins ---------------------------- */

  const margin = spec.safeMargin;
  const guides: Rect[] = [];
  const printAreas: DielineGeometry['printAreas'] = [];

  for (const frame of panels) {
    const bodyRect: Rect = {
      x: frame.x,
      y: frame.bodyTop,
      width: frame.width,
      height: frame.bodyBottom - frame.bodyTop,
    };
    const safe = inset(bodyRect, margin);
    if (safe.width > 0 && safe.height > 0) guides.push(safe);
  }

  for (const area of spec.printAreas) {
    const index = panels.findIndex((frame) => frame.id === area.panel);
    const frame = panels[index >= 0 ? index : 0];
    const rect = zoneRect(frame, spec, area.zone);
    if (!rect) continue;
    const drawable = inset(rect, margin);
    if (drawable.width <= 0 || drawable.height <= 0) continue;
    printAreas.push({ ...drawable, panel: frame.id, zone: area.zone, label: area.label });
  }

  /* ---- CAD dimensions --------------------------------------------------- */

  const dimensions: Dimension[] = [];
  const chain1 = -DIMENSION.firstChainMm;
  const chain2 = chain1 - DIMENSION.chainGapMm;
  const chain3 = chain2 - DIMENSION.chainGapMm;
  const chain4 = chain3 - DIMENSION.chainGapMm;

  for (const frame of panels) {
    dimensions.push({
      value: frame.width,
      direction: 'horizontal',
      from: { x: frame.x, y: frame.topOuter },
      to: { x: frame.x + frame.width, y: frame.topOuter },
      line: chain1,
    });
  }

  dimensions.push({
    value: spec.totals.width ?? width,
    direction: 'horizontal',
    from: { x: shift, y: 0 },
    to: { x: shift + (spec.totals.width ?? width), y: 0 },
    line: chain2,
  });

  dimensions.push({
    value: tabWidth,
    direction: 'horizontal',
    from: { x: tabLeft ? 0 : panelsRight, y: last.bodyTop },
    to: { x: tabLeft ? tabWidth : panelsRight + tabWidth, y: last.bodyTop },
    line: chain1,
  });

  // Segment heights of panel 1 and of one trapezoidal panel (they all match).
  const panel1 = panels[0];
  const segmentChain = -DIMENSION.firstChainMm;
  dimensions.push(
    {
      value: spec.panels[0].topFlap as number,
      direction: 'vertical',
      from: { x: 0, y: panel1.topOuter },
      to: { x: 0, y: panel1.bodyTop },
      line: segmentChain,
    },
    {
      value: spec.panels[0].body as number,
      direction: 'vertical',
      from: { x: 0, y: panel1.bodyTop },
      to: { x: 0, y: panel1.bodyBottom },
      line: segmentChain,
    },
    {
      value: spec.panels[0].bottomFlap as number,
      direction: 'vertical',
      from: { x: 0, y: panel1.bodyBottom },
      to: { x: 0, y: panel1.bottomOuter },
      line: segmentChain,
    },
  );

  if (panelCount > 1) {
    const other = panels[1];
    const otherChain = chain2;
    dimensions.push(
      {
        value: spec.panels[1].topFlap as number,
        direction: 'vertical',
        from: { x: other.x, y: other.topOuter },
        to: { x: other.x, y: other.bodyTop },
        line: otherChain,
      },
      {
        value: spec.panels[1].body as number,
        direction: 'vertical',
        from: { x: other.x, y: other.bodyTop },
        to: { x: other.x, y: other.bodyBottom },
        line: otherChain,
      },
      {
        value: spec.panels[1].bottomFlap as number,
        direction: 'vertical',
        from: { x: other.x, y: other.bodyBottom },
        to: { x: other.x, y: other.bottomOuter },
        line: otherChain,
      },
    );
  }

  dimensions.push(
    {
      value: height,
      direction: 'vertical',
      from: { x: 0, y: 0 },
      to: { x: 0, y: height },
      line: chain3,
      label: 'P1',
    },
    {
      value: (spec.totals.heightOthers ?? 0) > 0 ? (spec.totals.heightOthers as number) : height,
      direction: 'vertical',
      from: { x: 0, y: panels[0].topOuter + (spec.flap.cutOffset as number) },
      to: { x: 0, y: height - (spec.flap.cutOffset as number) },
      line: chain4,
      label: panelCount > 1 ? `${panels[1].id}-${last.id}` : undefined,
    },
  );

  // Slope inset (30 mm) and the 9 mm cut offset, the two values that define the
  // trapezoidal flap and the flap height difference.
  if (panelCount > 1) {
    const other = panels[1];
    dimensions.push({
      value: slopeInset,
      direction: 'horizontal',
      from: { x: other.x, y: other.topOuter },
      to: { x: other.x + slopeInset, y: other.topOuter },
      line: other.topOuter - 7,
    });

    dimensions.push({
      value: spec.flap.cutOffset as number,
      direction: 'vertical',
      from: { x: width - 60, y: 0 },
      to: { x: width - 60, y: spec.flap.cutOffset as number },
      line: width + 22,
    });
  }

  dimensions.push({
    value: margin,
    direction: 'horizontal',
    from: { x: 0, y: panel1.bodyTop },
    to: { x: margin, y: panel1.bodyTop },
    line: panel1.bodyTop - 7,
  });

  return {
    unit: 'mm',
    width,
    height,
    panels,
    cutPaths,
    creasePaths,
    guides,
    printAreas,
    dimensions,
    blank: { x: 0, y: 0, width, height },
  };
}

export function formatMm(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

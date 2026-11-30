/**
 * Every number the drawing style depends on lives here (PRD §15.4), so the
 * geometry and the exporters never carry scattered magic values.
 */
export const STYLE = {
  /** 1 pt, expressed in millimetres (SVG pages are millimetre-based). */
  lineWidthMm: 25.4 / 72,
  lineWidthPt: 1,
  cut: '#111111',
  crease: '#111111',
  guide: '#9ca3af',
  dimension: '#111111',
  titleBlock: '#111111',
  background: '#ffffff',
  creaseDashMm: [6, 3],
  guideDashMm: [4, 3],
  printAreaDashMm: [2, 2],
} as const;

export const DIMENSION = {
  /** Printed height of dimension text, in output millimetres. */
  textMm: 3.4,
  /** Arrow length, in output millimetres. */
  arrowMm: 2.6,
  /** Distance from the first chain to the part, in model millimetres. */
  firstChainMm: 18,
  chainGapMm: 18,
  /** Dimensions below this value put their arrows outside the extension lines. */
  shortThresholdMm: 60,
  extensionOvershootMm: 2,
  /** Model-space padding around the whole sheet content. */
  contentPadMm: 12,
} as const;

export const PAGE = {
  /** Paper presets in millimetres, landscape by default. */
  paper: {
    A3: { width: 420, height: 297 },
    A4: { width: 297, height: 210 },
  },
  marginMm: 15,
  titleBlockWidthMm: 150,
  titleBlockRowMm: 7,
  titleBlockPadMm: 1.6,
  pngDpi: 300,
} as const;

export const LIMITS = {
  maxUploadBytes: 10 * 1024 * 1024,
  /** Long side sent to the vision model (PRD FR-1). */
  apiLongSide: 1800,
  /** Long side kept on disk for the review overlay. */
  fullLongSide: 3200,
  pdfDpi: 200,
  jobTtlMs: 24 * 60 * 60 * 1000,
  maxPanels: 6,
} as const;

export const MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
} as const;

/**
 * Values the drawing does not state but the geometry needs (PRD FR-8). They are
 * filled as assumptions so an unreadable detail never blocks the preview. The
 * panel values follow the reference RSC-4 blank (PRD §7); a wrong assumption is
 * visible, labelled, and editable, unlike an empty canvas.
 */
export const DEFAULTS = {
  glueWidthMm: 35,
  glueBevelMm: 12,
  slopeInsetMm: 30,
  cutOffsetMm: 9,
  slotWidthMm: 4,
  panel1: { width: 335, topFlap: 169, body: 369, bottomFlap: 169 },
  panelOther: { width: 338, topFlap: 163, body: 363, bottomFlap: 163 },
} as const;

export type PaperName = keyof typeof PAGE.paper;

import type { DielineSpec } from '@/types/dieline';

/**
 * The reference drawing from the PRD (§7, §12): "Technical Drawing Carton Box
 * of Le Minerale 4x5L". It is the fixed test input for the geometry engine and
 * for the acceptance checks.
 */
export const SAMPLE_SPEC: DielineSpec = {
  boxType: 'RSC',
  unit: 'mm',
  panels: [
    { id: 'P1', width: 335, topFlap: 169, body: 369, bottomFlap: 169, flapShape: 'rect' },
    { id: 'P2', width: 338, topFlap: 163, body: 363, bottomFlap: 163, flapShape: 'trapezoid' },
    { id: 'P3', width: 338, topFlap: 163, body: 363, bottomFlap: 163, flapShape: 'trapezoid' },
    { id: 'P4', width: 338, topFlap: 163, body: 363, bottomFlap: 163, flapShape: 'trapezoid' },
  ],
  glueTab: { width: 35, bevel: 12, side: 'right' },
  flap: { slopeInset: 30, slopeLength: 165, cutOffset: 9, slotWidth: 4 },
  totals: { width: 1384, heightP1: 707, heightOthers: 689 },
  safeMargin: 10,
  printAreas: [
    { panel: 'P1', zone: 'topFlap', label: 'Print Area' },
    { panel: 'P2', zone: 'body', label: 'Design Area' },
  ],
  titleBlock: {
    company: 'PT MAYORA INDAH tbk',
    title: 'TECHNICAL DRAWING CARTON BOX OF LE MINERALE 4X5L',
    status: 'FINAL',
    unit: 'mm',
    date: '09/12/2024',
    preparedBy: 'Cindy',
    checkedBy: 'Tien',
    innerDim: '331 x 331 x 348',
    outerDim: '345 x 345 x 369',
    material: 'KMMMK150',
    flute: 'BC / F',
    type: 'RSC (Proses Full Diecut)',
    grossWeightKg: 21.4,
    volumeM3: 0.044,
    pallet: { size: '1200x1000 mm', cartonPerTier: 9, cartonPerPallet: 45, maxStack: 5 },
    notes: ['Folding force: +/- 1 kgf'],
  },
  confidence: { panels: 0.95, flap: 0.9, titleBlock: 0.85 },
  uncertain: [],
};

import { z } from 'zod';

/**
 * Numeric fields are nullable on purpose: the model must be able to say
 * "not readable" instead of guessing. The geometry builder refuses to draw
 * until every required number exists.
 */
const mm = (max = 20000) => z.number().finite().min(0).max(max).nullable();

const text = (fallback = '') => z.string().catch(fallback);

export const PanelSchema = z.object({
  id: z.string().catch('P').transform((value) => value.trim().slice(0, 8) || 'P'),
  width: mm(),
  topFlap: mm(),
  body: mm(),
  bottomFlap: mm(),
  flapShape: z.enum(['rect', 'trapezoid']).catch('rect'),
});

export const PrintAreaSchema = z.object({
  panel: z.string().catch('P1'),
  zone: z.enum(['topFlap', 'body', 'bottomFlap']).catch('body'),
  label: z.string().catch('Print Area'),
});

export const PalletSchema = z
  .object({
    size: text(),
    cartonPerTier: mm(100000),
    cartonPerPallet: mm(100000),
    maxStack: mm(1000),
  })
  .catch({ size: '', cartonPerTier: null, cartonPerPallet: null, maxStack: null });

export const TitleBlockSchema = z
  .object({
    company: text(),
    title: text(),
    status: text(),
    unit: text('mm'),
    date: text(),
    preparedBy: text(),
    checkedBy: text(),
    innerDim: text(),
    outerDim: text(),
    material: text(),
    flute: text(),
    type: text(),
    grossWeightKg: z.number().finite().min(0).max(100000).nullable().catch(null),
    volumeM3: z.number().finite().min(0).max(10000).nullable().catch(null),
    pallet: PalletSchema,
    notes: z.array(z.string()).catch([]),
  })
  .catch({
    company: '',
    title: '',
    status: '',
    unit: 'mm',
    date: '',
    preparedBy: '',
    checkedBy: '',
    innerDim: '',
    outerDim: '',
    material: '',
    flute: '',
    type: '',
    grossWeightKg: null,
    volumeM3: null,
    pallet: { size: '', cartonPerTier: null, cartonPerPallet: null, maxStack: null },
    notes: [],
  });

export const DielineSpecSchema = z.object({
  boxType: z.literal('RSC').catch('RSC'),
  unit: z.literal('mm').catch('mm'),
  panels: z.array(PanelSchema).min(1).max(6),
  glueTab: z.object({
    width: mm(),
    bevel: mm(),
    side: z.enum(['left', 'right']).catch('right'),
  }),
  flap: z.object({
    slopeInset: mm(500),
    slopeLength: mm(500),
    cutOffset: mm(500),
    slotWidth: mm(50),
  }),
  totals: z.object({
    width: mm(),
    heightP1: mm(),
    heightOthers: mm(),
  }),
  safeMargin: z.number().finite().min(0).max(200).catch(10),
  printAreas: z.array(PrintAreaSchema).catch([]),
  titleBlock: TitleBlockSchema,
  confidence: z.record(z.string(), z.number().catch(0)).catch({}),
  uncertain: z
    .array(z.object({ field: z.string().catch(''), reason: z.string().catch('') }))
    .catch([]),
});

export type Panel = z.infer<typeof PanelSchema>;
export type PrintArea = z.infer<typeof PrintAreaSchema>;
export type TitleBlock = z.infer<typeof TitleBlockSchema>;
export type DielineSpec = z.infer<typeof DielineSpecSchema>;

/** Confidence below this threshold is surfaced for review (PRD FR-2 / §7). */
export const CONFIDENCE_THRESHOLD = 0.8;

export function parseSpec(raw: unknown): DielineSpec {
  return DielineSpecSchema.parse(raw);
}

export function safeParseSpec(raw: unknown) {
  return DielineSpecSchema.safeParse(raw);
}

/** Fields the PRD names as inherently ambiguous; always flagged as assumptions. */
export const ASSUMPTION_FIELDS = [
  'glueTab.bevel',
  'flap.slotWidth',
  'flap.slopeInset',
  'safeMargin',
  'printAreas',
] as const;

export function assumptionFields(spec: DielineSpec): string[] {
  const flagged = new Set(ASSUMPTION_FIELDS as readonly string[]);
  for (const item of spec.uncertain) {
    if (item.field) flagged.add(item.field);
  }
  return [...flagged];
}

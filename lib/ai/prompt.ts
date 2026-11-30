/**
 * Prompt and tool schema for the extraction call (PRD §8).
 *
 * The model never draws geometry: it fills the schema, and the deterministic
 * generator in lib/geometry builds every line from it.
 */

export const SYSTEM_PROMPT = `You read a technical drawing of a corrugated carton box and fill the dieline schema with exactly what is printed on the drawing.

The drawing is the absolute reference.
- Copy every number as printed. Never round, never estimate, never "fix" a value that looks inconsistent.
- Distinguish clearly: cut lines (solid), crease lines (dashed), dimension lines with arrows, and the print/design area boxes.
- If a number is not clearly readable, use null for it, lower the confidence for that group, and add the field to "uncertain" with a short reason.
- Do not add anything that is not on the drawing: no artwork, no product, no invented dimensions, no unit conversions.
- Copy title block text verbatim, including spelling and capitalisation.
- Panels are read left to right. Panel 1 is the one with rectangular flaps; the following panels have trapezoidal flaps.
- Widths are panel widths; the total width includes the glue tab. Heights are top flap, body and bottom flap for each panel.
- "cutOffset" is how far the trapezoid flap edges sit inside the panel-1 outline (in the sample: 9 mm).
- "slopeInset" is how far the trapezoid flap edge is inset at its outer end (in the sample: 30 mm).
- "slotWidth" is the gap between neighbouring flaps (in the sample: 4 mm).
- Use "confidence" per group (panels, flap, titleBlock) between 0 and 1.
- If the drawing is not an RSC box, set boxType to the printed type and still fill what you can.

Call submit_dieline_spec exactly once with the completed schema. Do not write prose.`;

export const USER_PROMPT = `Fill the dieline schema from this carton technical drawing.

Report every width, flap height, body height, glue tab width and bevel, slope inset, flap slope length, cut offset and slot width you can read, together with the title block fields. Use millimetres. Null + low confidence for anything unreadable.`;

export const RETRY_PROMPT = (error: string) =>
  `Your previous answer did not match the schema:

${error}

Call submit_dieline_spec again and return a complete, schema-valid object. Copy numbers exactly as printed; use null where a value is unreadable.`;

export const SECOND_PASS_PROMPT = `This is a zoomed detail of the same carton drawing. Read only the numbers and text that are visible in this crop, and fill the same schema. Use null for anything not visible in the crop. Copy values exactly.`;

/** JSON schema forced through tool use (PRD §7). */
export const TOOL_SCHEMA = {
  type: 'object' as const,
  additionalProperties: false,
  required: ['boxType', 'unit', 'panels', 'glueTab', 'flap', 'totals', 'safeMargin'],
  properties: {
    boxType: { type: 'string', description: 'Box type printed on the drawing, e.g. RSC' },
    unit: { type: 'string', enum: ['mm'] },
    panels: {
      type: 'array',
      minItems: 1,
      maxItems: 6,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'width', 'topFlap', 'body', 'bottomFlap', 'flapShape'],
        properties: {
          id: { type: 'string', description: 'P1, P2, ...' },
          width: { type: ['number', 'null'], description: 'Panel width in mm' },
          topFlap: { type: ['number', 'null'] },
          body: { type: ['number', 'null'] },
          bottomFlap: { type: ['number', 'null'] },
          flapShape: { type: 'string', enum: ['rect', 'trapezoid'] },
        },
      },
    },
    glueTab: {
      type: 'object',
      additionalProperties: false,
      required: ['width', 'bevel', 'side'],
      properties: {
        width: { type: ['number', 'null'] },
        bevel: { type: ['number', 'null'] },
        side: { type: 'string', enum: ['left', 'right'] },
      },
    },
    flap: {
      type: 'object',
      additionalProperties: false,
      required: ['slopeInset', 'slopeLength', 'cutOffset', 'slotWidth'],
      properties: {
        slopeInset: { type: ['number', 'null'] },
        slopeLength: { type: ['number', 'null'] },
        cutOffset: { type: ['number', 'null'] },
        slotWidth: { type: ['number', 'null'] },
      },
    },
    totals: {
      type: 'object',
      additionalProperties: false,
      required: ['width', 'heightP1', 'heightOthers'],
      properties: {
        width: { type: ['number', 'null'] },
        heightP1: { type: ['number', 'null'] },
        heightOthers: { type: ['number', 'null'] },
      },
    },
    safeMargin: { type: 'number', description: 'Margin from crease to print area, mm' },
    printAreas: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['panel', 'zone', 'label'],
        properties: {
          panel: { type: 'string' },
          zone: { type: 'string', enum: ['topFlap', 'body', 'bottomFlap'] },
          label: { type: 'string' },
        },
      },
    },
    titleBlock: {
      type: 'object',
      additionalProperties: false,
      properties: {
        company: { type: 'string' },
        title: { type: 'string' },
        status: { type: 'string' },
        unit: { type: 'string' },
        date: { type: 'string' },
        preparedBy: { type: 'string' },
        checkedBy: { type: 'string' },
        innerDim: { type: 'string' },
        outerDim: { type: 'string' },
        material: { type: 'string' },
        flute: { type: 'string' },
        type: { type: 'string' },
        grossWeightKg: { type: ['number', 'null'] },
        volumeM3: { type: ['number', 'null'] },
        pallet: {
          type: 'object',
          additionalProperties: false,
          properties: {
            size: { type: 'string' },
            cartonPerTier: { type: ['number', 'null'] },
            cartonPerPallet: { type: ['number', 'null'] },
            maxStack: { type: ['number', 'null'] },
          },
        },
        notes: { type: 'array', items: { type: 'string' } },
      },
    },
    confidence: {
      type: 'object',
      additionalProperties: { type: 'number' },
      description: 'Confidence 0..1 for panels, flap and titleBlock',
    },
    uncertain: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['field', 'reason'],
        properties: {
          field: { type: 'string' },
          reason: { type: 'string' },
        },
      },
    },
  },
};

export const TOOL_DEFINITION = {
  name: 'submit_dieline_spec',
  description:
    'Submit the dieline specification read from the carton technical drawing. Every value must be exactly what is printed; null when unreadable.',
  input_schema: TOOL_SCHEMA,
};

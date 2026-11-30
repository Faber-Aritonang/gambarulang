import type { DielineSpec } from '@/types/dieline';

export type ValidationLevel = 'ok' | 'warning' | 'error';

export type ValidationIssue = {
  /** Translation key suffix, resolved by the UI in both languages. */
  code: string;
  level: ValidationLevel;
  params?: Record<string, string | number>;
  fields?: string[];
  /** Value the arithmetic says should be there, when one can be derived. */
  suggestion?: number;
};

export type ValidationResult = {
  level: ValidationLevel;
  issues: ValidationIssue[];
  counts: { ok: number; warning: number; error: number };
};

const ORDER: Record<ValidationLevel, number> = { ok: 0, warning: 1, error: 2 };

function parseTriplet(value: string): number[] | null {
  const numbers = value
    .split(/[^0-9.,]+/)
    .map((part) => part.replace(',', '.'))
    .filter((part) => part.length > 0)
    .map(Number)
    .filter((part) => Number.isFinite(part) && part > 0);
  return numbers.length >= 2 ? numbers : null;
}

/**
 * All arithmetic checks from PRD FR-3. Pure: no AI, no guessing, and every
 * failure names the rule and the value the numbers imply.
 */
export function validateSpec(spec: DielineSpec): ValidationResult {
  const issues: ValidationIssue[] = [];
  const add = (issue: ValidationIssue) => issues.push(issue);
  const tol = 1;

  const numbers: Array<{ field: string; value: number | null }> = [];
  spec.panels.forEach((panel, index) => {
    for (const key of ['width', 'topFlap', 'body', 'bottomFlap'] as const) {
      numbers.push({ field: `panels.${index}.${key}`, value: panel[key] });
    }
  });
  numbers.push(
    { field: 'glueTab.width', value: spec.glueTab.width },
    { field: 'glueTab.bevel', value: spec.glueTab.bevel },
    { field: 'flap.slopeInset', value: spec.flap.slopeInset },
    { field: 'flap.cutOffset', value: spec.flap.cutOffset },
    { field: 'flap.slotWidth', value: spec.flap.slotWidth },
  );

  const missing = numbers.filter((item) => item.value === null || item.value === undefined);
  if (missing.length > 0) {
    add({
      code: 'missing',
      level: 'error',
      fields: missing.map((item) => item.field),
      params: { count: missing.length },
    });
  }

  for (const item of numbers) {
    if (item.value === null || item.value === undefined) continue;
    if (!Number.isFinite(item.value) || item.value <= 0 || item.value > 10000) {
      add({ code: 'range', level: 'error', fields: [item.field], params: { value: item.value } });
    }
  }

  const widths = spec.panels.map((panel) => panel.width);
  const tabWidth = spec.glueTab.width;
  if (widths.every((value): value is number => value !== null) && tabWidth !== null) {
    const sum = widths.reduce((total, value) => total + value, 0) + tabWidth;
    if (spec.totals.width === null) {
      add({
        code: 'totalWidthMissing',
        level: 'warning',
        fields: ['totals.width'],
        suggestion: sum,
        params: { sum },
      });
    } else if (Math.abs(spec.totals.width - sum) > tol) {
      add({
        code: 'totalWidthMismatch',
        level: 'error',
        fields: ['totals.width', 'panels', 'glueTab.width'],
        suggestion: sum,
        params: { declared: spec.totals.width, sum },
      });
    }
  }

  const first = spec.panels[0];
  if (first.topFlap !== null && first.body !== null && first.bottomFlap !== null) {
    const sum = first.topFlap + first.body + first.bottomFlap;
    if (spec.totals.heightP1 === null) {
      add({
        code: 'heightP1Missing',
        level: 'warning',
        fields: ['totals.heightP1'],
        suggestion: sum,
        params: { sum },
      });
    } else if (Math.abs(spec.totals.heightP1 - sum) > tol) {
      add({
        code: 'heightP1Mismatch',
        level: 'error',
        fields: ['totals.heightP1', 'panels.0'],
        suggestion: sum,
        params: { declared: spec.totals.heightP1, sum },
      });
    }
  }

  spec.panels.slice(1).forEach((panel, offset) => {
    const index = offset + 1;
    if (panel.topFlap === null || panel.body === null || panel.bottomFlap === null) return;
    const sum = panel.topFlap + panel.body + panel.bottomFlap;
    if (spec.totals.heightOthers !== null && Math.abs(spec.totals.heightOthers - sum) > tol) {
      add({
        code: 'heightOthersMismatch',
        level: 'error',
        fields: ['totals.heightOthers', `panels.${index}`],
        suggestion: sum,
        params: { declared: spec.totals.heightOthers, sum, panel: panel.id },
      });
    }
  });

  if (spec.totals.heightP1 !== null && spec.totals.heightOthers !== null && spec.flap.cutOffset !== null) {
    const difference = spec.totals.heightP1 - spec.totals.heightOthers;
    const expected = 2 * spec.flap.cutOffset;
    if (Math.abs(difference - expected) > tol) {
      add({
        code: 'cutOffsetMismatch',
        level: 'error',
        fields: ['flap.cutOffset', 'totals.heightP1', 'totals.heightOthers'],
        suggestion: difference / 2,
        params: { difference, expected, cutOffset: spec.flap.cutOffset },
      });
    }
  }

  const inner = parseTriplet(spec.titleBlock.innerDim);
  const outer = parseTriplet(spec.titleBlock.outerDim);
  if (inner && outer) {
    const pairs = Math.min(inner.length, outer.length);
    const diffs: number[] = [];
    let invalid = false;
    for (let index = 0; index < pairs; index += 1) {
      const delta = outer[index] - inner[index];
      diffs.push(delta);
      if (delta <= 0 || delta > 40) invalid = true;
    }
    if (invalid) {
      add({
        code: 'innerOuterMismatch',
        level: 'warning',
        fields: ['titleBlock.innerDim', 'titleBlock.outerDim'],
        params: { inner: spec.titleBlock.innerDim, outer: spec.titleBlock.outerDim },
      });
    }
  }

  if (
    spec.panels.length > 1 &&
    spec.flap.slopeInset !== null &&
    spec.flap.slopeLength !== null &&
    spec.panels[1].topFlap !== null &&
    spec.flap.slopeInset > 0
  ) {
    const run = spec.flap.slopeInset - spec.flap.slotWidth! / 2;
    const computed = Math.hypot(Math.max(run, 0), spec.panels[1].topFlap);
    if (Math.abs(computed - spec.flap.slopeLength) > 3) {
      add({
        code: 'slopeLengthMismatch',
        level: 'warning',
        fields: ['flap.slopeLength', 'flap.slopeInset', 'panels.1.topFlap'],
        suggestion: Math.round(computed * 10) / 10,
        params: {
          declared: spec.flap.slopeLength,
          computed: Math.round(computed * 10) / 10,
        },
      });
    }
  }

  const level = issues.reduce<ValidationLevel>(
    (worst, issue) => (ORDER[issue.level] > ORDER[worst] ? issue.level : worst),
    'ok',
  );

  const counts = {
    ok: issues.filter((issue) => issue.level === 'ok').length,
    warning: issues.filter((issue) => issue.level === 'warning').length,
    error: issues.filter((issue) => issue.level === 'error').length,
  };

  return { level, issues, counts };
}

/** Confidence of one field, read from the model's `confidence` map. */
export function fieldConfidence(spec: DielineSpec, group: string): number {
  const value = spec.confidence[group];
  return typeof value === 'number' ? value : 1;
}

export function flaggedFields(spec: DielineSpec, thresholds: number = 0.8): string[] {
  const flagged = new Set<string>();
  for (const [group, value] of Object.entries(spec.confidence)) {
    if (value < thresholds) flagged.add(group);
  }
  for (const item of spec.uncertain) if (item.field) flagged.add(item.field);
  return [...flagged];
}

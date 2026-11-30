import { describe, expect, it } from 'vitest';
import { applyDefaults } from '@/lib/ai';
import { buildDieline, missingFields } from '@/lib/geometry';
import { SAMPLE_SPEC } from '@/lib/geometry/sample';
import type { DielineSpec } from '@/types/dieline';

describe('applyDefaults (PRD FR-8)', () => {
  const withoutBevel: DielineSpec = {
    ...SAMPLE_SPEC,
    glueTab: { ...SAMPLE_SPEC.glueTab, bevel: null },
    uncertain: [],
  };

  it('fills an unreadable bevel so the preview can render', () => {
    const spec = applyDefaults(withoutBevel);
    expect(spec.glueTab.bevel).toBe(12);
    expect(buildDieline(spec)).not.toBeNull();
    expect(spec.uncertain).toContainEqual(
      expect.objectContaining({ field: 'glueTab.bevel' }),
    );
  });

  it('keeps the bevel the model read', () => {
    const spec = applyDefaults(SAMPLE_SPEC);
    expect(spec.glueTab.bevel).toBe(SAMPLE_SPEC.glueTab.bevel);
  });

  it('keeps the model reason when it already flagged the bevel', () => {
    const flagged: DielineSpec = {
      ...withoutBevel,
      uncertain: [{ field: 'glueTab.bevel', reason: 'No bevel angle clearly marked on drawing' }],
    };
    const spec = applyDefaults(flagged);
    expect(spec.uncertain).toHaveLength(1);
    expect(spec.uncertain[0].reason).toBe('No bevel angle clearly marked on drawing');
  });

  it('fills every required number when the model read none of them', () => {
    const empty: DielineSpec = {
      ...SAMPLE_SPEC,
      panels: SAMPLE_SPEC.panels.map((panel) => ({
        ...panel,
        width: null,
        topFlap: null,
        body: null,
        bottomFlap: null,
      })),
      glueTab: { width: null, bevel: null, side: 'right' },
      flap: { slopeInset: null, slopeLength: null, cutOffset: null, slotWidth: null },
      uncertain: [],
    };
    const spec = applyDefaults(empty);
    expect(missingFields(spec)).toEqual([]);
    expect(buildDieline(spec)).not.toBeNull();
    expect(spec.uncertain.map((item) => item.field).sort()).toEqual(
      [
        'flap.cutOffset',
        'flap.slopeInset',
        'flap.slotWidth',
        'glueTab.bevel',
        'glueTab.width',
        ...spec.panels.flatMap((_, index) =>
          ['width', 'topFlap', 'body', 'bottomFlap'].map((key) => `panels.${index}.${key}`),
        ),
      ].sort(),
    );
    expect(spec.panels[0]).toMatchObject({ width: 335, topFlap: 169, body: 369 });
    expect(spec.panels[1]).toMatchObject({ width: 338, topFlap: 163, body: 363 });
  });
});

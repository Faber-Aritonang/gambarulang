'use client';

import { useMemo } from 'react';
import { useLang } from './lang-provider';
import { missingFields } from '@/lib/geometry';
import { assumptionFields, CONFIDENCE_THRESHOLD, type DielineSpec, type Panel } from '@/types/dieline';

type Props = {
  spec: DielineSpec;
  onChange: (spec: DielineSpec) => void;
};

function toNumber(raw: string): number | null {
  if (raw.trim() === '') return null;
  const value = Number(raw.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

function MmField({
  label,
  value,
  onChange,
  assumed,
  low,
  missing,
  field,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  assumed?: boolean;
  low?: boolean;
  missing?: boolean;
  field: string;
}) {
  const { t } = useLang();
  return (
    <label className={`field${low ? ' is-low' : ''}${missing ? ' is-missing' : ''}`}>
      <span className="field-label">
        {label}
        {assumed && <em className="chip chip-assume">{t('review.assumed')}</em>}
        {missing && <em className="chip chip-missing">{t('review.required')}</em>}
        {low && <em className="chip chip-warn">!</em>}
      </span>
      <span className="field-input">
        <input
          type="number"
          step="any"
          inputMode="decimal"
          value={value ?? ''}
          data-field={field}
          aria-invalid={missing || undefined}
          onChange={(event) => onChange(toNumber(event.target.value))}
        />
        <span className="unit">{t('common.unit')}</span>
      </span>
    </label>
  );
}

function TextField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="field field-text">
      <span className="field-label">{label}</span>
      <span className="field-input">
        <input type="text" value={value} onChange={(event) => onChange(event.target.value)} />
      </span>
    </label>
  );
}

export function ParamForm({ spec, onChange }: Props) {
  const { t } = useLang();
  const assumed = useMemo(() => new Set(assumptionFields(spec)), [spec]);
  const missing = useMemo(() => new Set(missingFields(spec)), [spec]);

  const panelLow = (spec.confidence.panels ?? 1) < CONFIDENCE_THRESHOLD;
  const flapLow = (spec.confidence.flap ?? 1) < CONFIDENCE_THRESHOLD;
  const blockLow = (spec.confidence.titleBlock ?? 1) < CONFIDENCE_THRESHOLD;

  const patch = (partial: Partial<DielineSpec>) => onChange({ ...spec, ...partial });

  const updatePanel = (index: number, partial: Partial<Panel>) => {
    patch({
      panels: spec.panels.map((panel, position) =>
        position === index ? { ...panel, ...partial } : panel,
      ),
    });
  };

  const updateTitle = (partial: Partial<DielineSpec['titleBlock']>) => {
    patch({ titleBlock: { ...spec.titleBlock, ...partial } });
  };

  return (
    <div className="param-form">
      {spec.uncertain.length > 0 && (
        <section className="card card-compact card-uncertain">
          <h3 className="card-title">{t('review.lowConfidence')}</h3>
          <ul className="uncertain-list">
            {spec.uncertain.map((item, index) => (
              <li key={`${item.field}-${index}`}>
                <code>{item.field}</code>
                <span>{item.reason}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <header className="card-head">
          <h3 className="card-title">Panels</h3>
          {panelLow && <span className="badge badge-warn">{t('review.lowConfidence')}</span>}
        </header>

        {spec.panels.map((panel, index) => (
          <div className="panel-card" key={`${panel.id}-${index}`}>
            <div className="panel-head">
              <strong>{panel.id}</strong>
              <select
                aria-label={`${panel.id} ${t('fields.flapShape')}`}
                value={panel.flapShape}
                onChange={(event) =>
                  updatePanel(index, { flapShape: event.target.value as Panel['flapShape'] })
                }
              >
                <option value="rect">{t('review.flapRect')}</option>
                <option value="trapezoid">{t('review.flapTrapezoid')}</option>
              </select>
            </div>
            <div className="grid-2">
              <MmField
                label={t('fields.width')}
                value={panel.width}
                onChange={(value) => updatePanel(index, { width: value })}
                assumed={assumed.has(`panels.${index}.width`)}
                low={panelLow}
                field={`panels.${index}.width`}
                missing={missing.has(`panels.${index}.width`)}
              />
              <MmField
                label={t('fields.body')}
                value={panel.body}
                onChange={(value) => updatePanel(index, { body: value })}
                assumed={assumed.has(`panels.${index}.body`)}
                low={panelLow}
                field={`panels.${index}.body`}
                missing={missing.has(`panels.${index}.body`)}
              />
              <MmField
                label={t('fields.topFlap')}
                value={panel.topFlap}
                onChange={(value) => updatePanel(index, { topFlap: value })}
                assumed={assumed.has(`panels.${index}.topFlap`)}
                low={panelLow}
                field={`panels.${index}.topFlap`}
                missing={missing.has(`panels.${index}.topFlap`)}
              />
              <MmField
                label={t('fields.bottomFlap')}
                value={panel.bottomFlap}
                onChange={(value) => updatePanel(index, { bottomFlap: value })}
                assumed={assumed.has(`panels.${index}.bottomFlap`)}
                low={panelLow}
                field={`panels.${index}.bottomFlap`}
                missing={missing.has(`panels.${index}.bottomFlap`)}
              />
            </div>
          </div>
        ))}
      </section>

      <section className="card">
        <header className="card-head">
          <h3 className="card-title">{t('fields.glueTab')}</h3>
          {flapLow && <span className="badge badge-warn">{t('review.lowConfidence')}</span>}
        </header>
        <div className="grid-2">
          <MmField
            label={t('fields.glueWidth')}
            value={spec.glueTab.width}
            onChange={(value) => patch({ glueTab: { ...spec.glueTab, width: value } })}
            assumed={assumed.has('glueTab.width')}
            low={flapLow}
            field="glueTab.width"
            missing={missing.has('glueTab.width')}
          />
          <MmField
            label={t('fields.bevel')}
            value={spec.glueTab.bevel}
            onChange={(value) => patch({ glueTab: { ...spec.glueTab, bevel: value } })}
            assumed={assumed.has('glueTab.bevel')}
            low={flapLow}
            field="glueTab.bevel"
            missing={missing.has('glueTab.bevel')}
          />
        </div>
        <label className="field field-text">
          <span className="field-label">{t('fields.side')}</span>
          <span className="field-input">
            <select
              value={spec.glueTab.side}
              onChange={(event) =>
                patch({ glueTab: { ...spec.glueTab, side: event.target.value as 'left' | 'right' } })
              }
            >
              <option value="right">{t('fields.right')}</option>
              <option value="left">{t('fields.left')}</option>
            </select>
          </span>
        </label>
      </section>

      <section className="card">
        <header className="card-head">
          <h3 className="card-title">{t('fields.flap')}</h3>
          {flapLow && <span className="badge badge-warn">{t('review.lowConfidence')}</span>}
        </header>
        <div className="grid-2">
          <MmField
            label={t('fields.slopeInset')}
            value={spec.flap.slopeInset}
            onChange={(value) => patch({ flap: { ...spec.flap, slopeInset: value } })}
            assumed={assumed.has('flap.slopeInset')}
            low={flapLow}
            field="flap.slopeInset"
            missing={missing.has('flap.slopeInset')}
          />
          <MmField
            label={t('fields.slopeLength')}
            value={spec.flap.slopeLength}
            onChange={(value) => patch({ flap: { ...spec.flap, slopeLength: value } })}
            field="flap.slopeLength"
          />
          <MmField
            label={t('fields.cutOffset')}
            value={spec.flap.cutOffset}
            onChange={(value) => patch({ flap: { ...spec.flap, cutOffset: value } })}
            assumed={assumed.has('flap.cutOffset')}
            low={flapLow}
            field="flap.cutOffset"
            missing={missing.has('flap.cutOffset')}
          />
          <MmField
            label={t('fields.slotWidth')}
            value={spec.flap.slotWidth}
            onChange={(value) => patch({ flap: { ...spec.flap, slotWidth: value } })}
            assumed={assumed.has('flap.slotWidth')}
            field="flap.slotWidth"
            missing={missing.has('flap.slotWidth')}
          />
        </div>
      </section>

      <section className="card">
        <h3 className="card-title">{t('fields.totals')}</h3>
        <div className="grid-2">
          <MmField
            label={t('fields.totalWidth')}
            value={spec.totals.width}
            onChange={(value) => patch({ totals: { ...spec.totals, width: value } })}
            low={panelLow}
            field="totals.width"
          />
          <MmField
            label={t('fields.heightP1')}
            value={spec.totals.heightP1}
            onChange={(value) => patch({ totals: { ...spec.totals, heightP1: value } })}
            low={panelLow}
            field="totals.heightP1"
          />
          <MmField
            label={t('fields.heightOthers')}
            value={spec.totals.heightOthers}
            onChange={(value) => patch({ totals: { ...spec.totals, heightOthers: value } })}
            field="totals.heightOthers"
          />
          <MmField
            label={t('fields.safeMargin')}
            value={spec.safeMargin}
            onChange={(value) => patch({ safeMargin: value ?? 0 })}
            assumed={assumed.has('safeMargin')}
            field="safeMargin"
          />
        </div>
      </section>

      <details className="card" open={blockLow}>
        <summary className="card-head">
          <h3 className="card-title">{t('fields.titleBlock')}</h3>
          {blockLow && <span className="badge badge-warn">{t('review.lowConfidence')}</span>}
        </summary>
        <div className="grid-1">
          <TextField
            label={t('fields.company')}
            value={spec.titleBlock.company}
            onChange={(value) => updateTitle({ company: value })}
          />
          <TextField
            label={t('fields.title')}
            value={spec.titleBlock.title}
            onChange={(value) => updateTitle({ title: value })}
          />
        </div>
        <div className="grid-2">
          <TextField
            label={t('fields.status')}
            value={spec.titleBlock.status}
            onChange={(value) => updateTitle({ status: value })}
          />
          <TextField
            label={t('fields.date')}
            value={spec.titleBlock.date}
            onChange={(value) => updateTitle({ date: value })}
          />
          <TextField
            label={t('fields.preparedBy')}
            value={spec.titleBlock.preparedBy}
            onChange={(value) => updateTitle({ preparedBy: value })}
          />
          <TextField
            label={t('fields.checkedBy')}
            value={spec.titleBlock.checkedBy}
            onChange={(value) => updateTitle({ checkedBy: value })}
          />
          <TextField
            label={t('fields.innerDim')}
            value={spec.titleBlock.innerDim}
            onChange={(value) => updateTitle({ innerDim: value })}
          />
          <TextField
            label={t('fields.outerDim')}
            value={spec.titleBlock.outerDim}
            onChange={(value) => updateTitle({ outerDim: value })}
          />
          <TextField
            label={t('fields.material')}
            value={spec.titleBlock.material}
            onChange={(value) => updateTitle({ material: value })}
          />
          <TextField
            label={t('fields.flute')}
            value={spec.titleBlock.flute}
            onChange={(value) => updateTitle({ flute: value })}
          />
        </div>
        <div className="grid-1">
          <TextField
            label={t('fields.type')}
            value={spec.titleBlock.type}
            onChange={(value) => updateTitle({ type: value })}
          />
        </div>
        <div className="grid-2">
          <MmField
            label={t('fields.grossWeightKg')}
            value={spec.titleBlock.grossWeightKg}
            onChange={(value) => updateTitle({ grossWeightKg: value })}
            field="titleBlock.grossWeightKg"
          />
          <MmField
            label={t('fields.volumeM3')}
            value={spec.titleBlock.volumeM3}
            onChange={(value) => updateTitle({ volumeM3: value })}
            field="titleBlock.volumeM3"
          />
          <TextField
            label={t('fields.palletSize')}
            value={spec.titleBlock.pallet.size}
            onChange={(value) => updateTitle({ pallet: { ...spec.titleBlock.pallet, size: value } })}
          />
          <MmField
            label={t('fields.maxStack')}
            value={spec.titleBlock.pallet.maxStack}
            onChange={(value) => updateTitle({ pallet: { ...spec.titleBlock.pallet, maxStack: value } })}
            field="titleBlock.pallet.maxStack"
          />
          <MmField
            label={t('fields.cartonPerTier')}
            value={spec.titleBlock.pallet.cartonPerTier}
            onChange={(value) =>
              updateTitle({ pallet: { ...spec.titleBlock.pallet, cartonPerTier: value } })
            }
            field="titleBlock.pallet.cartonPerTier"
          />
          <MmField
            label={t('fields.cartonPerPallet')}
            value={spec.titleBlock.pallet.cartonPerPallet}
            onChange={(value) =>
              updateTitle({ pallet: { ...spec.titleBlock.pallet, cartonPerPallet: value } })
            }
            field="titleBlock.pallet.cartonPerPallet"
          />
        </div>
        <label className="field field-text">
          <span className="field-label">{t('fields.notes')}</span>
          <textarea
            rows={3}
            value={spec.titleBlock.notes.join('\n')}
            onChange={(event) =>
              updateTitle({ notes: event.target.value.split('\n').filter((line) => line.trim()) })
            }
          />
        </label>
      </details>
    </div>
  );
}

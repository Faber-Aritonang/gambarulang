'use client';

import { useState } from 'react';
import { useLang } from './lang-provider';
import { apiErrorText } from '@/lib/i18n';
import type { ApiErrorBody } from '@/lib/api-types';

type Format = 'svg' | 'pdf' | 'dxf' | 'png';

const FORMATS: Format[] = ['svg', 'pdf', 'dxf', 'png'];

type Props = {
  jobId: string;
  revision: number;
  disabled: boolean;
};

function Switch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="switch">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="switch-track" aria-hidden="true">
        <span className="switch-knob" />
      </span>
      <span>{label}</span>
    </label>
  );
}

export function ExportPanel({ jobId, revision, disabled }: Props) {
  const { t, lang } = useLang();
  const [format, setFormat] = useState<Format>('svg');
  const [paper, setPaper] = useState<'A3' | 'A4'>('A3');
  const [fit, setFit] = useState<'fit' | '1:1'>('fit');
  const [dimensions, setDimensions] = useState(true);
  const [safeGuides, setSafeGuides] = useState(true);
  const [printAreas, setPrintAreas] = useState(true);
  const [titleBlock, setTitleBlock] = useState(true);
  const [textScale, setTextScale] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/jobs/${jobId}/export?format=${format}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          format,
          paper,
          fit,
          dimensions,
          safeGuides,
          printAreas,
          titleBlock,
          textScale,
        }),
      });

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as ApiErrorBody | null;
        setError(
          data
            ? apiErrorText(lang, data.error.code, data.error.params, data.error.message)
            : t('export.error'),
        );
        return;
      }

      const blob = await response.blob();
      const disposition = response.headers.get('Content-Disposition') ?? '';
      const match = disposition.match(/filename="([^"]+)"/);
      const fileName = match?.[1] ?? `dieline.${format}`;

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError(t('export.error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card export-card">
      <h3 className="card-title">{t('review.export')}</h3>

      <div className="field-label">{t('export.format')}</div>
      <div className="segmented" role="group" aria-label={t('export.format')}>
        {FORMATS.map((item) => (
          <button
            type="button"
            key={item}
            className={format === item ? 'is-active' : ''}
            onClick={() => setFormat(item)}
            aria-pressed={format === item}
          >
            {item.toUpperCase()}
          </button>
        ))}
      </div>

      <div className="grid-2">
        <label className="field field-text">
          <span className="field-label">{t('export.paper')}</span>
          <span className="field-input">
            <select value={paper} onChange={(event) => setPaper(event.target.value as 'A3' | 'A4')}>
              <option value="A3">A3 (420 × 297)</option>
              <option value="A4">A4 (297 × 210)</option>
            </select>
          </span>
        </label>
        <label className="field field-text">
          <span className="field-label">{t('export.fit')}</span>
          <span className="field-input">
            <select value={fit} onChange={(event) => setFit(event.target.value as 'fit' | '1:1')}>
              <option value="fit">{t('export.fitLabel')}</option>
              <option value="1:1">{t('export.oneToOne')}</option>
            </select>
          </span>
        </label>
      </div>

      <div className="switch-grid">
        <Switch label={t('export.dimensions')} checked={dimensions} onChange={setDimensions} />
        <Switch label={t('export.guides')} checked={safeGuides} onChange={setSafeGuides} />
        <Switch label={t('export.printAreas')} checked={printAreas} onChange={setPrintAreas} />
        <Switch label={t('export.titleBlock')} checked={titleBlock} onChange={setTitleBlock} />
      </div>

      <label className="field">
        <span className="field-label">
          {t('export.textScale')}
          <em className="chip">{textScale.toFixed(1)}×</em>
        </span>
        <input
          type="range"
          min={0.6}
          max={1.8}
          step={0.1}
          value={textScale}
          onChange={(event) => setTextScale(Number(event.target.value))}
        />
      </label>

      <button
        type="button"
        className="button button-primary button-full"
        onClick={download}
        disabled={disabled || busy}
      >
        {busy ? t('export.exporting') : `${t('export.download')} ${format.toUpperCase()}`}
      </button>

      <p className="side-note">{t('export.revisionNote', { n: revision })}</p>
      {error && <p className="inline-error">{error}</p>}
    </section>
  );
}

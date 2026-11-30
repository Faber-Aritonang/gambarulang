'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { LangToggle, useLang } from './lang-provider';
import { ParamForm } from './param-form';
import { ExportPanel } from './export-panel';
import { apiErrorText, type MessageKey } from '@/lib/i18n';
import { buildDieline, missingFields } from '@/lib/geometry';
import { buildPageSvg } from '@/lib/export/svg';
import { validateSpec } from '@/lib/validation';
import type { AnalyzeResponse, ApiErrorBody, JobResponse, PublicJob } from '@/lib/api-types';
import type { DielineSpec } from '@/types/dieline';

type View = { zoom: number; x: number; y: number };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Inline SVG previews must not repeat the layer ids of the export markup. */
function forInline(svg: string): string {
  return svg.replace(/ id="(CUT|CREASE|GUIDE|DIMENSIONS|TITLEBLOCK)"/g, '');
}

function ZoomStage({
  view,
  setView,
  children,
  label,
}: {
  view: View;
  setView: React.Dispatch<React.SetStateAction<View>>;
  children: React.ReactNode;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      setView((current) => ({
        ...current,
        zoom: clamp(current.zoom * (event.deltaY < 0 ? 1.12 : 0.89), 0.4, 5),
      }));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [setView]);

  return (
    <div
      ref={ref}
      className="canvas-stage"
      role="img"
      aria-label={label}
      onPointerDown={(event) => {
        drag.current = { x: event.clientX - view.x, y: event.clientY - view.y };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        setView((current) => ({
          ...current,
          x: event.clientX - drag.current!.x,
          y: event.clientY - drag.current!.y,
        }));
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
    >
      <div
        className="canvas-content"
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function ReviewWorkspace({ jobId }: { jobId: string }) {
  const { t, lang } = useLang();
  const [job, setJob] = useState<PublicJob | null>(null);
  const [draft, setDraft] = useState<DielineSpec | null>(null);
  const [baseline, setBaseline] = useState<DielineSpec | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [opacity, setOpacity] = useState(55);
  const [overlayScale, setOverlayScale] = useState(100);
  const [view, setView] = useState<View>({ zoom: 1, x: 0, y: 0 });

  useEffect(() => {
    let active = true;
    fetch(`/api/jobs/${jobId}`)
      .then(async (response) => {
        const data = (await response.json()) as JobResponse | ApiErrorBody;
        if (!active) return;
        if (!response.ok || data.ok === false) {
          const body = data as ApiErrorBody;
          setLoadError(apiErrorText(lang, body.error.code, body.error.params, body.error.message));
          setLoadState('error');
          return;
        }
        setJob(data.job);
        setDraft(data.job.spec);
        setBaseline(data.job.spec);
        setLoadState('ready');
      })
      .catch(() => {
        if (!active) return;
        setLoadError(t('errors.INTERNAL'));
        setLoadState('error');
      });
    return () => {
      active = false;
    };
  }, [jobId, lang, t]);

  const validation = useMemo(() => (draft ? validateSpec(draft) : null), [draft]);
  const geometry = useMemo(() => (draft ? buildDieline(draft) : null), [draft]);

  // The preview uses the same A3 layout as the PDF, so dimension text keeps the
  // printed size instead of shrinking to sub-pixel height on a 1:1 sheet.
  const preview = useMemo(() => {
    if (!geometry || !draft) return null;
    return buildPageSvg(geometry, draft, {
      paper: 'A3',
      fit: 'fit',
      dimensions: true,
      safeGuides: true,
      printAreas: true,
      titleBlock: false,
      textScale: 1,
      scale: 1,
    });
  }, [geometry, draft]);

  const overlay = useMemo(() => {
    if (!geometry || !draft) return null;
    return buildPageSvg(geometry, draft, {
      paper: 'A3',
      fit: 'fit',
      dimensions: false,
      safeGuides: true,
      printAreas: false,
      titleBlock: false,
      textScale: 1,
      scale: 1,
    });
  }, [geometry, draft]);

  const apply = useCallback(async () => {
    if (!draft) return;
    setSaving(true);
    setApplyError(null);
    try {
      const response = await fetch(`/api/jobs/${jobId}/spec`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spec: draft }),
      });
      const data = await response.json();
      if (!response.ok) {
        const body = data as ApiErrorBody;
        setApplyError(apiErrorText(lang, body.error.code, body.error.params, body.error.message));
        return;
      }
      setJob((data as JobResponse).job);
      setBaseline(draft);
      setSavedAt(Date.now());
    } catch {
      setApplyError(t('errors.INTERNAL'));
    } finally {
      setSaving(false);
    }
  }, [draft, jobId, lang, t]);

  const reset = useCallback(() => {
    if (baseline) setDraft(baseline);
  }, [baseline]);

  // Re-runs the model on the stored image and bypasses the upload cache, so a
  // job analysed before the assumption defaults existed picks them up.
  const reanalyze = useCallback(async () => {
    if (!job) return;
    if (!window.confirm(t('review.reanalyzeConfirm'))) return;
    setReanalyzing(true);
    setApplyError(null);
    setSavedAt(null);
    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId, force: true }),
      });
      const data = (await response.json()) as AnalyzeResponse | ApiErrorBody;
      if (!response.ok || data.ok === false) {
        const body = data as ApiErrorBody;
        setApplyError(apiErrorText(lang, body.error.code, body.error.params, body.error.message));
        return;
      }
      setJob(data.job);
      setDraft(data.job.spec);
      setBaseline(data.job.spec);
    } catch {
      setApplyError(t('errors.INTERNAL'));
    } finally {
      setReanalyzing(false);
    }
  }, [job, jobId, lang, t]);

  const missing = validation?.issues.some((issue) => issue.level === 'error') ?? true;
  const missingPaths = useMemo(() => (draft ? missingFields(draft) : []), [draft]);

  // The geometry gate blocks the preview on empty numbers, so name them instead
  // of leaving the user to hunt for the one red field further down the page.
  const fieldLabel = useCallback(
    (path: string) => {
      const panelMatch = /^panels\.(\d+)\.(\w+)$/.exec(path);
      if (panelMatch) {
        const index = Number(panelMatch[1]);
        const id = draft?.panels[index]?.id ?? `${t('review.panel')} ${index + 1}`;
        return `${id} · ${t(`fields.${panelMatch[2]}` as MessageKey)}`;
      }
      const key = path === 'glueTab.width' ? 'fields.glueWidth' : `fields.${path.split('.').pop()}`;
      return t(key as MessageKey);
    },
    [draft, t],
  );
  const missingLabels = missingPaths.map(fieldLabel);

  const focusFirstMissing = () => {
    const first = missingPaths[0];
    if (!first) return;
    const input = document.querySelector<HTMLInputElement>(`[data-field="${first}"]`);
    input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    input?.focus({ preventScroll: true });
  };

  return (
    <main className="shell shell-wide">
      <header className="topbar">
        <div className="brand">
          <Link href="/" className="brand-link">
            {t('app.name')}
          </Link>
          <span className="brand-version">{job ? `· ${t('review.revision')} ${job.revision}` : ''}</span>
        </div>
        <div className="topbar-right">
          {job?.model && <code className="model-tag">{job.model}</code>}
          <LangToggle />
        </div>
      </header>

      <div className="review-heading">
        <div>
          <Link href="/" className="link-button">
            ← {t('nav.back')}
          </Link>
          <h1>{job?.sourceName || t('review.loading')}</h1>
          {job && (
            <p className="review-meta">
              {job.width && job.height ? `${job.width} × ${job.height} px` : t('review.sourceMissing')}
            </p>
          )}
        </div>
        <div className="review-actions">
          <button
            type="button"
            className="button button-ghost"
            onClick={reanalyze}
            disabled={!job || reanalyzing || saving}
          >
            {reanalyzing ? t('review.reanalyzing') : t('review.reanalyze')}
          </button>
          <button type="button" className="button button-ghost" onClick={reset} disabled={!baseline}>
            {t('review.reset')}
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={apply}
            disabled={!draft || saving}
          >
            {saving ? t('review.applying') : t('review.apply')}
          </button>
        </div>
      </div>

      {loadState === 'loading' && <div className="placeholder">{t('review.loading')}</div>}

      {loadState === 'error' && (
        <div className="notice notice-error" role="alert">
          <strong>{loadError ?? t('review.notFound')}</strong>
          <Link href="/" className="link-button">
            {t('nav.back')}
          </Link>
        </div>
      )}

      {loadState === 'ready' && job && !draft && (
        <div className="notice notice-warn" role="status">
          <strong>{t('review.noSpec')}</strong>
        </div>
      )}

      {applyError && (
        <div className="notice notice-error" role="alert">
          <strong>{applyError}</strong>
        </div>
      )}

      {savedAt !== null && !applyError && (
        <p className="saved-line" role="status">
          ✓ {t('review.applied')} · {new Date(savedAt).toLocaleTimeString()}
        </p>
      )}

      {draft && job && (
        <div className="review-grid">
          <section className="canvas-column">
            <header className="canvas-head">
              <h2>{t('review.source')}</h2>
              <div className="canvas-tools">
                <label className="inline-range">
                  {t('review.opacity')}
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={opacity}
                    onChange={(event) => setOpacity(Number(event.target.value))}
                  />
                  <span>{opacity}%</span>
                </label>
                <label className="inline-range">
                  {t('review.overlayScale')}
                  <input
                    type="range"
                    min={70}
                    max={130}
                    step={1}
                    value={overlayScale}
                    onChange={(event) => setOverlayScale(Number(event.target.value))}
                  />
                  <span>{overlayScale}%</span>
                </label>
              </div>
            </header>

            <ZoomStage view={view} setView={setView} label={t('review.source')}>
              {job.hasSource ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  className="canvas-image"
                  src={`/api/jobs/${jobId}/source`}
                  alt={t('review.source')}
                  draggable={false}
                />
              ) : (
                <div className="canvas-empty">{t('review.sourceMissing')}</div>
              )}
              {overlay && (
                <div
                  className="canvas-overlay"
                  style={{
                    opacity: opacity / 100,
                    transform: `scale(${overlayScale / 100})`,
                  }}
                  dangerouslySetInnerHTML={{ __html: forInline(overlay.svg) }}
                />
              )}
            </ZoomStage>
          </section>

          <section className="canvas-column">
            <header className="canvas-head">
              <h2>{t('review.render')}</h2>
              <div className="canvas-tools">
                <button
                  type="button"
                  className="mini-button"
                  onClick={() => setView({ zoom: 1, x: 0, y: 0 })}
                >
                  {t('review.resetView')}
                </button>
                <button
                  type="button"
                  className="mini-button"
                  aria-label={t('review.zoomOut')}
                  onClick={() =>
                    setView((current) => ({ ...current, zoom: clamp(current.zoom / 1.25, 0.4, 5) }))
                  }
                >
                  −
                </button>
                <span className="zoom-readout" aria-label={t('review.zoom')}>
                  {Math.round(view.zoom * 100)}%
                </span>
                <button
                  type="button"
                  className="mini-button"
                  aria-label={t('review.zoomIn')}
                  onClick={() =>
                    setView((current) => ({ ...current, zoom: clamp(current.zoom * 1.25, 0.4, 5) }))
                  }
                >
                  +
                </button>
              </div>
            </header>

            <ZoomStage view={view} setView={setView} label={t('review.render')}>
              {preview ? (
                <div
                  className="canvas-svg"
                  dangerouslySetInnerHTML={{ __html: forInline(preview.svg) }}
                />
              ) : (
                <div className="canvas-empty">
                  <div className="canvas-empty-inner">
                    <p>{t('review.placeholder')}</p>
                    {missingLabels.length > 0 && (
                      <>
                        <p>{t('review.missingList', { fields: missingLabels.join(', ') })}</p>
                        <button type="button" className="mini-button" onClick={focusFirstMissing}>
                          {t('review.fillNow')}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </ZoomStage>
            <p className="canvas-note">{t('review.hint')}</p>
          </section>

          <aside className="sidebar">
            <section className="card validation-card">
              <header className="card-head">
                <h3 className="card-title">{t('review.validation')}</h3>
                <span className={`badge badge-${validation?.level ?? 'ok'}`}>
                  {validation?.level === 'error'
                    ? `${validation.counts.error} error`
                    : validation?.level === 'warning'
                      ? `${validation.counts.warning} warning`
                      : t('validation.ok')}
                </span>
              </header>

              {validation && validation.issues.length === 0 && (
                <p className="ok-line">{t('review.noIssues')}</p>
              )}

              <ul className="validation-list">
                {validation?.issues.map((issue, index) => (
                  <li key={`${issue.code}-${index}`} className={`issue issue-${issue.level}`}>
                    <span className="issue-mark" aria-hidden="true">
                      {issue.level === 'error' ? '✕' : '!'}
                    </span>
                    <span>
                      {t(`validation.${issue.code}` as MessageKey, {
                        ...issue.params,
                        fields: (issue.fields ?? []).map(fieldLabel).join(', '),
                      })}
                    </span>
                  </li>
                ))}
              </ul>

              {missing && <p className="inline-error">{t('review.missing')}</p>}
            </section>

            <section className="card confidence-card">
              <h3 className="card-title">{t('review.confidence')}</h3>
              <div className="confidence-rows">
                {(['panels', 'flap', 'titleBlock'] as const).map((group) => {
                  const value = draft.confidence[group] ?? 1;
                  return (
                    <div className="confidence-row" key={group}>
                      <span>{group}</span>
                      <span className="confidence-bar">
                        <span
                          className={value < 0.8 ? 'is-low' : ''}
                          style={{ width: `${Math.round(value * 100)}%` }}
                        />
                      </span>
                      <code>{Math.round(value * 100)}%</code>
                    </div>
                  );
                })}
              </div>
            </section>

            <ParamForm spec={draft} onChange={setDraft} />
            <ExportPanel jobId={jobId} revision={job.revision} disabled={!geometry || missing} />
          </aside>
        </div>
      )}
    </main>
  );
}

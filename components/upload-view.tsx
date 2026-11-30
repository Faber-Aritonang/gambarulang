'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LangToggle, useLang } from './lang-provider';
import { apiErrorText } from '@/lib/i18n';
import type { ApiErrorBody, StatusResponse, UploadResponse } from '@/lib/api-types';

type Phase = 'idle' | 'uploading' | 'analyzing' | 'validating' | 'rendering';

const STEPS: Array<{ id: Phase; key: 'steps.upload' | 'steps.analyze' | 'steps.validate' | 'steps.render' }> = [
  { id: 'uploading', key: 'steps.upload' },
  { id: 'analyzing', key: 'steps.analyze' },
  { id: 'validating', key: 'steps.validate' },
  { id: 'rendering', key: 'steps.render' },
];

const ORDER: Record<Phase, number> = {
  idle: 0,
  uploading: 1,
  analyzing: 2,
  validating: 3,
  rendering: 4,
};

export function UploadView() {
  const { t, lang } = useLang();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusResponse['ai'] | null>(null);
  const [sampleBusy, setSampleBusy] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/status')
      .then((response) => response.json())
      .then((data: StatusResponse) => {
        if (active && data.ok) setStatus(data.ai);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const start = useCallback(
    async (file: File) => {
      setError(null);
      setPhase('uploading');

      try {
        const form = new FormData();
        form.append('file', file);
        const uploadResponse = await fetch('/api/upload', { method: 'POST', body: form });
        const uploadData = (await uploadResponse.json()) as UploadResponse | ApiErrorBody;

        if (!uploadResponse.ok || uploadData.ok === false) {
          const body = uploadData as ApiErrorBody;
          setError(apiErrorText(lang, body.error.code, body.error.params, body.error.message));
          setPhase('idle');
          return;
        }

        const job = uploadData.job;
        if (job.status === 'ready') {
          setPhase('rendering');
          router.push(`/review/${job.id}`);
          return;
        }

        setPhase('analyzing');
        const analyzeResponse = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jobId: job.id }),
        });
        const analyzeData = await analyzeResponse.json();

        if (!analyzeResponse.ok) {
          const body = analyzeData as ApiErrorBody;
          setError(apiErrorText(lang, body.error.code, body.error.params, body.error.message));
          setPhase('idle');
          return;
        }

        setPhase('validating');
        setPhase('rendering');
        router.push(`/review/${job.id}`);
      } catch {
        setError(t('errors.AI_REQUEST_FAILED'));
        setPhase('idle');
      }
    },
    [lang, router, t],
  );

  const openSample = useCallback(async () => {
    setSampleBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/jobs/sample', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) {
        const body = data as ApiErrorBody;
        setError(apiErrorText(lang, body.error.code, body.error.params, body.error.message));
        return;
      }
      router.push(`/review/${data.job.id}`);
    } catch {
      setError(t('errors.INTERNAL'));
    } finally {
      setSampleBusy(false);
    }
  }, [lang, router, t]);

  const onDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragging(false);
      const file = event.dataTransfer.files?.[0];
      if (file) void start(file);
    },
    [start],
  );

  const busy = phase !== 'idle';

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22">
              <path d="M3 3h18v18H3z" fill="none" stroke="currentColor" strokeWidth="1.4" />
              <path d="M3 9h18M9 9v12M15 9v12" fill="none" stroke="currentColor" strokeWidth="1.1" />
              <path d="M12 3v6" fill="none" stroke="currentColor" strokeWidth="1.1" strokeDasharray="2 2" />
            </svg>
          </span>
          <span className="brand-name">{t('app.name')}</span>
          <span className="brand-version">v1.0</span>
        </div>
        <div className="topbar-right">
          <span className={`status-pill ${status?.configured ? 'is-ready' : 'is-warn'}`}>
            <span className="dot" aria-hidden="true" />
            {status?.configured ? t('nav.statusReady') : t('nav.statusMissing')}
            {status?.configured && <code>{status.model}</code>}
          </span>
          <LangToggle />
        </div>
      </header>

      <section className="hero">
        <h1>{t('upload.title')}</h1>
        <p className="hero-sub">{t('upload.subtitle')}</p>
        <p className="hero-principle">
          <span className="rule" aria-hidden="true" />
          {t('app.principle')}
        </p>
      </section>

      {status && !status.configured && (
        <div className="notice notice-warn" role="status">
          <strong>{t('upload.noKeyTitle')}</strong>
          <p>{t('upload.noKeyBody')}</p>
        </div>
      )}

      {error && (
        <div className="notice notice-error" role="alert">
          <strong>{error}</strong>
          <button type="button" className="link-button" onClick={() => setError(null)}>
            {t('common.close')}
          </button>
        </div>
      )}

      <section className="upload-grid">
        <div
          className={`dropzone${dragging ? ' is-dragging' : ''}${busy ? ' is-busy' : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          onClick={() => !busy && inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click();
          }}
          aria-label={t('upload.drop')}
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void start(file);
              event.target.value = '';
            }}
          />

          <div className="dropzone-icon" aria-hidden="true">
            <svg viewBox="0 0 48 48" width="42" height="42">
              <path d="M6 34V10h22l14 6v18z" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <path d="M28 10v6h14" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <path d="M6 22h36M6 28h36" fill="none" stroke="currentColor" strokeWidth="1.2" strokeDasharray="3 3" />
              <path d="M18 40h12" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          </div>

          {busy ? (
            <div className="progress">
              <p className="dropzone-title">{t('review.working')}</p>
              <ol className="steps">
                {STEPS.map((step) => {
                  const done = ORDER[phase] > ORDER[step.id];
                  const active = phase === step.id;
                  return (
                    <li key={step.id} className={active ? 'is-active' : done ? 'is-done' : ''}>
                      <span className="step-dot" aria-hidden="true" />
                      {t(step.key)}
                    </li>
                  );
                })}
              </ol>
            </div>
          ) : (
            <>
              <p className="dropzone-title">{t('upload.drop')}</p>
              <p className="dropzone-hint">{t('upload.dropHint')}</p>
              <p className="dropzone-formats">{t('upload.formats')}</p>
            </>
          )}
        </div>

        <aside className="upload-side">
          <div className="side-block">
            <span className="side-label">{t('upload.boxType')}</span>
            <div className="select-static">
              <strong>RSC</strong>
              <span>{t('upload.rscOnly')}</span>
            </div>
          </div>

          <div className="side-block">
            <button type="button" className="button button-ghost" onClick={openSample} disabled={sampleBusy}>
              {sampleBusy ? t('review.loading') : t('upload.sample')}
            </button>
            <p className="side-note">{t('upload.sampleHint')}</p>
          </div>

          <ul className="feature-list">
            <li>{t('app.principle')}</li>
            <li>{t('nav.privacy')}</li>
            <li>{t('upload.privacy')}</li>
          </ul>
        </aside>
      </section>
    </main>
  );
}

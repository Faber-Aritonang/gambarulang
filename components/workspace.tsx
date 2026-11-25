'use client';

import { useEffect, useMemo, useState } from 'react';
import type { GenerateFailure, GenerateSuccess, StatusResponse } from '@/lib/api-types';

const ACCEPT = '.dwg,.dxf,.psd,.ai,.pdf,.svg,.jpg,.jpeg,.png,.webp,.tif,.tiff';
const PREVIEWABLE = /\.(png|jpe?g|webp)$/i;
const PAPERS = ['A4', 'A3', 'A2', 'A1', 'A0'] as const;

const SHEET_FIELDS = [
  { key: 'project', label: 'Proyek', placeholder: 'Nama proyek', max: 60 },
  { key: 'title', label: 'Judul gambar', placeholder: 'Bawaan: nama berkas', max: 80 },
  { key: 'number', label: 'No. gambar', placeholder: 'Contoh: A-101', max: 24 },
  { key: 'revision', label: 'Revisi', placeholder: '0', max: 8 },
  { key: 'author', label: 'Digambar oleh', placeholder: 'Nama', max: 40 },
  { key: 'scale', label: 'Skala', placeholder: 'NTS', max: 16 },
] as const;

type Mode = 'ai' | 'trace';
type Paper = (typeof PAPERS)[number];
type Orientation = 'landscape' | 'portrait';
type SheetFieldKey = (typeof SHEET_FIELDS)[number]['key'];
type SheetFields = Record<SheetFieldKey, string>;
type UiError = { message: string; hint?: string };

function todayIso(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function base64ToBlob(base64: string, type: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

export function Workspace() {
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [mode, setMode] = useState<Mode>('ai');
  const [prompt, setPrompt] = useState('');
  const [paper, setPaper] = useState<Paper>('A3');
  const [orientation, setOrientation] = useState<Orientation>('landscape');
  const [titleBlock, setTitleBlock] = useState(true);
  const [sheet, setSheet] = useState<SheetFields>({
    project: '',
    title: '',
    number: '',
    revision: '',
    author: '',
    scale: '',
  });
  const [drawingDate, setDrawingDate] = useState(todayIso);
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<GenerateSuccess | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [error, setError] = useState<UiError | null>(null);

  const aiUnavailable = status !== null && !status.ai.configured;

  useEffect(() => {
    let alive = true;

    fetch('/api/status')
      .then((response) => response.json())
      .then((data: StatusResponse) => {
        if (!alive) return;
        setStatus(data);
        if (!data.ai.configured) setMode('trace');
      })
      .catch(() => {
        if (alive) setStatus(null);
      });

    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!file || !PREVIEWABLE.test(file.name)) {
      setFilePreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setFilePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (!result) {
      setPdfUrl(null);
      return;
    }
    const url = URL.createObjectURL(base64ToBlob(result.pdfBase64, 'application/pdf'));
    setPdfUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [result]);

  const stageState = useMemo(() => {
    if (busy) return 'busy';
    if (error) return 'error';
    if (result) return 'result';
    return 'empty';
  }, [busy, error, result]);

  function resetOutput() {
    setResult(null);
    setError(null);
  }

  function acceptFile(next: File | undefined) {
    if (!next) return;
    setFile(next);
    resetOutput();
  }

  async function generate() {
    if (!file || busy) return;
    setBusy(true);
    resetOutput();

    try {
      const body = new FormData();
      body.append('file', file);
      body.append('prompt', prompt);
      body.append('mode', mode);
      body.append('paper', paper);
      body.append('orientation', orientation);
      body.append('titleBlock', titleBlock ? '1' : '0');
      body.append('drawingDate', drawingDate);
      for (const [key, value] of Object.entries(sheet)) body.append(key === 'title' ? 'drawingTitle' : key, value);

      const response = await fetch('/api/generate', { method: 'POST', body });
      const payload = (await response.json()) as GenerateSuccess | GenerateFailure;

      if (!response.ok || !payload.ok) {
        const failure = payload as GenerateFailure;
        setError({
          message: failure?.error?.message ?? 'Proses gagal tanpa keterangan.',
          hint: failure?.error?.hint,
        });
        return;
      }

      setResult(payload);
    } catch {
      setError({
        message: 'Server tidak menjawab.',
        hint: 'Periksa koneksi lalu tekan Susun PDF sekali lagi.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <h1>Meja Gambar</h1>
          <p>
            Gambar teknik masuk, keluar sebagai PDF vektor satu halaman. Pilih kertas A4 sampai
            A0, potret atau lanskap, dengan blok judul berisi data proyek. Garis tetap garis, bukan
            piksel yang diperbesar.
          </p>
        </div>
        <p className="model-chip" data-on={status?.ai.configured ? 'true' : 'false'}>
          <span className="dot" aria-hidden="true" />
          {status === null
            ? 'Status model tidak terbaca'
            : status.ai.configured
              ? `Model siap: ${status.ai.model}`
              : 'Model belum diatur di server'}
        </p>
      </header>

      <main className="workspace">
        <div className="column">
          <section className="sheet" aria-labelledby="input-title">
            <div className="sheet-head">
              <span className="num">01</span>
              <h2 id="input-title">Berkas masukan</h2>
            </div>

            <label
              className="drop"
              htmlFor="file-input"
              data-active={dragging}
              data-filled={Boolean(file)}
              onDragOver={(event) => {
                event.preventDefault();
                if (!busy) setDragging(true);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setDragging(false);
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                if (busy) return;
                acceptFile(event.dataTransfer.files[0]);
              }}
            >
              <input
                id="file-input"
                className="sr-only"
                type="file"
                accept={ACCEPT}
                disabled={busy}
                aria-describedby="format-hint"
                onChange={(event) => {
                  acceptFile(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />

              {filePreview ? (
                <span className="drop-preview">
                  <img src={filePreview} alt={`Isi berkas ${file?.name ?? ''}`} />
                </span>
              ) : file ? (
                <span className="file-stamp" aria-hidden="true">
                  {file.name.split('.').pop()?.toUpperCase()}
                </span>
              ) : (
                <span className="drop-mark" aria-hidden="true" />
              )}

              <span className="drop-title">
                {file ? file.name : dragging ? 'Lepaskan berkas di sini' : 'Letakkan berkas di sini'}
              </span>
              <span className="drop-sub">
                {file
                  ? `${formatBytes(file.size)} · ganti berkas dengan klik`
                  : 'atau klik untuk memilih dari komputer'}
              </span>
            </label>

            <p className="format-hint" id="format-hint">
              Format: DWG, DXF, PSD, AI, PDF, SVG, JPG, PNG, WebP, TIFF. Maksimal 30 MB. Halaman
              pertama dipakai untuk berkas berhalaman banyak.
            </p>
          </section>

          <section className="sheet" aria-labelledby="prompt-title">
            <div className="sheet-head">
              <span className="num">02</span>
              <h2 id="prompt-title">Prompt generasi</h2>
            </div>

            <div className="field">
              <span className="field-label" id="mode-label">
                Mode olah
              </span>
              <div className="modes" role="group" aria-labelledby="mode-label">
                <button
                  type="button"
                  aria-pressed={mode === 'ai'}
                  disabled={busy || aiUnavailable}
                  onClick={() => setMode('ai')}
                >
                  Interpretasi AI
                </button>
                <button
                  type="button"
                  aria-pressed={mode === 'trace'}
                  disabled={busy}
                  onClick={() => setMode('trace')}
                >
                  Jejak vektor
                </button>
              </div>
              <p className="field-note">
                {aiUnavailable
                  ? 'Mode AI belum aktif karena AI_API_KEY belum diisi di server. Isi berkas .env.local lalu mulai ulang server.'
                  : mode === 'ai'
                    ? 'Model membaca gambar lalu menggambar ulang sebagai jalur SVG. Cocok untuk gambar yang perlu dirapikan.'
                    : 'Garis dijejak langsung dari piksel tanpa model. Untuk DXF dan SVG, vektor aslinya dipakai apa adanya.'}
              </p>
            </div>

            <div className="field">
              <span className="field-label" id="paper-label">
                Ukuran kertas
              </span>
              <div className="modes five" role="group" aria-labelledby="paper-label">
                {PAPERS.map((size) => (
                  <button
                    key={size}
                    type="button"
                    aria-pressed={paper === size}
                    disabled={busy}
                    onClick={() => setPaper(size)}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <span className="field-label" id="orientation-label">
                Orientasi dan blok judul
              </span>
              <div className="paper-row" role="group" aria-labelledby="orientation-label">
                <div className="modes two">
                  <button
                    type="button"
                    aria-pressed={orientation === 'landscape'}
                    disabled={busy}
                    onClick={() => setOrientation('landscape')}
                  >
                    Lanskap
                  </button>
                  <button
                    type="button"
                    aria-pressed={orientation === 'portrait'}
                    disabled={busy}
                    onClick={() => setOrientation('portrait')}
                  >
                    Potret
                  </button>
                </div>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={titleBlock}
                    disabled={busy}
                    onChange={(event) => setTitleBlock(event.target.checked)}
                  />
                  <span>Blok judul</span>
                </label>
              </div>
              <p className="field-note">
                Satu halaman, margin 12 mm. Blok judul diletakkan di kanan bawah dan area gambar
                disisakan di atasnya, jadi keduanya tidak bertumpuk.
              </p>

              {titleBlock ? (
                <div className="title-fields">
                  {SHEET_FIELDS.map((field) => (
                    <label key={field.key}>
                      <span>{field.label}</span>
                      <input
                        type="text"
                        value={sheet[field.key]}
                        maxLength={field.max}
                        disabled={busy}
                        placeholder={field.placeholder}
                        onChange={(event) =>
                          setSheet((prev) => ({ ...prev, [field.key]: event.target.value }))
                        }
                      />
                    </label>
                  ))}
                  <label>
                    <span>Tanggal</span>
                    <input
                      type="date"
                      value={drawingDate}
                      disabled={busy}
                      onChange={(event) => setDrawingDate(event.target.value)}
                    />
                  </label>
                </div>
              ) : null}
            </div>

            <div className="field">
              <label className="field-label" htmlFor="prompt">
                Arahan tambahan
              </label>
              <textarea
                id="prompt"
                value={prompt}
                maxLength={600}
                disabled={busy || mode === 'trace'}
                onChange={(event) => setPrompt(event.target.value)}
                aria-describedby="prompt-hint"
                placeholder="Contoh: pertahankan garis dimensi, pertebal garis tepi, jangan ubah ukuran."
              />
              <div className="field-foot">
                <span id="prompt-hint">
                  {mode === 'trace' ? 'Mode jejak tidak memakai prompt.' : 'Arahan tidak boleh menambah objek baru.'}
                </span>
                <span>{prompt.length}/600</span>
              </div>
            </div>

            <div className="actions">
              <label className={`btn ghost${busy ? ' is-disabled' : ''}`} htmlFor="file-input">
                Pilih berkas
              </label>
              <button type="button" className="btn primary" onClick={generate} disabled={!file || busy}>
                {busy ? 'Menyusun…' : 'Susun PDF'}
              </button>
            </div>
          </section>
        </div>

        <section className="sheet result-sheet" aria-labelledby="result-title">
          <div className="sheet-head">
            <span className="num">03</span>
            <h2 id="result-title">Hasil</h2>
            {result && pdfUrl ? (
              <a className="btn primary download" href={pdfUrl} download={result.fileName}>
                Unduh PDF
              </a>
            ) : null}
          </div>

          <div className="stage" data-state={stageState}>
            {stageState === 'busy' ? (
              <div className="stage-body" role="status" aria-live="polite">
                <div className="progress" role="progressbar" aria-label="Menyusun PDF">
                  <span />
                </div>
                <p className="stage-title">Menyusun jalur vektor dan halaman PDF</p>
                <p className="stage-note">
                  Baca berkas, gambar vektor, tulis PDF {paper}{' '}
                  {orientation === 'portrait' ? 'potret' : 'lanskap'}
                  {titleBlock ? ' dengan blok judul' : ''}.
                </p>
              </div>
            ) : stageState === 'error' && error ? (
              <div className="notice error" role="alert">
                <p className="notice-title">{error.message}</p>
                {error.hint ? <p>{error.hint}</p> : null}
              </div>
            ) : stageState === 'result' && result ? (
              <div className="drawing">
                <img
                  src={result.preview}
                  width={result.previewWidth}
                  height={result.previewHeight}
                  alt={`Pratinjau vektor dari ${result.source.name}`}
                />
              </div>
            ) : (
              <div className="stage-body">
                <p className="stage-title">Belum ada hasil.</p>
                <p className="stage-note">Pilih berkas, tentukan mode, lalu tekan Susun PDF.</p>
              </div>
            )}
          </div>

          {result ? (
            <>
              <dl className="specs">
                <div>
                  <dt>Sumber</dt>
                  <dd>
                    {result.source.name} · {result.source.kindLabel} ·{' '}
                    {result.source.width}×{result.source.height} px
                  </dd>
                </div>
                <div>
                  <dt>Halaman</dt>
                  <dd>
                    {result.page.name}, satu halaman, margin 12 mm,{' '}
                    {result.page.titleBlock ? 'dengan blok judul' : 'tanpa blok judul'}
                  </dd>
                </div>
                <div>
                  <dt>Mesin olah</dt>
                  <dd>{result.engine}</dd>
                </div>
                <div>
                  <dt>Nama unduhan</dt>
                  <dd>{result.fileName}</dd>
                </div>
              </dl>

              {result.notes.length > 0 ? (
                <div className="notes">
                  <h3>Catatan proses</h3>
                  <ul>
                    {result.notes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          ) : null}
        </section>
      </main>

      <footer className="foot">
        <p>Berkas hanya singgah di server selama proses berjalan, lalu dihapus.</p>
        <p>DWG dibaca langsung di server, tanpa alat CAD yang perlu dipasang.</p>
      </footer>
    </div>
  );
}

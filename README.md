# Meja Gambar

Webapp untuk mengubah foto atau scan gambar teknik karton (RSC) menjadi dieline vektor yang bersih. AI hanya **membaca** angka dari gambar; geometri selalu digambar oleh generator parametrik di `lib/geometry`, sehingga hasilnya presisi, simetris, deterministik, dan bisa diedit.

Versi 1.0 — mengikuti PRD "Dieline AI Converter" (27 November 2026); nama produk tetap **Meja Gambar**.

## Jalankan

```bash
npm install
cp .env.example .env.local   # isi ANTHROPIC_API_KEY
npm run dev
```

Buka http://localhost:3000. Produksi: `npm run build && npm start`.
PDF sebagai masukan membutuhkan Ghostscript (`gs`) di server; JPG/PNG/WEBP tidak butuh alat tambahan.

Tanpa API key, alur tetap bisa dicoba lewat tombol **Buka contoh Le Minerale 4x5L** — job contoh memakai spesifikasi baku dari PRD §7 sehingga geometri, validasi, dan ekspor bisa diuji penuh.

## Alur

1. **Unggah** — `POST /api/upload` memvalidasi tipe/ukuran (maks 10 MB), menormalkan orientasi EXIF, mengubah PDF halaman pertama ke PNG 200 DPI, lalu menyimpan versi resolusi penuh (untuk overlay) dan versi 1800 px (untuk model).
2. **Analisis** — `POST /api/analyze` memanggil Claude dengan tool `submit_dieline_spec` yang dipaksa (`tool_choice`). Keluaran wajib lolos skema Zod; bila gagal, satu kali percobaan ulang dengan pesan galat validasi. Bila confidence < 0,8, pass zoom opsional membaca empat crop yang saling tumpang tindih dan hanya mengadopsi nilai yang disepakati minimal dua crop.
3. **Validasi** — aturan aritmetika FR-3 dijalankan di server dan juga di klien, jadi pratinjau dan badge langsung berubah saat angka diedit.
4. **Review** — dua panel (gambar asli + hasil render) dengan zoom/pan tersinkron, slider opasitas overlay, panel parameter dengan badge confidence dan chip "asumsi", tombol Terapkan (menyimpan revisi) dan Reset ke hasil AI.
5. **Ekspor** — SVG, PDF, DXF, PNG dengan nama `{namaKotak}_dieline_v{n}.{ext}`.

## Arsitektur

```
lib/geometry/      generator murni: buildDieline(spec) -> cutPaths, creasePaths, guides, dimensions
lib/validation/    aturan FR-3, keluaran kode + level + saran nilai
lib/export/        svg.ts (dipakai klien & server), pdf.ts, dxf.ts, png.ts
lib/ai/            prompt, skema tool, retry, pass zoom
lib/jobs/          metadata job (SQLite) + berkas gambar sementara
lib/preprocess.ts  sharp + Ghostscript
app/api/           upload, analyze, jobs/:id, jobs/:id/spec, jobs/:id/export, jobs/:id/source, status, sample
components/        upload-view, review-workspace, param-form, export-panel, lang-provider
```

### Endpoint

| Metode | Rute | Keterangan |
| --- | --- | --- |
| POST | `/api/upload` | berkas → `jobId` |
| POST | `/api/analyze` | ekstraksi + validasi, menyimpan spec |
| GET | `/api/jobs/:id` | status, spec, hasil validasi |
| PUT | `/api/jobs/:id/spec` | simpan koreksi, validasi ulang, naikkan revisi |
| POST | `/api/jobs/:id/export?format=` | svg · pdf · dxf · png |
| GET | `/api/jobs/:id/source` | gambar asli untuk overlay |
| GET | `/api/status` | status konfigurasi AI |
| POST | `/api/jobs/sample` | job contoh dari PRD |

### Konfigurasi

| Variabel | Bawaan | Keterangan |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | — | hanya di server, tidak pernah masuk bundel klien |
| `ANTHROPIC_MODEL` | `claude-sonnet-5-5` | `claude-opus-5-5` untuk gambar sulit |
| `ANTHROPIC_BASE_URL` | — | endpoint alternatif yang kompatibel |
| `AI_SECOND_PASS` | `auto` | `off` mematikan pass zoom |
| `DIELINE_DATA_DIR` | `.data` | lokasi metadata dan gambar sementara |

Semua konstanta gaya (margin 10 mm, garis 1 pt, warna, ukuran teks dimensi) ada di `lib/geometry/config.ts`, tidak tersebar di kode.

## Geometri RSC

Sumbu: milimeter, titik asal kiri-atas panel 1, Y ke bawah.

- Panel berurutan P1..P4, glue tab di kanan (atau kiri).
- P1: tutup persegi panjang; P2–P4: tutup trapesium dengan `slopeInset` di ujung luar.
- Badan P2–P4 dipusatkan terhadap badan P1, sehingga ujung tutupnya `cutOffset` (9 mm) di dalam garis luar P1 — inilah "potong 9 mm".
- `slotWidth` (4 mm) dipotong melintang crease di antara dua tutup yang bersebelahan.
- Crease: garis lipatan horizontal tiap panel dan vertikal antar panel.
- Guide: satu persegi panjang per badan panel, masuk `safeMargin` (10 mm).

Contoh baku (Le Minerale 4x5L): lebar 335+338+338+338+35 = 1384; tinggi panel 1 = 169+369+169 = 707; tinggi panel lain = 163+363+163 = 689; selisih 18 = 2 × 9.

## Validasi (FR-3)

`validateSpec()` mengembalikan daftar isu `ok | warning | error` beserta saran nilai:

1. jumlah lebar panel + glue tab = lebar total;
2. tinggi panel 1 = tutup + badan + tutup;
3. tinggi panel 2–4 = tutup + badan + tutup;
4. selisih tinggi panel 1 dan panel lain = 2 × potong sisi;
5. dimensi dalam/luar konsisten (hanya peringatan);
6. semua angka positif dan dalam rentang wajar;
7. panjang sisi miring ≈ √(`slopeInset` − `slotWidth`/2)² + tinggi tutup² (peringatan).

Ekspor ditolak selama masih ada isu `error`, dan UI menonaktifkan tombol unduh.

## Ekspor

- **SVG** — halaman 1:1 dalam mm, latar putih, grup bernama `CUT`, `CREASE`, `GUIDE`, `DIMENSIONS`, `TITLEBLOCK` (sekaligus layer Inkscape), garis 0,353 mm = 1 pt, crease putus-putus, baris `* asumsi / assumed: …` di bawah gambar, dan metadata berisi daftar field asumsi.
- **PDF** — vektor, A3 landscape bawaan (A4 opsi), skala fit atau 1:1; bila 1:1 tidak muat, otomatis fit.
- **DXF** — layer sama dengan SVG, `$INSUNITS = 4` (mm), Y dibalik sekali agar sesuai konvensi DXF.
- **PNG** — 300 DPI di atas kertas terpilih, latar putih (A3 = 4961 × 3508 px).

Dimensi bergaya CAD dihitung dari spec: lebar panel, total, tinggi segmen, tinggi tutup, 30, 9, 10, dan lebar tab. Nilai di bawah 60 mm memakai panah di luar garis.

## Bahasa

Seluruh teks UI dan pesan galat ada di `lib/i18n.ts` (Indonesia bawaan, Inggris). Server mengirim kode galat; klien menerjemahkan.

## Asumsi dan keputusan

Keputusan yang tidak dirinci PRD, diambil yang paling sederhana dan dicatat di sini (PRD §15.7):

1. **Penyimpanan** memakai SQLite bawaan Node (`node:sqlite`) untuk metadata dan disk lokal untuk gambar, bukan S3 + Postgres. TTL 24 jam dijalankan setiap request.
2. **SVG** diekspor 1:1 tanpa skala halaman agar garis 1 pt dan angka pasti; PDF/PNG memakai kertas A3/A4.
3. **`slotWidth`** dimodelkan sebagai potongan 4 mm melintang crease di antara tutup yang bersebelahan.
4. **`slopeInset`** diukur dari crease panel ke puncak tutup, sehingga dimensi 30 mm sama dengan gambar sumber.
5. **Dimensi segmen P2–P4** digambar satu kali (identik), bukan diulang tiga kali.
6. **Overlay** adalah bantuan visual: skala dan opasitas diatur manual, bukan kalibrasi fotogrametri, karena posisi gambar sumber tidak diketahui.
7. **CSS** ditulis tangan (tanpa Tailwind) mengikuti konvensi repo; font tetap IBM Plex Sans/Mono.
8. **Pass zoom** memakai 4 crop 62% yang tumpang tindih dan pemungutan suara minimal 2 crop.
9. **Guide** digambar per badan panel, bukan satu kotak untuk seluruh blank.
10. **Model default** `claude-sonnet-5-5` sesuai PRD; nilai di `.env.local` milik deployment ini menimpanya.
11. **Ghostscript** dibutuhkan hanya untuk masukan PDF. Bila tidak ada, unggahan PDF ditolak dengan pesan yang jelas.
12. **Angka wajib yang tidak terbaca** diisi otomatis dari `DEFAULTS` (template RSC 4 panel, PRD §7): lebar/tinggi panel, lebar glue tab, bevel 12 mm, `slopeInset` 30, `cutOffset` 9, dan `slotWidth` 4. Tujuannya agar pratinjau selalu tampil. Setiap nilai yang diisi tetap diberi chip "asumsi", dicatat di `uncertain` dengan alasannya, dan muncul di metadata ekspor; angka yang terbaca model tidak pernah ditimpa. Job lama yang sudah tersimpan sebelum aturan ini ada bisa dianalisis ulang lewat tombol "Analisis ulang" di halaman review: request mengirim `force: true` sehingga cache unggahan dilewati, revisi naik, dan pratinjau langsung terisi.

## Batasan

- Hanya RSC 4 panel; jenis lain ditolak (`BOX_UNSUPPORTED`).
- Rate limit per IP disimpan di memori, jadi berlaku per instance.
- Deteksi `boxType` bergantung pada model; skema memaksa RSC.
- Overlay tidak akan pernah sempurna tanpa kalibrasi sudut/ skala foto.

## Kriteria penerimaan (PRD §12)

Hasil pengujian ada di `tests/` (`npm test`) dan laporan di akhir pekerjaan:

1. Ekstraksi sampel → lebar 335/338/338/338 + tab 35 = 1384, tinggi 169/369/169 (707) dan 163/363/163 (689), potong 9, miring 30 — terpenuhi lewat spec contoh dan asserstion geometri.
2. Semua aturan validasi lulus untuk sampel; angka yang diubah memunculkan aturan yang dilanggar beserta saran nilai.
3. SVG: 4 panel + glue tab, cut solid, crease putus-putus, guide abu-abu, semua garis 1 pt, latar putih.
4. Semua dimensi sumber muncul dengan angka sama.
5. DXF terbuka dengan layer dan satuan mm (`$INSUNITS = 4`; terverifikasi sebagai "AutoCAD Drawing Exchange Format").
6. Overlay di atas gambar asli dengan skala manual — diperiksa secara visual oleh pengguna, bukan otomatis.
7. Field ambigu selalu berlabel "asumsi" di UI dan tercatat di metadata ekspor.
8. Tidak ada API key di bundel klien (`ANTHROPIC_API_KEY` hanya dibaca di route server).

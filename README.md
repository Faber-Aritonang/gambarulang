# Meja Gambar

Aplikasi web untuk mengubah gambar teknik menjadi PDF vektor satu halaman pada kertas A4 sampai A0, potret atau lanskap, dengan blok judul berisi data proyek. Unggah berkas, tambahkan arahan bila perlu, lalu unduh PDF-nya.

## Jalur olah

Ada dua mode di UI:

1. **Interpretasi AI.** Gambar dikirim ke endpoint model bergaya Claude, lalu model mengembalikan SVG. SVG itu divalidasi, dijadikan pratinjau, dan ditulis ke PDF sebagai vektor. Butuh endpoint yang menerima masukan gambar.
2. **Jejak vektor.** Tanpa model. Garis dijejak dengan potrace memakai ambang Otsu, jadi ketebalan garis mengikuti gambar. Untuk masukan DWG, DXF, atau SVG, geometri aslinya dipakai langsung tanpa rasterisasi.

## Lembar dan blok judul

Ukuran kertas dipilih di panel prompt: A4, A3 (bawaan), A2, A1, atau A0, dengan orientasi lanskap (bawaan) atau potret. Blok judul bisa dinyalakan atau dimatikan. Bila menyala, tersedia isian data proyek: nama proyek, judul gambar, nomor gambar, revisi, digambar oleh, skala, dan tanggal. Nilai kosong tampil sebagai garis “—” dan judul gambar mengikuti nama berkas bila dibiarkan kosong. Blok digambar di kanan bawah, sementara area gambar dipersempit agar tidak bertumpuk dengan blok.

## Format masukan

| Format | Cara baca |
| --- | --- |
| JPG, JPEG, PNG, WebP, TIFF | sharp, orientasi otomatis |
| PSD | ag-psd, memakai gambar komposit |
| AI | Ghostscript, halaman pertama pada 200 dpi |
| PDF | Ghostscript, halaman pertama pada 200 dpi |
| SVG | dibaca sebagai vektor, elemen raster dibuang |
| DXF | `dxf` membaca geometri, dikirim ke PDF sebagai vektor |
| DWG | dibaca langsung oleh port WebAssembly LibreDWG yang dibundel lewat npm, tanpa alat sistem |

DWG adalah format biner tertutup, jadi pembacanya ikut dikirim sebagai paket: `@mlightcad/libredwg-web` berisi LibreDWG yang dikompilasi ke WebAssembly. Tidak ada `dwg2dxf` atau aplikasi CAD yang perlu dipasang di server, dan tidak ada proses eksternal yang dijalankan. Geometri, blok, lapisan, warna, dan teks dari model space dipakai sebagai vektor asli, bukan hasil rasterisasi.

Catatan lisensi: paket itu berlisensi GPL-3.0. Pemakaian di server internal tidak masalah, tetapi bila aplikasi ini didistribusikan ke pihak lain, kewajiban GPL-3.0 ikut berlaku. Alternatif bebas GPL adalah ODA File Converter (proprietary) atau konversi DWG ke DXF di sisi pengguna.

Garis putih (ACI 7) dijadikan hitam agar tidak hilang saat dicetak; warna lapisan lain dipertahankan.

## Konfigurasi model

Salin `.env.example` menjadi `.env.local`, lalu isi:

```bash
AI_PROTOCOL=anthropic        # atau openai
AI_BASE_URL=https://api.deepseek.com/anthropic
AI_API_KEY=token-kamu
AI_MODEL=deepseek-chat
```

`AI_PROTOCOL=anthropic` memakai jalur `/v1/messages` dengan header `x-api-key`, cocok untuk DeepSeek yang menyediakan endpoint bergaya Claude. `AI_PROTOCOL=openai` memakai jalur `/v1/chat/completions` dengan header `Authorization: Bearer`.

Mode AI membutuhkan model yang bisa membaca gambar. Kalau endpoint-nya hanya melayani teks, pakai mode Jejak vektor.

## Menjalankan

```bash
npm install
npm run dev
```

Buka http://localhost:3000. Untuk produksi: `npm run build && npm start`.

## Batas yang perlu diketahui

- PDF hasil selalu satu halaman dengan ukuran A4 sampai A0, potret atau lanskap, margin 12 mm, gambar diskalakan proposional. Blok judul opsional, diletakkan di kanan bawah; area gambar menyisakan ruang di atas blok itu sehingga keduanya tidak bertumpuk. Isian skala dibiarkan apa adanya (bawaan NTS) karena satuan gambar masukan belum tentu milimeter.
- Mode AI bersifat interpretatif: model bisa melewatkan detail halus. Untuk reproduksi paling dekat dengan aslinya, pakai mode Jejak vektor atau masukkan DXF/SVG.
- Berkas hanya disimpan sementara di direktori temp dan dihapus setelah proses selesai.
- DWG besar butuh waktu: berkas uji 2 MB dengan sekitar 45 ribu entitas selesai dalam sekitar 30 detik dan menghasilkan PDF sekitar 1,1 MB. Berkas yang lebih padat bisa mendekati batas waktu proses server.

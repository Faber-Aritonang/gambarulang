import { AppError } from './errors';

// DWG is a binary, closed format. This reader is a bundled WebAssembly build of
// LibreDWG: nothing has to be installed on the host, and it is loaded lazily so
// servers that never see a DWG never pay for it.
type Reader = import('@mlightcad/libredwg-web').LibreDwg;

let loading: Promise<{ reader: Reader; fileType: number }> | null = null;

async function getReader() {
  if (!loading) {
    loading = (async () => {
      const { LibreDwg, Dwg_File_Type } = await import('@mlightcad/libredwg-web');
      const reader = await LibreDwg.create();
      return { reader, fileType: Dwg_File_Type.DWG };
    })().catch((error) => {
      loading = null;
      console.error('[dwg] wasm init failed', error);
      throw new AppError(
        'DWG_PARSE_FAILED',
        'Pembaca DWG tidak bisa dimuat di server.',
        'Periksa log server. Selama pembaca gagal dimuat, simpan gambar sebagai DXF atau PDF.',
        500,
      );
    });
  }

  return loading;
}

// ACI 7 ("white") is black on paper. Keeping it white would erase the line.
function whiteStrokesToInk(svg: string): string {
  return svg.replace(
    /(stroke\s*=\s*["'])(?:rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)|#fff(?:fff)?)(["'])/gi,
    '$1#000000$2',
  );
}

// LibreDWG marks the sheet group with stroke-width="0.1%". Percentages resolve
// against the viewport diagonal, which the SVG->PDF writer does not evaluate, so
// they are resolved here against the drawing's own viewBox.
function absolutizeStrokeWidths(svg: string): string {
  const viewBox = svg.match(/viewBox\s*=\s*["']([^"']+)["']/i)?.[1];
  const parts = viewBox?.split(/[\s,]+/).map(Number) ?? [];
  if (parts.length !== 4 || !parts.every(Number.isFinite)) return svg;

  const reference = Math.sqrt((parts[2] ** 2 + parts[3] ** 2) / 2);

  return svg.replace(/stroke-width\s*=\s*["']([\d.]+)%["']/gi, (match, value: string) => {
    const width = (Number.parseFloat(value) / 100) * reference;
    if (!Number.isFinite(width) || width <= 0) return match;
    return `stroke-width="${Math.round(width * 1000) / 1000}"`;
  });
}

const GEOMETRY = /<(path|line|polyline|polygon|circle|ellipse|rect|text)\b/i;

const VERSIONS: Record<string, string> = {
  AC1006: 'R10',
  AC1009: 'R11/12',
  AC1012: 'R13',
  AC1014: 'R14',
  AC1015: 'R2000',
  AC1018: 'R2004',
  AC1021: 'R2007',
  AC1024: 'R2010',
  AC1027: 'R2013',
  AC1032: 'R2018',
};

export async function readDwg(buffer: Buffer): Promise<{ svg: string; notes: string[] }> {
  const header = buffer.subarray(0, 6).toString('latin1');
  const version = VERSIONS[header.slice(0, 6)];
  const { reader, fileType } = await getReader();

  const bytes = new Uint8Array(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
  let data: number | undefined;

  try {
    data = reader.dwg_read_data(bytes.buffer as ArrayBuffer, fileType);
    if (!data) {
      throw new AppError(
        'DWG_PARSE_FAILED',
        'DWG tidak bisa dibaca.',
        'Berkas mungkin rusak atau PasswordProtected. Simpan ulang dari aplikasi CAD atau ekspor sebagai DXF.',
        422,
      );
    }

    const drawing = reader.convert(data);
    const svg = reader.dwg_to_svg(drawing);

    if (!GEOMETRY.test(svg)) {
      throw new AppError(
        'DWG_PARSE_FAILED',
        'DWG terbaca, tetapi tidak ada geometri di model space.',
        'Pastikan gambar berada di model space, bukan hanya di layout, lalu unggah lagi.',
        422,
      );
    }

    return {
      svg: absolutizeStrokeWidths(whiteStrokesToInk(svg)),
      notes: [
        `DWG ${version ?? header.trim()} dibaca langsung di server, tanpa alat CAD eksternal.`,
        'Warna lapisan dipertahankan; garis putih dijadikan hitam agar tercetak di kertas.',
      ],
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[dwg] parse failed', error);
    throw new AppError(
      'DWG_PARSE_FAILED',
      'Isi DWG tidak bisa diterjemahkan ke vektor.',
      'Coba simpan ulang berkas dari aplikasi CAD, atau ekspor sebagai DXF, PDF, atau PNG.',
      422,
    );
  } finally {
    if (data) {
      try {
        reader.dwg_free(data);
      } catch (error) {
        console.error('[dwg] free failed', error);
      }
    }
  }
}

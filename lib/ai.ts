import type { AiConfig } from './config';
import { AppError } from './errors';

const SYSTEM_PROMPT = `You are a technical drawing vectorizer. You receive an image of an engineering, mechanical, architectural, or electrical drawing and must reproduce it as SVG geometry.

Rules:
- Return only one <svg> element. No prose, no markdown fences, no explanation.
- The root element must carry width, height and viewBox attributes.
- Use only <path>, <line>, <polyline>, <polygon>, <rect>, <circle>, <ellipse> and <text>.
- Reproduce every visible edge, arc, centre line, dimension line, arrowhead, hatch and label at its measured position and proportion. Read coordinates from the image and keep them consistent with the viewBox.
- Outlines: stroke="#111111" fill="none". Solid black regions: fill="#111111" stroke="none".
- Stroke width must follow the source: thin lines around 0.6 to 1.2 percent of the short side, outlines up to 2 percent.
- Keep lettering only where it is legible in the source, at the same place, with font-family="Helvetica".
- Never invent, smooth, simplify or delete geometry. No gradients, filters, clips, images, scripts or background fills.
- Keep the exact aspect ratio of the source.`;

function joinEndpoint(baseUrl: string, path: string): string {
  const clean = baseUrl.replace(/\/+$/, '');
  if (clean.endsWith('/v1')) return `${clean}${path}`;
  return `${clean}/v1${path}`;
}

function userPrompt(width: number, height: number, operatorPrompt: string): string {
  const extra = operatorPrompt.trim();
  return [
    `Source image: ${width} by ${height} pixels.`,
    `Set viewBox="0 0 ${width} ${height}" and place geometry in source pixel coordinates.`,
    extra
      ? `Operator instructions: ${extra}\nFollow the instructions only where they affect stroke weight, cleanliness or legibility. Do not add or remove objects that are not in the source.`
      : 'No extra operator instructions.',
  ].join('\n\n');
}

function extractSvg(text: string): string {
  const start = text.search(/<svg\b/i);
  const end = text.toLowerCase().lastIndexOf('</svg>');
  if (start === -1 || end === -1) {
    throw new AppError(
      'AI_INVALID_SVG',
      'Model menjawab tanpa elemen SVG.',
      'Coba lagi, atau pilih mode Jejak vektor yang bekerja tanpa model.',
      422,
    );
  }
  return text.slice(start, end + 6);
}

function providerFailure(status: number, detail: string): AppError {
  const trimmed = detail.replace(/\s+/g, ' ').slice(0, 300);

  if (status === 401 || status === 403) {
    return new AppError(
      'AI_REQUEST_FAILED',
      'Token ditolak oleh endpoint model.',
      `Periksa AI_API_KEY dan AI_BASE_URL. Jawaban endpoint: ${trimmed}`,
      502,
    );
  }
  if (status === 404) {
    return new AppError(
      'AI_REQUEST_FAILED',
      'Model atau jalur endpoint tidak ditemukan.',
      `Periksa AI_MODEL dan AI_BASE_URL. Jawaban endpoint: ${trimmed}`,
      502,
    );
  }
  if (status === 429) {
    return new AppError(
      'AI_REQUEST_FAILED',
      'Kuota endpoint model sedang penuh.',
      'Tunggu sebentar lalu ulangi, atau pakai mode Jejak vektor.',
      429,
    );
  }
  return new AppError(
    'AI_REQUEST_FAILED',
    `Endpoint model menolak permintaan (HTTP ${status}).`,
    trimmed || undefined,
    502,
  );
}

async function readDetail(response: Response): Promise<string> {
  try {
    return (await response.text()).slice(0, 600);
  } catch {
    return '';
  }
}

export async function requestSvgFromModel(
  config: AiConfig,
  png: Buffer,
  width: number,
  height: number,
  operatorPrompt: string,
): Promise<string> {
  const prompt = userPrompt(width, height, operatorPrompt);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 180_000);

  try {
    let response: Response;

    if (config.protocol === 'anthropic') {
      response = await fetch(joinEndpoint(config.baseUrl, '/messages'), {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': config.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: 8000,
          temperature: 0,
          system: SYSTEM_PROMPT,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'image',
                  source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') },
                },
                { type: 'text', text: prompt },
              ],
            },
          ],
        }),
      });
    } else {
      response = await fetch(joinEndpoint(config.baseUrl, '/chat/completions'), {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: 8000,
          temperature: 0,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            {
              role: 'user',
              content: [
                { type: 'text', text: prompt },
                {
                  type: 'image_url',
                  image_url: { url: `data:image/png;base64,${png.toString('base64')}` },
                },
              ],
            },
          ],
        }),
      });
    }

    if (!response.ok) {
      throw providerFailure(response.status, await readDetail(response));
    }

    const payload = (await response.json()) as Record<string, unknown>;
    let text = '';

    if (config.protocol === 'anthropic') {
      const blocks = (payload.content as Array<{ type?: string; text?: string }> | undefined) ?? [];
      text = blocks
        .filter((block) => block.type === 'text' && typeof block.text === 'string')
        .map((block) => block.text as string)
        .join('\n');
    } else {
      const choices = payload.choices as Array<{ message?: { content?: unknown } }> | undefined;
      const content = choices?.[0]?.message?.content;
      if (typeof content === 'string') {
        text = content;
      } else if (Array.isArray(content)) {
        text = content
          .map((part) => (part && typeof part === 'object' && 'text' in part ? String(part.text) : ''))
          .join('\n');
      }
    }

    if (!text.trim()) {
      throw new AppError(
        'AI_REQUEST_FAILED',
        'Model mengembalikan jawaban kosong.',
        'Ulangi proses atau ganti model yang mendukung masukan gambar.',
        502,
      );
    }

    return extractSvg(text);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new AppError(
        'AI_REQUEST_FAILED',
        'Permintaan ke model melewati batas waktu 3 menit.',
        'Coba lagi, atau pakai mode Jejak vektor.',
        504,
      );
    }
    console.error('[ai] request failed', error);
    throw new AppError(
      'AI_REQUEST_FAILED',
      'Tidak bisa menghubungi endpoint model.',
      'Periksa AI_BASE_URL, koneksi jaringan server, lalu ulangi.',
      502,
    );
  } finally {
    clearTimeout(timer);
  }
}

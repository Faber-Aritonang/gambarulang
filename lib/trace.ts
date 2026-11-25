import * as potrace from 'potrace';
import sharp from 'sharp';
import { AppError } from './errors';
import { normalizeSvg } from './svg';

export type TraceResult = { svg: string; width: number; height: number; threshold: number; inverted: boolean };

function otsuThreshold(histogram: number[], total: number): number {
  let sum = 0;
  for (let i = 0; i < 256; i += 1) sum += i * histogram[i];

  let sumBackground = 0;
  let weightBackground = 0;
  let best = 127;
  let bestVariance = -1;

  for (let i = 0; i < 256; i += 1) {
    weightBackground += histogram[i];
    if (weightBackground === 0) continue;

    const weightForeground = total - weightBackground;
    if (weightForeground === 0) break;

    sumBackground += i * histogram[i];
    const meanBackground = sumBackground / weightBackground;
    const meanForeground = (sum - sumBackground) / weightForeground;
    const variance = weightBackground * weightForeground * (meanBackground - meanForeground) ** 2;

    if (variance > bestVariance) {
      bestVariance = variance;
      best = i;
    }
  }

  return best;
}

/**
 * Converts line art to true vector paths. The raster is binarised with an Otsu
 * threshold first, so thin and thick strokes keep their measured width.
 */
export async function traceToSvg(png: Buffer): Promise<TraceResult> {
  let width = 0;
  let height = 0;
  let binary: Buffer;

  try {
    const { data, info } = await sharp(png)
      .resize({ width: 2400, withoutEnlargement: true })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    width = info.width;
    height = info.height;

    const total = width * height;
    const histogram = new Array<number>(256).fill(0);
    let sum = 0;

    for (let i = 0; i < total; i += 1) {
      const value = data[i];
      histogram[value] += 1;
      sum += value;
    }

    const mean = sum / total;
    const inverted = mean < 118;
    const threshold = otsuThreshold(inverted ? histogram.slice().reverse() : histogram, total);

    const rgb = Buffer.alloc(total * 3);
    for (let i = 0; i < total; i += 1) {
      let value = data[i];
      if (inverted) value = 255 - value;
      const on = value <= threshold ? 0 : 255;
      rgb[i * 3] = on;
      rgb[i * 3 + 1] = on;
      rgb[i * 3 + 2] = on;
    }

    binary = await sharp(rgb, { raw: { width, height, channels: 3 } }).png().toBuffer();

    const svgRaw = await new Promise<string>((resolve, reject) => {
      potrace.trace(
        binary,
        {
          threshold: 128,
          turdSize: 2,
          turnPolicy: 'minority',
          alphaMax: 1,
          optCurve: true,
          optTolerance: 0.2,
          color: '#111111',
          background: 'transparent',
        },
        (error, svg) => (error ? reject(error) : resolve(svg)),
      );
    });

    if (!/<path\b/i.test(svgRaw)) {
      throw new AppError(
        'TRACE_FAILED',
        'Tidak ada garis gelap yang bisa dijejak pada berkas ini.',
        'Pastikan gambar berisi garis di atas latar terang, atau pakai mode Interpretasi AI.',
        422,
      );
    }

    const normalized = normalizeSvg(svgRaw);
    return {
      svg: normalized.svg,
      width: normalized.width,
      height: normalized.height,
      threshold,
      inverted,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[trace] failed', error);
    throw new AppError(
      'TRACE_FAILED',
      'Gambar tidak bisa diubah menjadi jalur vektor.',
      'Coba berkas dengan resolusi lebih tinggi atau mode Interpretasi AI.',
      422,
    );
  }
}

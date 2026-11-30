import { Resvg } from '@resvg/resvg-js';
import { buildPageSvg, DEFAULT_RENDER_OPTIONS, type RenderOptions } from './svg';
import type { DielineGeometry } from '@/lib/geometry';
import type { DielineSpec } from '@/types/dieline';
import { PAGE, type PaperName } from '@/lib/geometry/config';

/** 300 DPI PNG of the sheet on a white background (PRD FR-6). */
export function buildDielinePng(
  geometry: DielineGeometry,
  spec: DielineSpec,
  options: Partial<RenderOptions> & { paper?: PaperName; fit?: '1:1' | 'fit' } = {},
): Buffer {
  const merged: RenderOptions & { paper: PaperName; fit: '1:1' | 'fit' } = {
    ...DEFAULT_RENDER_OPTIONS,
    ...options,
    paper: options.paper ?? 'A3',
    fit: options.fit ?? 'fit',
  };
  const { svg, widthMm } = buildPageSvg(geometry, spec, merged);
  const pixelWidth = Math.max(1, Math.round((widthMm / 25.4) * PAGE.pngDpi));

  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: pixelWidth },
    background: '#ffffff',
  });

  return resvg.render().asPng();
}

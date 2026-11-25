declare module 'potrace' {
  interface TraceOptions {
    threshold?: number;
    turdSize?: number;
    turnPolicy?: string;
    alphaMax?: number;
    optCurve?: boolean;
    optTolerance?: number;
    color?: string;
    background?: string;
  }
  export function trace(
    source: string | Buffer,
    options: TraceOptions,
    callback: (err: Error | null, svg: string) => void,
  ): void;
}

declare module 'svg-to-pdfkit' {
  import type PDFDocument from 'pdfkit';
  interface SvgToPdfOptions {
    width?: number;
    height?: number;
    preserveAspectRatio?: string;
    assumePt?: boolean;
    fontCallback?: (family: string, bold: boolean, italic: boolean) => string;
    fontAliases?: Record<string, string>;
  }
  export default function SVGtoPDF(
    doc: PDFDocument,
    svg: string,
    x: number,
    y: number,
    options?: SvgToPdfOptions,
  ): void;
}

declare module 'dxf' {
  export class Helper {
    constructor(dxfString: string);
    toSVG(): string;
    parsed: unknown;
    denormalised: unknown;
  }
}

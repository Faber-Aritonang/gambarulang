export type GenerateSuccess = {
  ok: true;
  pdfBase64: string;
  fileName: string;
  preview: string;
  previewWidth: number;
  previewHeight: number;
  mode: 'ai' | 'trace';
  engine: string;
  notes: string[];
  source: {
    name: string;
    kindLabel: string;
    size: number;
    width: number;
    height: number;
  };
  page: {
    name: string;
    paper: 'A4' | 'A3' | 'A2' | 'A1' | 'A0';
    orientation: 'landscape' | 'portrait';
    width: number;
    height: number;
    titleBlock: boolean;
  };
};

export type GenerateFailure = {
  ok: false;
  error: { code: string; message: string; hint?: string };
};

export type StatusResponse = {
  ai: { configured: boolean; model: string | null; protocol: string | null };
  formats: string[];
  maxBytes: number;
};

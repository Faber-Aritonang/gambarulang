import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: [
    'sharp',
    'potrace',
    'ag-psd',
    '@napi-rs/canvas',
    'pdfkit',
    'svg-to-pdfkit',
    'dxf',
    '@mlightcad/libredwg-web',
  ],
};

export default nextConfig;

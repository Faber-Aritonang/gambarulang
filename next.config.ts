import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: ['sharp', 'pdfkit', '@resvg/resvg-js'],
};

export default nextConfig;

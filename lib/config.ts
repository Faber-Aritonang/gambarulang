export type AiProtocol = 'anthropic' | 'openai';

export type AiConfig = {
  protocol: AiProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
};

export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;

export const ACCEPTED_EXTENSIONS = [
  'dwg',
  'dxf',
  'psd',
  'ai',
  'pdf',
  'svg',
  'jpg',
  'jpeg',
  'png',
  'webp',
  'tif',
  'tiff',
] as const;

export function readAiConfig(): AiConfig | null {
  const apiKey = process.env.AI_API_KEY?.trim();
  if (!apiKey) return null;

  const explicitProtocol = process.env.AI_PROTOCOL?.trim().toLowerCase();
  const baseUrl = (process.env.AI_BASE_URL?.trim() || 'https://api.anthropic.com').replace(/\/+$/, '');
  const protocol: AiProtocol =
    explicitProtocol === 'anthropic' || explicitProtocol === 'openai'
      ? explicitProtocol
      : baseUrl.includes('anthropic')
        ? 'anthropic'
        : 'openai';

  const fallbackModel = protocol === 'anthropic' ? 'claude-sonnet-4-5' : 'deepseek-chat';
  const model = process.env.AI_MODEL?.trim() || fallbackModel;

  return { protocol, baseUrl, apiKey, model };
}

export function publicAiStatus() {
  const config = readAiConfig();
  return {
    configured: Boolean(config),
    model: config?.model ?? null,
    protocol: config?.protocol ?? null,
  };
}

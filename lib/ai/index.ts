import Anthropic from '@anthropic-ai/sdk';
import sharp from 'sharp';
import { DielineSpecSchema, type DielineSpec } from '@/types/dieline';
import { AppError } from '@/lib/errors';
import { CONFIDENCE_THRESHOLD } from '@/types/dieline';
import {
  RETRY_PROMPT,
  SECOND_PASS_PROMPT,
  SYSTEM_PROMPT,
  TOOL_DEFINITION,
  USER_PROMPT,
} from './prompt';
import { cropForZoom } from '@/lib/preprocess';
import { DEFAULTS } from '@/lib/geometry/config';

export type AiConfig = {
  apiKey: string | null;
  model: string;
  baseUrl: string | null;
  secondPass: boolean;
};

export function readAiConfig(): AiConfig {
  const apiKey = (process.env.ANTHROPIC_API_KEY ?? process.env.AI_API_KEY ?? '').trim() || null;
  return {
    apiKey,
    model: (process.env.ANTHROPIC_MODEL ?? '').trim() || 'claude-sonnet-5-5',
    baseUrl: (process.env.ANTHROPIC_BASE_URL ?? '').trim() || null,
    secondPass: (process.env.AI_SECOND_PASS ?? 'auto').trim() !== 'off',
  };
}

export type AnalyzeResult = {
  spec: DielineSpec;
  model: string;
  durationMs: number;
  usage: { inputTokens: number; outputTokens: number; calls: number };
  secondPass: boolean;
  notes: string[];
};

const REQUEST_TIMEOUT_MS = 45_000;
const MAX_CALLS = 2;

type ToolPayload = { value: unknown; usage: { inputTokens: number; outputTokens: number } };

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestSpec(
  client: Anthropic,
  config: AiConfig,
  image: Buffer,
  mediaType: 'image/png',
  prompt: string,
): Promise<ToolPayload> {
  let lastError: unknown;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const message = await client.messages.create(
        {
          model: config.model,
          max_tokens: 4096,
          system: SYSTEM_PROMPT,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'image',
                  source: {
                    type: 'base64',
                    media_type: mediaType,
                    data: image.toString('base64'),
                  },
                },
                { type: 'text', text: prompt },
              ],
            },
          ],
          tools: [TOOL_DEFINITION],
          tool_choice: { type: 'tool', name: TOOL_DEFINITION.name },
        },
        { timeout: REQUEST_TIMEOUT_MS, maxRetries: 0 },
      );

      const usage = {
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
      };

      const block = message.content.find(
        (item) => item.type === 'tool_use' && item.name === TOOL_DEFINITION.name,
      );

      if (!block || block.type !== 'tool_use') {
        throw new AppError(
          'AI_INVALID_OUTPUT',
          'The model answered without the dieline specification.',
          422,
        );
      }

      return { value: block.input, usage };
    } catch (error) {
      lastError = error;
      if (error instanceof AppError) throw error;

      if (error instanceof Anthropic.APIError) {
        const status = error.status ?? 0;
        if (status === 429 || status >= 500) {
          await sleep(700 * 2 ** attempt);
          continue;
        }
        if (status === 400 && /image|vision|media/i.test(error.message)) {
          throw new AppError(
            'AI_VISION_UNSUPPORTED',
            'The configured model does not accept images.',
            422,
          );
        }
        throw new AppError(
          'AI_REQUEST_FAILED',
          'The extraction request was rejected by the model endpoint.',
          status === 401 || status === 403 ? 502 : 502,
          { status },
        );
      }

      if (error instanceof Anthropic.APIConnectionError) {
        await sleep(700 * 2 ** attempt);
        continue;
      }

      throw new AppError('AI_REQUEST_FAILED', 'The extraction request failed.', 502);
    }
  }

  throw new AppError(
    'AI_REQUEST_FAILED',
    'The model endpoint kept failing after three attempts.',
    502,
    { reason: lastError instanceof Error ? lastError.message.slice(0, 120) : 'unknown' },
  );
}

function formatIssues(error: unknown): string {
  if (error && typeof error === 'object' && 'issues' in error) {
    const issues = (error as { issues: Array<{ path: (string | number)[]; message: string }> })
      .issues;
    return issues
      .slice(0, 8)
      .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
      .join('; ');
  }
  return error instanceof Error ? error.message : 'unknown schema error';
}

/** Parse, and give the model exactly one chance to repair the schema. */
async function extract(
  client: Anthropic,
  config: AiConfig,
  image: Buffer,
  prompt: string,
): Promise<{ spec: DielineSpec; usage: { inputTokens: number; outputTokens: number; calls: number } }> {
  let usage = { inputTokens: 0, outputTokens: 0, calls: 0 };
  let lastError: unknown;

  for (let call = 0; call < MAX_CALLS; call += 1) {
    const payload = await requestSpec(client, config, image, 'image/png', prompt);
    usage = {
      inputTokens: usage.inputTokens + payload.usage.inputTokens,
      outputTokens: usage.outputTokens + payload.usage.outputTokens,
      calls: usage.calls + 1,
    };

    const rawType =
      payload.value && typeof payload.value === 'object'
        ? String((payload.value as Record<string, unknown>).boxType ?? '').toUpperCase()
        : '';
    if (rawType && !rawType.includes('RSC')) {
      throw new AppError(
        'BOX_UNSUPPORTED',
        `Box type "${rawType}" is not supported yet.`,
        422,
        { boxType: rawType },
      );
    }

    const parsed = DielineSpecSchema.safeParse(payload.value);
    if (parsed.success) return { spec: parsed.data, usage };
    lastError = parsed.error;
    prompt = RETRY_PROMPT(formatIssues(parsed.error));
  }

  throw new AppError(
    'AI_INVALID_OUTPUT',
    'The model output did not match the dieline schema.',
    422,
    { reason: formatIssues(lastError).slice(0, 200) },
  );
}

const REASON = (value: number) => `Not stated on the drawing; ${value} mm assumption used.`;

/**
 * Fills every number the geometry cannot be built without, so the review page
 * can render a preview straight away (PRD FR-8: ambiguous values become
 * labelled assumptions, never blockers). Values the model did read are kept,
 * and each filled field keeps the model's own reason when it already flagged it.
 */
export function applyDefaults(spec: DielineSpec): DielineSpec {
  const uncertain = new Map(spec.uncertain.map((item) => [item.field, item]));
  const fill = (field: string, value: number): number => {
    if (!uncertain.has(field)) uncertain.set(field, { field, reason: REASON(value) });
    return value;
  };

  const panels = spec.panels.map((panel, index) => {
    const base = index === 0 ? DEFAULTS.panel1 : DEFAULTS.panelOther;
    const next = { ...panel };
    for (const key of ['width', 'topFlap', 'body', 'bottomFlap'] as const) {
      if (next[key] === null) next[key] = fill(`panels.${index}.${key}`, base[key]);
    }
    return next;
  });

  const glueTab = {
    ...spec.glueTab,
    width: spec.glueTab.width ?? fill('glueTab.width', DEFAULTS.glueWidthMm),
    bevel: spec.glueTab.bevel ?? fill('glueTab.bevel', DEFAULTS.glueBevelMm),
  };

  const flap = {
    ...spec.flap,
    slopeInset: spec.flap.slopeInset ?? fill('flap.slopeInset', DEFAULTS.slopeInsetMm),
    cutOffset: spec.flap.cutOffset ?? fill('flap.cutOffset', DEFAULTS.cutOffsetMm),
    slotWidth: spec.flap.slotWidth ?? fill('flap.slotWidth', DEFAULTS.slotWidthMm),
  };

  return { ...spec, panels, glueTab, flap, uncertain: [...uncertain.values()] };
}

function lowestConfidence(spec: DielineSpec): number {
  const values = Object.values(spec.confidence);
  if (values.length === 0) return 1;
  return Math.min(...values);
}

function vote(values: Array<number | null>): number | null {
  const counts = new Map<number, number>();
  for (const value of values) {
    if (value === null || !Number.isFinite(value)) continue;
    const key = Math.round(value * 100) / 100;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best: number | null = null;
  let bestCount = 1;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Optional zoom pass (PRD FR-2). Four overlapping crops are read in parallel;
 * a value is adopted only when at least two crops agree, which keeps a single
 * misread crop from overwriting the first answer.
 */
async function zoomPass(
  client: Anthropic,
  config: AiConfig,
  image: Buffer,
  first: DielineSpec,
): Promise<{ spec: DielineSpec; usage: { inputTokens: number; outputTokens: number; calls: number }; changed: number }> {
  const meta = await sharp(image).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width < 400 || height < 400) {
    return { spec: first, usage: { inputTokens: 0, outputTokens: 0, calls: 0 }, changed: 0 };
  }

  const cropWidth = Math.round(width * 0.62);
  const cropHeight = Math.round(height * 0.62);
  const lefts = [0, width - cropWidth];
  const tops = [0, height - cropHeight];
  const regions = tops.flatMap((top) => lefts.map((left) => ({ left, top, width: cropWidth, height: cropHeight })));

  const results = await Promise.all(
    regions.map(async (region) => {
      const crop = await cropForZoom(image, region);
      const payload = await requestSpec(client, config, crop, 'image/png', SECOND_PASS_PROMPT);
      const parsed = DielineSpecSchema.safeParse(payload.value);
      return { spec: parsed.success ? parsed.data : null, usage: payload.usage };
    }),
  );

  const usage = results.reduce(
    (total, item) => ({
      inputTokens: total.inputTokens + item.usage.inputTokens,
      outputTokens: total.outputTokens + item.usage.outputTokens,
      calls: total.calls + 1,
    }),
    { inputTokens: 0, outputTokens: 0, calls: 0 },
  );

  const reads = results.map((item) => item.spec).filter((item): item is DielineSpec => item !== null);
  if (reads.length === 0) return { spec: first, usage, changed: 0 };

  const merged: DielineSpec = structuredClone(first);
  let changed = 0;

  const lowPanels = (first.confidence.panels ?? 1) < CONFIDENCE_THRESHOLD;
  const lowFlap = (first.confidence.flap ?? 1) < CONFIDENCE_THRESHOLD;

  if (lowPanels) {
    merged.panels = merged.panels.map((panel, index) => {
      const pick = (key: 'width' | 'topFlap' | 'body' | 'bottomFlap') => {
        const consensus = vote(reads.map((read) => read.panels[index]?.[key] ?? null));
        if (consensus !== null && Math.abs(consensus - (panel[key] ?? 0)) > 0.01) {
          changed += 1;
          return consensus;
        }
        return panel[key];
      };
      return {
        ...panel,
        width: pick('width'),
        topFlap: pick('topFlap'),
        body: pick('body'),
        bottomFlap: pick('bottomFlap'),
      };
    });
  }

  if (lowFlap) {
    const glueWidth = vote(reads.map((read) => read.glueTab.width));
    const bevel = vote(reads.map((read) => read.glueTab.bevel));
    const slope = vote(reads.map((read) => read.flap.slopeInset));
    const cutOffset = vote(reads.map((read) => read.flap.cutOffset));
    if (glueWidth !== null) {
      merged.glueTab.width = glueWidth;
      changed += 1;
    }
    if (bevel !== null) {
      merged.glueTab.bevel = bevel;
      changed += 1;
    }
    if (slope !== null) {
      merged.flap.slopeInset = slope;
      changed += 1;
    }
    if (cutOffset !== null) {
      merged.flap.cutOffset = cutOffset;
      changed += 1;
    }
  }

  if ((first.confidence.titleBlock ?? 1) < CONFIDENCE_THRESHOLD) {
    const best = reads.reduce((winner, read) =>
      (read.confidence.titleBlock ?? 0) > (winner.confidence.titleBlock ?? 0) ? read : winner,
    );
    merged.titleBlock = best.titleBlock;
  }

  for (const read of reads) {
    for (const [group, value] of Object.entries(read.confidence)) {
      merged.confidence[group] = Math.max(merged.confidence[group] ?? 0, value);
    }
  }

  merged.uncertain = first.uncertain.filter(
    (item) => !(lowPanels && item.field.startsWith('panels')),
  );

  return { spec: merged, usage, changed };
}

/**
 * Full extraction: one forced tool call, schema validation, one repair attempt
 * on schema failure, and an optional zoom pass when confidence is low.
 */
export async function analyzeDieline(image: Buffer): Promise<AnalyzeResult> {
  const config = readAiConfig();
  if (!config.apiKey) {
    throw new AppError(
      'AI_NOT_CONFIGURED',
      'No Anthropic API key is configured on the server.',
      503,
      { env: 'ANTHROPIC_API_KEY' },
    );
  }

  const client = new Anthropic({
    apiKey: config.apiKey,
    ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
  });

  const startedAt = Date.now();
  const notes: string[] = [];

  const { spec, usage } = await extract(client, config, image, USER_PROMPT);
  let finalSpec = spec;
  let totalUsage = usage;
  let usedSecondPass = false;

  if (config.secondPass && lowestConfidence(spec) < CONFIDENCE_THRESHOLD) {
    const zoom = await zoomPass(client, config, image, spec);
    finalSpec = zoom.spec;
    usedSecondPass = true;
    totalUsage = {
      inputTokens: totalUsage.inputTokens + zoom.usage.inputTokens,
      outputTokens: totalUsage.outputTokens + zoom.usage.outputTokens,
      calls: totalUsage.calls + zoom.usage.calls,
    };
    notes.push(`zoom pass: ${zoom.usage.calls} crops, ${zoom.changed} values corroborated`);
  }

  finalSpec = applyDefaults(finalSpec);

  const durationMs = Date.now() - startedAt;

  // Structured log without image content (PRD §11 observability).
  console.info(
    JSON.stringify({
      event: 'ai.analyze',
      model: config.model,
      durationMs,
      tokens: totalUsage,
      secondPass: usedSecondPass,
      confidence: finalSpec.confidence,
    }),
  );

  return {
    spec: finalSpec,
    model: config.model,
    durationMs,
    usage: totalUsage,
    secondPass: usedSecondPass,
    notes,
  };
}

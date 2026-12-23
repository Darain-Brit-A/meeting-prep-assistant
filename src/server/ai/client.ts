import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import { AppError } from '../errors';

export function aiConfig() {
  const env = process.env;
  return {
    model: env.AI_MODEL || 'claude-opus-5-6',
    effort: env.AI_EFFORT || 'medium',
    maxTokens: Number(env.AI_MAX_TOKENS) || 16000,
    fallbacks: env.AI_FALLBACKS !== 'off',
    credential: env.ANTHROPIC_API_KEY
      ? ('api-key' as const)
      : env.ANTHROPIC_AUTH_TOKEN
        ? ('auth-token' as const)
        : ('not-detected' as const),
  };
}

/** `fallbacks: "default"` is only accepted by these model families. */
const supportsFallbacks = (model: string) => /^claude-(fable-5|opus-5|sonnet-5-[56])/.test(model);

export async function generate<T>(schema: z.ZodType<T>, system: string, prompt: string) {
  const config = aiConfig();
  try {
    const client = new Anthropic({ timeout: 180_000, maxRetries: 2 });
    const response = await client.beta.messages.create({
      model: config.model,
      max_tokens: config.maxTokens,
      system,
      messages: [{ role: 'user', content: prompt }],
      output_config: {
        format: betaZodOutputFormat(schema),
        ...(config.effort === 'none' ? {} : { effort: config.effort as 'medium' }),
      },
      ...(config.fallbacks && supportsFallbacks(config.model)
        ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
        : {}),
    });
    if (response.stop_reason === 'refusal') {
      throw new AppError(502, 'AI_REFUSED', 'The model declined this request. Rephrase the source material and try again.');
    }
    if (response.stop_reason === 'max_tokens') {
      throw new AppError(502, 'AI_TRUNCATED', 'The response was cut off. Raise AI_MAX_TOKENS or shorten the input.');
    }
    if (response.stop_reason !== 'end_turn') {
      throw new AppError(502, 'AI_BAD_RESPONSE', 'The model returned an unusable response. Try again.');
    }
    // After a server-side fallback, only the text following the last switch is the answer.
    const answer = response.content.slice(response.content.findLastIndex((b) => b.type === 'fallback') + 1);
    const json = answer.map((b) => (b.type === 'text' ? b.text : '')).join('');
    // Invalid JSON or a schema mismatch throws, and is reported as AI_BAD_RESPONSE below.
    return { data: schema.parse(JSON.parse(json)), model: response.model };
  } catch (error) {
    throw toAppError(error);
  }
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof Anthropic.AuthenticationError) {
    return new AppError(502, 'AI_AUTH', 'The API credential was rejected. Check your key or sign in again.');
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return new AppError(502, 'AI_PERMISSION', 'This credential cannot use the configured model.');
  }
  if (error instanceof Anthropic.NotFoundError) {
    return new AppError(502, 'AI_MODEL', 'The configured model was not found. Check AI_MODEL.');
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new AppError(429, 'AI_RATE_LIMIT', 'The AI service is rate limiting requests. Wait a moment and retry.');
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new AppError(502, 'AI_UNREACHABLE', 'Could not reach the AI service. Check your connection and retry.');
  }
  if (error instanceof Anthropic.APIError) {
    return new AppError(502, 'AI_ERROR', `The AI service returned an error (${error.status ?? 'unknown'}). Try again.`);
  }
  const message = error instanceof Error ? error.message : '';
  if (/authentication method|credential/i.test(message)) {
    return new AppError(503, 'AI_NOT_CONFIGURED',
      'AI is not set up. Run `ant auth login` or add ANTHROPIC_API_KEY to .env.local, then restart the app.');
  }
  console.error('AI response handling failed:', message);
  return new AppError(502, 'AI_BAD_RESPONSE', 'The model returned an unusable response. Try again.');
}

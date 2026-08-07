/**
 * AgriChart AI — thin DeepSeek client.
 *
 * DeepSeek exposes an OpenAI-compatible chat completions endpoint. We use it
 * for all LLM calls (advisory + advanced predictions). The contract is the same
 * as the old Gemini route: any failure bubbles up to the caller, which must
 * degrade to a static fallback so the HTTP response is always 200.
 */

export const DEEPSEEK_MODEL = 'deepseek-chat';
export const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions';
export const LLM_TIMEOUT_MS = 15_000;

export interface DeepSeekMessage {
  role: 'system' | 'user';
  content: string;
}

export function getDeepSeekApiKey(): string {
  return process.env.DEEPSEEK_API_KEY ?? '';
}

/**
 * Call DeepSeek chat completions and return the raw text content.
 * Throws on network error, non-2xx, or malformed response.
 */
export async function callDeepSeek(
  apiKey: string,
  messages: DeepSeekMessage[],
  maxTokens = 1024,
): Promise<string> {
  const res = await fetch(DEEPSEEK_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: DEEPSEEK_MODEL,
      messages,
      response_format: { type: 'json_object' },
      max_tokens: maxTokens,
      temperature: 0.4,
      stream: false,
    }),
    signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`DeepSeek HTTP ${res.status}`);
  }

  const data: unknown = await res.json();
  if (
    typeof data !== 'object' ||
    data === null ||
    !Array.isArray((data as Record<string, unknown>).choices) ||
    typeof ((data as Record<string, unknown>).choices as Array<unknown>)?.[0] !== 'object'
  ) {
    throw new Error('DeepSeek response missing choices');
  }

  const first = ((data as Record<string, unknown>).choices as Array<unknown>)[0] as Record<
    string,
    unknown
  >;
  const message = first.message as Record<string, unknown> | undefined;
  const content = message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('DeepSeek response missing content');
  }
  return content;
}

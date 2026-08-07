/**
 * AgriChart AI — thin Groq client.
 *
 * Groq exposes an OpenAI-compatible chat completions endpoint. We use it for
 * all LLM calls (advisory + advanced predictions). The contract is the same
 * as the previous DeepSeek/Gemini clients: any failure bubbles up to the
 * caller, which must degrade to a static fallback so the HTTP response is
 * always 200.
 *
 * Model: openai/gpt-oss-120b. Groq deprecated llama-3.3-70b-versatile and
 * llama-3.1-8b-instant in June 2026 (shutdown mid-August 2026) and points
 * migrators at gpt-oss-120b/20b — worth re-checking
 * https://console.groq.com/docs/deprecations before this next goes stale.
 */

export const GROQ_MODEL = 'openai/gpt-oss-120b';
export const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const LLM_TIMEOUT_MS = 15_000;

export interface GroqMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export function getGroqApiKey(): string {
  return process.env.GROQ_API_KEY ?? '';
}

/**
 * Call Groq chat completions and return the raw text content.
 * Throws on network error, non-2xx, or malformed response.
 *
 * `responseFormat` defaults to 'json_object' to preserve the existing
 * advisory/predictions callers unchanged — pass 'text' for free-form
 * conversational replies (chat), where forcing JSON would make the model
 * wrap a sentence in braces instead of just writing it.
 */
export async function callGroq(
  apiKey: string,
  messages: GroqMessage[],
  maxTokens = 1024,
  responseFormat: 'json_object' | 'text' = 'json_object',
): Promise<string> {
  const res = await fetch(GROQ_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages,
      response_format: { type: responseFormat },
      max_completion_tokens: maxTokens,
      temperature: 0.4,
      // gpt-oss is a reasoning model; keep effort low (this task is simple
      // classification/formatting/conversation, not multi-step reasoning)
      // and hide reasoning tokens so `content` is clean output, not
      // chain-of-thought text followed by the actual answer.
      reasoning_effort: 'low',
      reasoning_format: 'hidden',
      stream: false,
    }),
    signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`Groq HTTP ${res.status}`);
  }

  const data: unknown = await res.json();
  if (
    typeof data !== 'object' ||
    data === null ||
    !Array.isArray((data as Record<string, unknown>).choices) ||
    typeof ((data as Record<string, unknown>).choices as Array<unknown>)?.[0] !== 'object'
  ) {
    throw new Error('Groq response missing choices');
  }

  const first = ((data as Record<string, unknown>).choices as Array<unknown>)[0] as Record<
    string,
    unknown
  >;
  const message = first.message as Record<string, unknown> | undefined;
  const content = message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('Groq response missing content');
  }
  return content;
}

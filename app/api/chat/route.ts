/**
 * AgriChart AI — conversational chat API route (Next.js App Router).
 *
 * POST /api/chat
 *   body: { messages: { sender: 'user' | 'assistant', text: string }[], language: string }
 *   response: { reply: string, action: 'SELL_NOW' | 'HOLD' | 'TRANSPORT' | null, source: 'groq' | 'fallback' }
 *
 * Replaces the old one-shot /api/advisory call as the page's primary
 * interface: the client sends the whole conversation so far each turn
 * (stateless server, standard LLM chat pattern) instead of one isolated
 * question. Mandi prices are re-fetched and re-injected into the system
 * prompt on every turn, so a follow-up like "what about onion?" still has
 * real numbers behind it rather than whatever the model remembers saying.
 *
 * `action` brings back the old traffic-light verdict (SELL_NOW/HOLD/
 * TRANSPORT) from the one-shot advisory route, but as an optional tag on
 * a chat turn rather than the whole UI's state: null for anything that
 * isn't a sell-or-not decision (weather, schemes, general crop advice),
 * set only when the question genuinely calls for one. The client colors
 * that specific message's bubble accordingly — see app/page.tsx.
 *
 * Same "always HTTP 200" contract as the rest of this app: no key,
 * timeout, or malformed response ever surfaces as an error page — they
 * degrade to a static, still-on-topic, still-in-the-right-language reply
 * (with action: null — a degraded reply has no real basis for a verdict).
 *
 * Note: /api/advisory and /api/predictions are left in place, unused by
 * the current UI. This route doesn't replace them on disk, only in what
 * app/page.tsx actually calls — see docs/ARCHITECTURE_AND_QA.md if that
 * split needs explaining later.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getLatestMarketPrices } from '../../../lib/marketData';
import { callGroq, getGroqApiKey, type GroqMessage } from '../../../lib/groq';

export const dynamic = 'force-dynamic';

type Action = 'SELL_NOW' | 'HOLD' | 'TRANSPORT' | null;
const VALID_ACTIONS = new Set(['SELL_NOW', 'HOLD', 'TRANSPORT']);

interface ChatTurn {
  sender: 'user' | 'assistant';
  text: string;
}

// Cap how much history rides along each turn — bounds latency/cost, and a
// farmer's question rarely depends on something said 20 turns ago.
const MAX_HISTORY_TURNS = 8;
// ~2-3 spoken sentences. Guards against a runaway response derailing TTS.
const MAX_REPLY_CHARS = 420;

const ALLOWED_TOPICS =
  'Indian agriculture, mandi (market) prices, crop management, weather impact on farming, ' +
  'government farming schemes, and crop-selling strategy';

function buildSystemPrompt(language: string, prices: unknown): string {
  return [
    'You are AgriChart AI, a voice-friendly assistant for Indian smallholder farmers.',
    `You ONLY answer questions about: ${ALLOWED_TOPICS}.`,
    'If the user asks about anything else — politics, sports, movies, coding, general trivia, ' +
      'or any other off-topic subject — politely decline in their own language with one short ' +
      'sentence in the spirit of "I am AgriChart AI, here to assist only with farming and crop ' +
      'prices." Do not answer the off-topic part, even partially, even if you know the answer.',
    `Default to replying in ${language}, but if the user's latest message is clearly written in ` +
      'a different language, reply in that language instead — match the user, not just the ' +
      'default.',
    'Keep every reply to 2-3 short sentences in plain, non-technical words. This is read aloud ' +
      'by text-to-speech, so never use bullet points, markdown, or dense numeric tables — say ' +
      'numbers the way you would speak them.',
    `Today's mandi prices you can reference (JSON, may be incomplete): ${JSON.stringify(prices)}.`,
    'Respond with ONLY a JSON object: {"reply": "...", "action": "SELL_NOW" | "HOLD" | ' +
      '"TRANSPORT" | null}. Set "action" only when the user is asking whether/where/when to ' +
      'sell a specific crop: SELL_NOW if today\'s price is good and they should sell now, HOLD ' +
      'if they should wait for a better price, TRANSPORT if a different mandi is paying enough ' +
      'more to be worth the trip. For anything else — weather, schemes, crop care, general ' +
      'questions, or an off-topic refusal — set "action" to null. "reply" must still read as a ' +
      'normal spoken sentence; never mention the word "action" or this JSON format to the user.',
  ].join(' ');
}

/** Used when Groq can't be reached at all — still on-topic, still localized. */
function fallbackReply(language: string): string {
  const byLanguage: Record<string, string> = {
    Hindi: 'अभी जानकारी लोड नहीं हो पा रही है। कृपया अपनी नज़दीकी मंडी में जाकर ताज़ा भाव पूछें।',
    Telugu: 'ఇప్పుడు సమాచారం లోడ్ కావడం లేదు. దయచేసి మీ దగ్గరి మార్కెట్‌లో తాజా ధర అడగండి.',
    Tamil: 'இப்போது தகவல் ஏற்ற முடியவில்லை. உங்கள் அருகிலுள்ள சந்தையில் நேரடியாக விலை கேளுங்கள்.',
    English: "I couldn't reach live data just now — please check with your local mandi for today's price.",
  };
  return byLanguage[language] ?? byLanguage.English;
}

function isChatTurn(value: unknown): value is ChatTurn {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (v.sender === 'user' || v.sender === 'assistant') && typeof v.text === 'string';
}

function isValidBody(body: unknown): body is { messages: ChatTurn[]; language: string } {
  if (typeof body !== 'object' || body === null) return false;
  const b = body as Record<string, unknown>;
  return Array.isArray(b.messages) && b.messages.every(isChatTurn) && typeof b.language === 'string' && b.language.length > 0;
}

/** Parses+validates the model's JSON envelope. Throws on any shape mismatch
 * so the caller's existing catch-and-fallback path handles it uniformly —
 * a malformed structured response is treated exactly like a network failure. */
function parseModelOutput(raw: string): { reply: string; action: Action } {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null) throw new Error('not an object');
  const p = parsed as Record<string, unknown>;
  if (typeof p.reply !== 'string' || !p.reply.trim()) throw new Error('missing reply');
  const action = p.action === null || p.action === undefined ? null : p.action;
  if (action !== null && !VALID_ACTIONS.has(action as string)) {
    throw new Error(`invalid action: ${String(action)}`);
  }
  return { reply: p.reply.trim().slice(0, MAX_REPLY_CHARS), action: action as Action };
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  if (!isValidBody(body)) {
    return NextResponse.json(
      { error: 'Expected { messages: {sender, text}[], language: string }' },
      { status: 400 },
    );
  }
  const { messages, language } = body;

  // Never throws — degrades to [] on any DB/file failure (lib/marketData.ts).
  const prices = await getLatestMarketPrices();

  const apiKey = getGroqApiKey();
  if (!apiKey) {
    console.warn('[chat] no GROQ_API_KEY set — serving fallback reply');
    return NextResponse.json({ reply: fallbackReply(language), action: null, source: 'fallback' });
  }

  const recentHistory = messages.slice(-MAX_HISTORY_TURNS);
  const groqMessages: GroqMessage[] = [
    { role: 'system', content: buildSystemPrompt(language, prices) },
    ...recentHistory.map((m): GroqMessage => ({
      role: m.sender === 'user' ? 'user' : 'assistant',
      // History replays as plain sentences the assistant actually said —
      // never the JSON envelope, which is a wire format for this turn only.
      content: m.text,
    })),
  ];

  try {
    const raw = await callGroq(apiKey, groqMessages, 260);
    const { reply, action } = parseModelOutput(raw);
    return NextResponse.json({ reply, action, source: 'groq', pricesConsidered: prices.length });
  } catch (err) {
    console.warn(
      `[chat] Groq call failed (${err instanceof Error ? err.message : String(err)}) — serving fallback reply`,
    );
    return NextResponse.json({ reply: fallbackReply(language), action: null, source: 'fallback' });
  }
}

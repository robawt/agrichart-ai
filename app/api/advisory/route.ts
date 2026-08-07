/**
 * AgriChart AI — advisory API route (Next.js App Router).
 *
 * POST /api/advisory
 *   body: { query: string, location?: string, language: string }
 *
 * Fetches current mandi prices via the resilient data layer, asks DeepSeek
 * (deepseek-chat) for a structured recommendation, and always returns HTTP 200
 * with a valid advisory payload — key/network/model failures degrade to a
 * static fallback advisory in the requested language.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getLatestMarketPrices } from '../../../lib/marketData';
import { callDeepSeek, getDeepSeekApiKey } from '../../../lib/deepseek';

export const dynamic = 'force-dynamic';

const SYSTEM_PROMPT =
  'You are an agricultural market expert advising smallholder Indian farmers. ' +
  'Output JSON matching this exact schema: { "recommendedMandi": string, "priceDifference": string, "action": "SELL_NOW" | "HOLD" | "TRANSPORT", "spokenAdvice": string }. ' +
  'The spokenAdvice field must be short (under 30 words), ultra-simple, devoid of ' +
  'technical jargon, and written directly in the requested language (e.g., Hindi, ' +
  'Telugu, Tamil, English).';

const VALID_ACTIONS = new Set(['SELL_NOW', 'HOLD', 'TRANSPORT']);

interface Advisory {
  recommendedMandi: string;
  priceDifference: string;
  action: 'SELL_NOW' | 'HOLD' | 'TRANSPORT';
  spokenAdvice: string;
}

/** Static, language-aware fallback used when the LLM is unreachable. */
function fallbackAdvisory(language: string): Advisory {
  const lang = language.trim().toLowerCase();
  const spoken: Record<string, string> = {
    hindi: 'अभी बाज़ार भाव ठीक नहीं है। अपनी फसल थोड़ा रोककर रखें। भाव बढ़ते ही हम आपको बता देंगे।',
    telugu: 'ప్రస్తుతం మార్కెట్ ధరలు బాగాలేవు. మీ పంటను కొంతకాలం ఆపి ఉంచండి. ధరలు పెరిగినప్పుడు మేము చెబుతాము.',
    tamil: 'தற்போது சந்தை விலை நல்லதாக இல்லை. உங்கள் பயிரை கொஞ்சம் பிடித்து வையுங்கள். விலை உயர்ந்தவுடன் தெரிவிப்போம்.',
    english: 'Market prices are not favourable right now. Hold your crop for a few days. We will alert you when prices rise.',
  };
  return {
    recommendedMandi: 'Local mandi',
    priceDifference: '0',
    action: 'HOLD',
    spokenAdvice: spoken[lang] ?? spoken.english,
  };
}

/** Runtime guard: accept only a fully-shaped structured response. */
function isAdvisory(value: unknown): value is Advisory {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.recommendedMandi === 'string' &&
    typeof v.priceDifference === 'string' &&
    typeof v.spokenAdvice === 'string' &&
    typeof v.action === 'string' &&
    VALID_ACTIONS.has(v.action)
  );
}

export async function POST(req: NextRequest) {
  // ---- Parse + validate the request body ---------------------------------
  let query: string;
  let location: string | undefined;
  let language: string;
  try {
    const body = await req.json();
    if (typeof body?.query !== 'string' || !body.query.trim()) {
      return NextResponse.json({ error: 'body.query must be a non-empty string' }, { status: 400 });
    }
    if (typeof body?.language !== 'string' || !body.language.trim()) {
      return NextResponse.json({ error: 'body.language must be a non-empty string' }, { status: 400 });
    }
    query = body.query.trim();
    language = body.language.trim();
    location = typeof body.location === 'string' && body.location.trim() ? body.location.trim() : undefined;
  } catch {
    return NextResponse.json({ error: 'request body must be valid JSON' }, { status: 400 });
  }

  // ---- Market data (never throws — has its own JSON fallback) ------------
  const prices = await getLatestMarketPrices(undefined, location);

  // ---- DeepSeek structured call ------------------------------------------
  const apiKey = getDeepSeekApiKey();
  if (!apiKey) {
    console.warn('[advisory] no DEEPSEEK_API_KEY set — serving fallback advisory');
    return NextResponse.json({ ...fallbackAdvisory(language), source: 'fallback' });
  }

  const userPrompt = [
    `Farmer's question: ${query}`,
    location ? `Farmer's location/district: ${location}` : null,
    `Respond in this language: ${language}`,
    '',
    'Current mandi prices (INR per unit):',
    JSON.stringify(prices, null, 2),
    '',
    "Based on these prices, advise the farmer. priceDifference must quote the per-unit advantage of the recommended mandi over the farmer's local option.",
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const text = await callDeepSeek(apiKey, [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ]);

    const parsed: unknown = JSON.parse(text);
    if (!isAdvisory(parsed)) {
      throw new Error('DeepSeek response failed schema guard');
    }
    return NextResponse.json({ ...parsed, source: 'deepseek', pricesConsidered: prices.length });
  } catch (err) {
    console.warn(
      `[advisory] DeepSeek call failed (${err instanceof Error ? err.message : String(err)}) — serving fallback advisory`,
    );
    return NextResponse.json({ ...fallbackAdvisory(language), source: 'fallback' });
  }
}

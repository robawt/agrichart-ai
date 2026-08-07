/**
 * AgriChart AI — advisory API route (Next.js App Router).
 *
 * POST /api/advisory
 *   body: { query: string, location?: string, language: string }
 *
 * Fetches current mandi prices via the resilient data layer, asks Gemini
 * 1.5 Flash for a structured recommendation (responseSchema), and always
 * returns HTTP 200 with a valid advisory payload — Gemini/key/network
 * failures degrade to a static fallback advisory in the requested language.
 */

import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI, Type } from '@google/genai';
import { getLatestMarketPrices } from '../../../lib/marketData';

export const dynamic = 'force-dynamic';

const SYSTEM_PROMPT =
  "You are an agricultural market expert advising smallholder Indian farmers. " +
  "Output JSON matching schema: { recommendedMandi: string, priceDifference: string, " +
  "action: 'SELL_NOW' | 'HOLD' | 'TRANSPORT', spokenAdvice: string }. " +
  "The spokenAdvice field must be short (under 30 words), ultra-simple, devoid of " +
  "technical jargon, and written directly in the requested language (e.g., Hindi, " +
  "Telugu, Tamil, English).";

const ADVISORY_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    recommendedMandi: { type: Type.STRING },
    priceDifference: { type: Type.STRING },
    action: { type: Type.STRING, enum: ['SELL_NOW', 'HOLD', 'TRANSPORT'] },
    spokenAdvice: { type: Type.STRING },
  },
  required: ['recommendedMandi', 'priceDifference', 'action', 'spokenAdvice'],
} as const;

const VALID_ACTIONS = new Set(['SELL_NOW', 'HOLD', 'TRANSPORT']);

const GEMINI_TIMEOUT_MS = 15_000;

interface Advisory {
  recommendedMandi: string;
  priceDifference: string;
  action: 'SELL_NOW' | 'HOLD' | 'TRANSPORT';
  spokenAdvice: string;
}

/** Static, language-aware fallback used when Gemini is unreachable. */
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

  // ---- Gemini structured call --------------------------------------------
  const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? '';
  if (!apiKey) {
    console.warn('[advisory] no GEMINI_API_KEY/GOOGLE_API_KEY set — serving fallback advisory');
    return NextResponse.json({ ...fallbackAdvisory(language), source: 'fallback' });
  }

  const prompt = [
    `Farmer's question: ${query}`,
    location ? `Farmer's location/district: ${location}` : null,
    `Respond in this language: ${language}`,
    '',
    'Current mandi prices (INR per unit):',
    JSON.stringify(prices, null, 2),
    '',
    'Based on these prices, advise the farmer. priceDifference must quote the per-unit',
    'advantage of the recommended mandi over the farmer\'s local option.',
  ].filter(Boolean).join('\n');

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: 'gemini-1.5-flash',
      contents: prompt,
      config: {
        systemInstruction: SYSTEM_PROMPT,
        responseMimeType: 'application/json',
        responseSchema: ADVISORY_SCHEMA,
        abortSignal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
      },
    });

    const parsed: unknown = JSON.parse(response.text ?? '');
    if (!isAdvisory(parsed)) {
      throw new Error('Gemini response failed schema guard');
    }
    return NextResponse.json({ ...parsed, source: 'gemini', pricesConsidered: prices.length });
  } catch (err) {
    console.warn(
      `[advisory] Gemini call failed (${err instanceof Error ? err.message : String(err)}) — serving fallback advisory`,
    );
    return NextResponse.json({ ...fallbackAdvisory(language), source: 'fallback' });
  }
}

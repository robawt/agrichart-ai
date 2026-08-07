/**
 * AgriChart AI — advanced predictions API route.
 *
 * POST /api/predictions
 *   body: { language: string, location?: string }
 *
 * Returns short-term price trend predictions for the five core crops, powered
 * by DeepSeek structured output. Always HTTP 200; failures degrade to a
 * deterministic fallback prediction set in the requested language.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getLatestMarketPrices } from '../../../lib/marketData';
import { callDeepSeek, getDeepSeekApiKey } from '../../../lib/deepseek';

export const dynamic = 'force-dynamic';

const VALID_TRENDS = new Set(['RISING', 'FALLING', 'STABLE']);
const VALID_ACTIONS = new Set(['SELL_NOW', 'HOLD', 'TRANSPORT']);

export interface CropPrediction {
  crop: string;
  trend: 'RISING' | 'FALLING' | 'STABLE';
  confidence: number;
  predictedPriceRange: string;
  reasoning: string;
  action: 'SELL_NOW' | 'HOLD' | 'TRANSPORT';
}

const SYSTEM_PROMPT =
  'You are an agricultural market analyst forecasting short-term mandi price movements for Indian smallholder farmers. ' +
  'Output JSON with a single key "predictions" containing an array of exactly 5 objects, one for each crop: ' +
  'Tomato, Onion, Potato, Paddy (Rice), Cotton. ' +
  'Each object must match: { "crop": string, "trend": "RISING" | "FALLING" | "STABLE", "confidence": number 0-100, "predictedPriceRange": string in INR, "reasoning": string under 20 words, "action": "SELL_NOW" | "HOLD" | "TRANSPORT" }. ' +
  'Base predictions on the provided mandi prices and current seasonal context. ' +
  'The reasoning field must be written directly in the requested farmer language (Hindi, Telugu, Tamil, or English) and avoid technical jargon.';

const CROPS = ['Tomato', 'Onion', 'Potato', 'Paddy (Rice)', 'Cotton'];

function fallbackPredictions(language: string): CropPrediction[] {
  const lang = language.trim().toLowerCase();
  const reasonings: Record<string, string[]> = {
    hindi: [
      'मांग स्थिर है, निर्णय करें।',
      'भाव में हल्का है, थोड़ें।',
      'अभी कोई बड़ा बदलाव नहीं।',
      'मांग थोड़ा-मोड़ी है, संभाल रखें।',
      'भाव में मेंद कम दिख रहा है।',
    ],
    telugu: [
      'మార్కెట్ స్థిరంగా ఉంది, నిర్ణయాంతుడుండి.',
      'ధరలు మార్పులు కనిపిస్తాయి, ఆపి ఉంచండి.',
      'పెద్ద పెంపు మార్పులు లేవు.',
      'మార్కెట్ స్థిర-మాధ్యమానే ఉంది, సమీకించేయాండి.',
      'ధరలు తక్కువ పడిపోతున్నాయి.',
    ],
    tamil: [
      'சந்தை எதிர்காலமாக உள்ளது, காத்திருங்கள்.',
      'விலை குறையுடன் உள்ளது, காத்திருங்கள்.',
      'பெரிய மாற்றங்கள் இல்லை.',
      'சந்தை ஒரு நேர்மையான நிலையில் உள்ளது, காத்திருங்கள்.',
      'விலை குறைந்து வருகிறது.',
    ],
    english: [
      'Market is stable, wait and watch.',
      'Prices look soft, hold for now.',
      'No big change expected soon.',
      'Market is sideways, stay patient.',
      'Prices are trending lower, be cautious.',
    ],
  };
  const reasons = reasonings[lang] ?? reasonings.english;
  return CROPS.map((crop, i) => ({
    crop,
    trend: 'STABLE' as const,
    confidence: 50,
    predictedPriceRange: '₹1500 – ₹2500 / quintal',
    reasoning: reasons[i],
    action: 'HOLD' as const,
  }));
}

function isPredictions(value: unknown): value is { predictions: CropPrediction[] } {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  if (!Array.isArray(v.predictions)) return false;
  return v.predictions.every((p) => {
    if (typeof p !== 'object' || p === null) return false;
    const item = p as Record<string, unknown>;
    return (
      typeof item.crop === 'string' &&
      typeof item.trend === 'string' &&
      VALID_TRENDS.has(item.trend) &&
      typeof item.confidence === 'number' &&
      item.confidence >= 0 &&
      item.confidence <= 100 &&
      typeof item.predictedPriceRange === 'string' &&
      typeof item.reasoning === 'string' &&
      typeof item.action === 'string' &&
      VALID_ACTIONS.has(item.action)
    );
  });
}

export async function POST(req: NextRequest) {
  // ---- Parse + validate --------------------------------------------------
  let language: string;
  let location: string | undefined;
  try {
    const body = await req.json();
    if (typeof body?.language !== 'string' || !body.language.trim()) {
      return NextResponse.json({ error: 'body.language must be a non-empty string' }, { status: 400 });
    }
    language = body.language.trim();
    location = typeof body.location === 'string' && body.location.trim() ? body.location.trim() : undefined;
  } catch {
    return NextResponse.json({ error: 'request body must be valid JSON' }, { status: 400 });
  }

  // ---- Market data -------------------------------------------------------
  const prices = await getLatestMarketPrices(undefined, location);

  // ---- DeepSeek call -----------------------------------------------------
  const apiKey = getDeepSeekApiKey();
  if (!apiKey) {
    console.warn('[predictions] no DEEPSEEK_API_KEY set — serving fallback predictions');
    return NextResponse.json({ predictions: fallbackPredictions(language), source: 'fallback' });
  }

  const userPrompt = [
    `Requested language: ${language}`,
    location ? `Location/district: ${location}` : null,
    '',
    'Current mandi prices (INR per unit):',
    JSON.stringify(prices, null, 2),
    '',
    'Forecast the next few days for each crop. Return only the JSON object with a "predictions" array.',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const text = await callDeepSeek(apiKey, [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ]);

    const parsed: unknown = JSON.parse(text);
    if (!isPredictions(parsed)) {
      throw new Error('DeepSeek response failed schema guard');
    }
    return NextResponse.json({ predictions: parsed.predictions, source: 'deepseek', pricesConsidered: prices.length });
  } catch (err) {
    console.warn(
      `[predictions] DeepSeek call failed (${err instanceof Error ? err.message : String(err)}) — serving fallback predictions`,
    );
    return NextResponse.json({ predictions: fallbackPredictions(language), source: 'fallback' });
  }
}

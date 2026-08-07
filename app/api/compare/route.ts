/**
 * AgriChart AI — mandi comparison API route (Next.js App Router).
 *
 * POST /api/compare
 *   body: { crop: string, unit?: 'quintal' | 'crate' | 'bag', quantityQuintals?: number }
 *   response: { crop, unit, quantityQuintals, mandis: MandiComparison[], source }
 *
 * Deliberately NOT an LLM call: which mandi actually nets a farmer the most
 * money is a real arithmetic question with one correct answer, so it's
 * computed in code (lib/calculators.ts) from real price + distance data,
 * never narrated or approximated by a model. The chat route can still talk
 * *about* the numbers this returns, but this route is where they come from.
 *
 * Same contract as the rest of this app: always HTTP 200. An unknown crop
 * or a data-layer failure both resolve to an empty `mandis` array rather
 * than an error — the UI treats "no data for this crop" as a normal,
 * displayable state.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getLatestMarketPrices } from '../../../lib/marketData';
import { compareMandis, unitToQuintals, type ContainerUnit } from '../../../lib/calculators';

export const dynamic = 'force-dynamic';

const VALID_UNITS = new Set(['quintal', 'crate', 'bag']);

function isValidBody(
  body: unknown,
): body is { crop: string; unit?: ContainerUnit; quantityQuintals?: number } {
  if (typeof body !== 'object' || body === null) return false;
  const b = body as Record<string, unknown>;
  if (typeof b.crop !== 'string' || !b.crop.trim()) return false;
  if (b.unit !== undefined && !VALID_UNITS.has(b.unit as string)) return false;
  if (b.quantityQuintals !== undefined && typeof b.quantityQuintals !== 'number') return false;
  return true;
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  if (!isValidBody(body)) {
    return NextResponse.json({ error: 'Expected { crop: string, unit?, quantityQuintals? }' }, { status: 400 });
  }

  const unit: ContainerUnit = body.unit ?? 'quintal';
  // Default basis is "1 of whatever unit was picked" — 1 quintal, 1 crate,
  // or 1 bag — so the numbers stay meaningful without asking the farmer to
  // type a quantity before they can see anything.
  const quantityQuintals = body.quantityQuintals ?? unitToQuintals(unit);

  // Never throws — degrades to [] on any DB/file failure (lib/marketData.ts).
  const prices = await getLatestMarketPrices(body.crop);

  const mandis = compareMandis(
    prices.map((p) => ({
      mandi: p.mandi,
      district: p.district,
      modalPricePerQuintal: p.modalPrice,
      distanceKm: p.distanceKm,
    })),
    quantityQuintals,
  );

  return NextResponse.json({
    crop: body.crop,
    unit,
    quantityQuintals,
    mandis,
    source: prices[0]?.source ?? 'none',
  });
}

/**
 * AgriChart AI — market data access layer.
 *
 * Zero-latency fallback strategy:
 *   1. Query Prisma (SQLite) for the latest prices.
 *   2. If the query throws OR returns an empty array, serve the pre-built
 *      JSON snapshot at public/mandi_prices_fallback.json instead.
 *
 * This function NEVER throws — database/network issues degrade gracefully
 * to the fallback file, and if even that is unreadable an empty array is
 * returned so the caller can render an empty state instead of crashing.
 */

import { PrismaClient } from '@prisma/client';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { DailyPrice, Mandi, Commodity } from '../types/agri';

// Reuse a single client across hot reloads / repeated calls.
//
// `new PrismaClient()` throws SYNCHRONOUSLY, at module-evaluation time, if
// the query engine wasn't generated (e.g. `prisma generate` didn't complete
// on this platform, or the binary target doesn't match the runtime). That
// throw happens outside any function body, so no try/catch below can catch
// it — it would otherwise crash this module's import and, with it, every
// route that imports it, completely bypassing the "never throws" contract
// this file exists to uphold. Constructing it defensively here is what
// makes that contract actually true instead of just documented.
const globalForPrisma = globalThis as unknown as { __agrichartPrisma?: PrismaClient | null };

function createPrismaClient(): PrismaClient | null {
  try {
    return new PrismaClient();
  } catch (err) {
    console.error(
      `[marketData] PrismaClient failed to initialize (${err instanceof Error ? err.message : String(err)}) — all queries will use fallback JSON.`,
    );
    return null;
  }
}

const prisma = globalForPrisma.__agrichartPrisma ?? createPrismaClient();
if (process.env.NODE_ENV !== 'production') globalForPrisma.__agrichartPrisma = prisma;

// Deliberately NOT under public/: Vercel/Netlify serve public/ from a static
// CDN layer that isn't guaranteed to be present in the serverless function's
// own filesystem, so reads that work in `next dev` can 404 in production.
// data/ is ordinary source that Next's build tracer bundles alongside the
// function. process.cwd() is the one path base Next.js documents as stable
// across dev and serverless runtimes — __dirname is not: bundlers (Turbopack
// included) can rewrite it to a virtual build root that doesn't exist on disk.
const FALLBACK_PATH = path.join(process.cwd(), 'data', 'mandi_prices_fallback.json');

export interface MarketPrice {
  mandi: Mandi['name'];
  district: Mandi['district'];
  state: Mandi['state'];
  distanceKm: Mandi['distanceKm'];
  commodity: Commodity['name'];
  variety: Commodity['variety'];
  category: Commodity['category'];
  unit: Commodity['unit'];
  minPrice: DailyPrice['minPrice'];
  maxPrice: DailyPrice['maxPrice'];
  modalPrice: DailyPrice['modalPrice'];
  date: string; // ISO
  source: 'database' | 'fallback-json';
}

interface FallbackRecord {
  mandi: string;
  district: string;
  state: string;
  distanceKm: number;
  commodity: string;
  variety: string;
  category: string;
  unit: string;
  minPrice: number;
  maxPrice: number;
  modalPrice: number;
  date: string;
}

function matchesFilters(
  row: { commodity: string; district: string },
  commodity?: string,
  district?: string,
): boolean {
  if (commodity && row.commodity.toLowerCase() !== commodity.toLowerCase()) return false;
  if (district && row.district.toLowerCase() !== district.toLowerCase()) return false;
  return true;
}

/** Title-case a filter value so 'tomato' matches the stored 'Tomato'. */
function titleCase(value: string): string {
  return value
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

async function fromDatabase(
  commodity?: string,
  district?: string,
): Promise<MarketPrice[]> {
  if (!prisma) throw new Error('Prisma client unavailable');
  const rows = await prisma.dailyPrice.findMany({
    where: {
      ...(commodity
        ? { commodity: { name: { equals: titleCase(commodity) } } }
        : {}),
      ...(district
        ? { mandi: { district: { equals: titleCase(district) } } }
        : {}),
    },
    include: { mandi: true, commodity: true },
    orderBy: { date: 'desc' },
    // Bound the scan: dedupe keeps the latest per (mandi, commodity); 30 days of
    // history per pair is far more than enough for "latest" semantics.
    take: 2000,
  });

  // Keep only the latest row per (mandi, commodity) pair.
  const seen = new Set<string>();
  const latest: MarketPrice[] = [];
  for (const r of rows) {
    const key = `${r.mandiId}:${r.commodityId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    latest.push({
      mandi: r.mandi.name,
      district: r.mandi.district,
      state: r.mandi.state,
      distanceKm: r.mandi.distanceKm,
      commodity: r.commodity.name,
      variety: r.commodity.variety,
      category: r.commodity.category,
      unit: r.commodity.unit,
      minPrice: r.minPrice,
      maxPrice: r.maxPrice,
      modalPrice: r.modalPrice,
      date: r.date.toISOString(),
      source: 'database',
    });
  }
  return latest;
}

// Cache the parsed fallback file; re-parse only when it changes on disk.
let fallbackCache: { mtimeMs: number; records: FallbackRecord[] } | null = null;

function loadFallbackRecords(): FallbackRecord[] {
  const { mtimeMs } = statSync(FALLBACK_PATH); // throws if missing — caller handles
  if (fallbackCache && fallbackCache.mtimeMs === mtimeMs) return fallbackCache.records;
  const payload = JSON.parse(readFileSync(FALLBACK_PATH, 'utf-8')) as { records?: FallbackRecord[] };
  const records = Array.isArray(payload.records) ? payload.records : [];
  fallbackCache = { mtimeMs, records };
  return records;
}

function fromFallbackJson(
  commodity?: string,
  district?: string,
): MarketPrice[] {
  const records = loadFallbackRecords();

  // Sort newest-first in code — never assume the file's row order.
  const sorted = [...records].sort(
    (a, b) => Date.parse(b.date) - Date.parse(a.date),
  );

  const seen = new Set<string>();
  const latest: MarketPrice[] = [];
  for (const r of sorted) {
    if (!matchesFilters(r, commodity, district)) continue;
    const key = `${r.mandi}:${r.commodity}`;
    if (seen.has(key)) continue; // sorted newest-first, first occurrence wins
    seen.add(key);
    latest.push({ ...r, source: 'fallback-json' });
  }
  return latest;
}

/**
 * Get the latest market prices, optionally filtered by commodity and/or district.
 * Prisma-first with automatic JSON fallback. Never rejects.
 */
export async function getLatestMarketPrices(
  commodity?: string,
  district?: string,
): Promise<MarketPrice[]> {
  try {
    const rows = await fromDatabase(commodity, district);
    if (rows.length > 0) return rows;
    console.warn('[marketData] database returned 0 rows — using fallback JSON');
  } catch (err) {
    console.warn(
      `[marketData] database query failed (${err instanceof Error ? err.message : String(err)}) — using fallback JSON`,
    );
  }

  try {
    return fromFallbackJson(commodity, district);
  } catch (err) {
    console.error(
      `[marketData] fallback JSON unreadable (${err instanceof Error ? err.message : String(err)}) — returning empty result`,
    );
    return [];
  }
}

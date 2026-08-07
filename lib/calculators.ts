/**
 * AgriChart AI — unit conversion and net-profit calculators.
 *
 * Translates government APMC metrics (always quoted per quintal) into the
 * units a smallholder farmer actually thinks and trades in, and computes
 * the real in-hand money left after the cost of getting the crop to a
 * given mandi — not just the sticker price there.
 *
 * Pure functions, no I/O, no browser APIs — safe to import from a Server
 * Component, an API route, or a client component alike. (No
 * `typeof window` guard is needed here for exactly that reason; the guard
 * matters for hooks/useVoice.ts and app/page.tsx, which do touch the
 * browser, not for plain arithmetic like this.)
 */

export type ContainerUnit = 'quintal' | 'crate' | 'bag';

const KG_PER_QUINTAL = 100;
/** Fruits/tomatoes are typically moved in ~25kg crates at the mandi. */
const KG_PER_CRATE = 25;
/** Onions/potatoes are typically moved in ~50kg bags at the mandi. */
const KG_PER_BAG = 50;
/** Flat illustrative transport cost. Real cost varies by vehicle/load, but a
 * single flat rate keeps the comparison legible without demanding inputs
 * a farmer would have to look up mid-conversation. */
export const DEFAULT_TRANSPORT_RATE_PER_KM = 18;

export function containerWeightKg(unit: ContainerUnit): number {
  switch (unit) {
    case 'crate':
      return KG_PER_CRATE;
    case 'bag':
      return KG_PER_BAG;
    case 'quintal':
      return KG_PER_QUINTAL;
  }
}

/** How many quintals one unit of `unit` represents (e.g. 1 bag = 0.5 quintal). */
export function unitToQuintals(unit: ContainerUnit): number {
  return containerWeightKg(unit) / KG_PER_QUINTAL;
}

/** A government per-quintal price, expressed as a price per crate/bag/quintal. */
export function convertPricePerQuintal(pricePerQuintal: number, unit: ContainerUnit): number {
  return pricePerQuintal * unitToQuintals(unit);
}

export interface NetProfitInput {
  /** ₹ per quintal — the mandi's quoted modal price. */
  modalPricePerQuintal: number;
  /** How much the farmer is selling, in quintals. */
  quantityQuintals: number;
  /** Distance to this mandi, in km. 0 for the farmer's local/home mandi. */
  distanceKm: number;
  /** ₹ per km. Defaults to DEFAULT_TRANSPORT_RATE_PER_KM. */
  transportRatePerKm?: number;
}

export interface NetProfitResult {
  grossRevenue: number;
  transportCost: number;
  netProfit: number;
}

/** Net profit = (modal price × quantity) − (distance × ₹/km transport rate). */
export function calculateNetProfit(input: NetProfitInput): NetProfitResult {
  const rate = input.transportRatePerKm ?? DEFAULT_TRANSPORT_RATE_PER_KM;
  const grossRevenue = input.modalPricePerQuintal * input.quantityQuintals;
  const transportCost = input.distanceKm * rate;
  return {
    grossRevenue: Math.round(grossRevenue),
    transportCost: Math.round(transportCost),
    netProfit: Math.round(grossRevenue - transportCost),
  };
}

export interface MandiOption {
  mandi: string;
  district: string;
  modalPricePerQuintal: number;
  distanceKm: number;
}

export interface MandiComparison extends MandiOption, NetProfitResult {
  /** True for the single option with the highest net profit. */
  isBest: boolean;
  /** True when transport cost actually exceeds the revenue gained — a
   * genuine warning, not just "not the top pick". */
  isLoss: boolean;
}

/**
 * Ranks mandi options by net profit for a given quantity. Ties broken by
 * whichever appears first in `options`. Returns [] for an empty input
 * rather than throwing — callers (the compare API route) treat "no data
 * for this crop" as a normal, displayable state, not an error.
 */
export function compareMandis(
  options: MandiOption[],
  quantityQuintals: number,
  transportRatePerKm: number = DEFAULT_TRANSPORT_RATE_PER_KM,
): MandiComparison[] {
  if (options.length === 0) return [];

  const withProfit = options.map((o) => ({
    ...o,
    ...calculateNetProfit({
      modalPricePerQuintal: o.modalPricePerQuintal,
      quantityQuintals,
      distanceKm: o.distanceKm,
      transportRatePerKm,
    }),
  }));

  const bestProfit = Math.max(...withProfit.map((o) => o.netProfit));

  return withProfit
    .map((o) => ({
      ...o,
      isBest: o.netProfit === bestProfit,
      isLoss: o.transportCost > o.grossRevenue,
    }))
    .sort((a, b) => b.netProfit - a.netProfit);
}

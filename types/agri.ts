/**
 * AgriChart AI — core domain types.
 * These interfaces mirror the Prisma models in prisma/schema.prisma
 * and add the advisory-layer types produced by the AI engine.
 */

// ---------------------------------------------------------------------------
// Database entities (mirror of Prisma models)
// ---------------------------------------------------------------------------

export interface Mandi {
  id: number;
  name: string;
  district: string;
  state: string;
  /** Straight-line distance (km) from the reference "home" mandi used for
   * transport-cost estimates. 0 for whichever mandi is treated as local. */
  distanceKm: number;
}

export interface Commodity {
  id: number;
  name: string;
  variety: string;
  category: string;
  unit: string;
}

export interface DailyPrice {
  id: number;
  mandiId: number;
  commodityId: number;
  minPrice: number;
  maxPrice: number;
  modalPrice: number;
  date: Date;
}

// ---------------------------------------------------------------------------
// Advisory layer
// ---------------------------------------------------------------------------

export type AdvisoryAction = 'SELL_NOW' | 'HOLD' | 'TRANSPORT';

export interface MarketAdvisory {
  /** The mandi the farmer is advised to sell at. */
  recommendedMandi: Mandi;
  /** Price advantage (per unit) of the recommended mandi over the farmer's local mandi. */
  priceDifference: number;
  action: AdvisoryAction;
  /** Natural-language advice, intended for TTS playback in the farmer's language. */
  spokenAdvice: string;
}

// ---------------------------------------------------------------------------
// Convenience composite types
// ---------------------------------------------------------------------------

export interface DailyPriceWithRefs extends DailyPrice {
  mandi: Mandi;
  commodity: Commodity;
}

export interface MandiPriceSummary {
  mandi: Mandi;
  commodity: Commodity;
  latestPrice: DailyPrice;
  weeklyAverageModalPrice: number;
}

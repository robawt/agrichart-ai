/**
 * AgriChart AI — database seed.
 * Populates 16 commodities (vegetables, fruits, cash crops, cereals) across
 * 4 Telangana mandis with ~7 days of realistic daily prices (₹ per quintal,
 * indicative of typical Agmarknet modal-price ranges). Mirrors the values
 * in the generator that produced data/mandi_prices_fallback.json, so the
 * live DB and the offline fallback tell a consistent story.
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// Gajwel is treated as the farmer's local/home mandi (distanceKm: 0) for
// lib/calculators.ts's transport-cost math; the other three are real
// distances (approximate, road-distance order of magnitude) from there.
const MANDIS = [
  { name: 'Gajwel APMC', district: 'Siddipet', state: 'Telangana', distanceKm: 0 },
  { name: 'Bowenpally APMC', district: 'Hyderabad', state: 'Telangana', distanceKm: 68 },
  { name: 'Rythu Bazar Kukatpally', district: 'Hyderabad', state: 'Telangana', distanceKm: 72 },
  { name: 'Warangal APMC', district: 'Warangal', state: 'Telangana', distanceKm: 140 },
] as const;

const COMMODITIES = [
  { name: 'Tomato', variety: 'Hybrid', category: 'Vegetable', unit: 'Quintal', base: 1650 },
  { name: 'Onion', variety: 'Nasik Red', category: 'Vegetable', unit: 'Quintal', base: 2200 },
  { name: 'Potato', variety: 'Jyoti', category: 'Vegetable', unit: 'Quintal', base: 1400 },
  { name: 'Green Chilli', variety: 'Local', category: 'Vegetable', unit: 'Quintal', base: 4200 },
  { name: 'Okra', variety: 'Bhindi', category: 'Vegetable', unit: 'Quintal', base: 2600 },
  { name: 'Brinjal', variety: 'Local', category: 'Vegetable', unit: 'Quintal', base: 1600 },
  { name: 'Cauliflower', variety: 'Local', category: 'Vegetable', unit: 'Quintal', base: 1400 },
  { name: 'Cabbage', variety: 'Local', category: 'Vegetable', unit: 'Quintal', base: 1100 },
  { name: 'Banana', variety: 'Robusta', category: 'Fruit', unit: 'Quintal', base: 1300 },
  { name: 'Mango', variety: 'Banganapalli', category: 'Fruit', unit: 'Quintal', base: 3400 },
  { name: 'Papaya', variety: 'Local', category: 'Fruit', unit: 'Quintal', base: 1100 },
  { name: 'Guava', variety: 'Local', category: 'Fruit', unit: 'Quintal', base: 2000 },
  { name: 'Cotton', variety: 'Shankar-6', category: 'Cash Crop', unit: 'Quintal', base: 7150 },
  { name: 'Rice', variety: 'Sona Masoori', category: 'Cereal', unit: 'Quintal', base: 2200 },
  { name: 'Wheat', variety: 'Sharbati', category: 'Cereal', unit: 'Quintal', base: 2300 },
  { name: 'Maize', variety: 'Hybrid', category: 'Cereal', unit: 'Quintal', base: 2000 },
] as const;

/** Deterministic pseudo-random in [0, 1) so reseeding is reproducible. */
function seededRandom(seed: number): number {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

async function main() {
  console.log('Seeding AgriChart AI database...');

  // Clean slate (order matters for FK constraints).
  await prisma.dailyPrice.deleteMany();
  await prisma.commodity.deleteMany();
  await prisma.mandi.deleteMany();

  const mandis = await Promise.all(
    MANDIS.map((m) => prisma.mandi.create({ data: m })),
  );
  console.log(`  Created ${mandis.length} mandis`);

  const commodities = await Promise.all(
    COMMODITIES.map((c) =>
      prisma.commodity.create({
        data: { name: c.name, variety: c.variety, category: c.category, unit: c.unit },
      }),
    ),
  );
  console.log(`  Created ${commodities.length} commodities`);

  const DAYS = 7;
  const prices: {
    mandiId: number;
    commodityId: number;
    minPrice: number;
    maxPrice: number;
    modalPrice: number;
    date: Date;
  }[] = [];

  mandis.forEach((mandi, mi) => {
    commodities.forEach((commodity, ci) => {
      const base = COMMODITIES[ci].base;
      for (let dayOffset = DAYS - 1; dayOffset >= 0; dayOffset--) {
        const date = new Date();
        date.setHours(0, 0, 0, 0);
        date.setDate(date.getDate() - dayOffset);

        // ±12% mandi/commodity variation (matches the fallback-JSON
        // generator) so there's always a genuine "best mandi" per crop,
        // plus day-to-day fluctuation on top.
        const mandiSeed = mi * 1000 + ci * 37 + 7;
        const mandiFluctuation = 0.88 + seededRandom(mandiSeed) * 0.24;
        const daySeed = mandi.id * 1000 + commodity.id * 100 + dayOffset;
        const dayFluctuation = 0.96 + seededRandom(daySeed) * 0.08;
        const modal = Math.round(base * mandiFluctuation * dayFluctuation);
        const minPrice = Math.round(modal * 0.85);
        const maxPrice = Math.round(modal * 1.15);

        prices.push({
          mandiId: mandi.id,
          commodityId: commodity.id,
          minPrice,
          maxPrice,
          modalPrice: modal,
          date,
        });
      }
    });
  });

  const result = await prisma.dailyPrice.createMany({ data: prices });
  console.log(`  Created ${result.count} daily price records`);
  console.log('Seed complete.');
}

main()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

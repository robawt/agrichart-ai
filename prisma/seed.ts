/**
 * AgriChart AI — database seed.
 * Populates 5 major commodities across 4 major mandis in
 * Telangana, Andhra Pradesh and Maharashtra with ~7 days of
 * realistic daily prices (₹ per quintal, indicative of typical
 * Agmarknet modal-price ranges).
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const MANDIS = [
  { name: 'Bowenpally Market Yard', district: 'Hyderabad', state: 'Telangana' },
  { name: 'Guntur Market Yard', district: 'Guntur', state: 'Andhra Pradesh' },
  { name: 'Kurnool Market Committee', district: 'Kurnool', state: 'Andhra Pradesh' },
  { name: 'Lasalgaon APMC', district: 'Nashik', state: 'Maharashtra' },
] as const;

const COMMODITIES = [
  { name: 'Tomato', variety: 'Hybrid', category: 'Vegetable', unit: 'Quintal' },
  { name: 'Onion', variety: 'Nasik Red', category: 'Vegetable', unit: 'Quintal' },
  { name: 'Potato', variety: 'Jyoti', category: 'Vegetable', unit: 'Quintal' },
  { name: 'Rice', variety: 'Sona Masoori', category: 'Cereal', unit: 'Quintal' },
  { name: 'Cotton', variety: 'Shankar-6', category: 'Fibre Crop', unit: 'Quintal' },
] as const;

/**
 * Baseline modal prices (₹/quintal) per mandi per commodity, reflecting
 * regional supply differences — e.g. Lasalgaon (India's onion bowl) prices
 * onions lower, while Guntur's tomato belt prices tomatoes lower.
 */
const BASE_MODAL: Record<string, Record<string, number>> = {
  'Bowenpally Market Yard': { Tomato: 1800, Onion: 2200, Potato: 1500, Rice: 3800, Cotton: 7100 },
  'Guntur Market Yard': { Tomato: 1400, Onion: 2400, Potato: 1650, Rice: 3600, Cotton: 7300 },
  'Kurnool Market Committee': { Tomato: 1550, Onion: 2350, Potato: 1600, Rice: 3500, Cotton: 7450 },
  'Lasalgaon APMC': { Tomato: 1700, Onion: 1900, Potato: 1450, Rice: 3900, Cotton: 7050 },
};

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
    COMMODITIES.map((c) => prisma.commodity.create({ data: c })),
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

  for (const mandi of mandis) {
    for (const commodity of commodities) {
      const base = BASE_MODAL[mandi.name][commodity.name];
      for (let dayOffset = DAYS - 1; dayOffset >= 0; dayOffset--) {
        const date = new Date();
        date.setHours(0, 0, 0, 0);
        date.setDate(date.getDate() - dayOffset);

        // Daily fluctuation of ±8%, deterministic per (mandi, commodity, day).
        const seed = mandi.id * 1000 + commodity.id * 100 + dayOffset;
        const fluctuation = 0.92 + seededRandom(seed) * 0.16;
        const modal = Math.round(base * fluctuation);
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
    }
  }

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

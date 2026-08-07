import { getLatestMarketPrices } from '../lib/marketData';

async function main() {
  const all = await getLatestMarketPrices();
  console.log(`all: ${all.length} rows, source=${all[0]?.source}`);
  for (const r of all.slice(0, 3)) {
    console.log(`  ${r.commodity} @ ${r.mandi} (${r.district}) modal=${r.modalPrice}`);
  }

  const tomato = await getLatestMarketPrices('tomato');
  console.log(`tomato filter: ${tomato.length} rows (case-insensitive)`);

  const hyderabad = await getLatestMarketPrices(undefined, 'Hyderabad');
  console.log(`Hyderabad filter: ${hyderabad.length} rows`);

  const combo = await getLatestMarketPrices('Onion', 'Siddipet');
  console.log(`Onion+Siddipet: ${combo.length} rows, source=${combo[0]?.source}`);

  const none = await getLatestMarketPrices('Unobtanium');
  console.log(`unknown commodity: ${none.length} rows (no crash)`);

  try {
    const { PrismaClient } = await import('@prisma/client');
    await new PrismaClient().$disconnect();
  } catch {
    // Engine not generated in this environment — nothing to disconnect.
  }
  process.exit(0);
}

main();

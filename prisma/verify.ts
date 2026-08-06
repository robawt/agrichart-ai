import { PrismaClient } from '@prisma/client';

const p = new PrismaClient();

async function main() {
  console.log('mandis:', await p.mandi.count(),
    '| commodities:', await p.commodity.count(),
    '| prices:', await p.dailyPrice.count());

  const latest = await p.dailyPrice.findMany({
    include: { mandi: true, commodity: true },
    orderBy: { date: 'desc' },
    take: 6,
  });
  for (const r of latest) {
    console.log(
      `${r.date.toISOString().slice(0, 10)}  ${r.commodity.name.padEnd(8)} @ ${r.mandi.name.padEnd(26)} min=${r.minPrice}  modal=${r.modalPrice}  max=${r.maxPrice}  INR/${r.commodity.unit}`,
    );
  }
  await p.$disconnect();
}

main();

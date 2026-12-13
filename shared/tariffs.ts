import type { Utility } from './types';

// Brunei's household tariffs, charged on each month's use, as published at usms.com.bn/web/tariffs.
export const TIERS: Record<Utility, { upTo: number; cents: number; label: string }[]> = {
  electricity: [
    { upTo: 600, cents: 1, label: 'First 600 kWh' },
    { upTo: 2000, cents: 8, label: '601 – 2,000 kWh' },
    { upTo: 4000, cents: 10, label: '2,001 – 4,000 kWh' },
    { upTo: Infinity, cents: 12, label: 'Above 4,000 kWh' },
  ],
  water: [
    { upTo: 54.54, cents: 11, label: 'First 54.54 m³' },
    { upTo: Infinity, cents: 44, label: 'Above 54.54 m³' },
  ],
};

/** What a month's use costs in BND on the household tariff, each band at its own price. */
export function monthCost(utility: Utility, units: number) {
  let cost = 0;
  let from = 0;
  for (const t of TIERS[utility]) {
    if (units <= from) break;
    cost += ((Math.min(units, t.upTo) - from) * t.cents) / 100;
    from = t.upTo;
  }
  return cost;
}

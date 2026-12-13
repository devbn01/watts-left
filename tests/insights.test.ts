import { describe, expect, it } from 'vitest';
import { demoHistories, demoSummary } from '../shared/demo';
import { buildDataPack, detectAnomalies, fromAliases, packCsv, planTopUp, rangeStats, toAliases } from '../shared/insights';
import { addDays } from '../shared/time';
import type { DayTotal, History } from '../shared/types';

const END = '2026-10-30';
const series = (n: number, make: (i: number, date: string) => Partial<DayTotal>): DayTotal[] =>
  Array.from({ length: n }, (_, i) => {
    const date = addDays(END, i - n + 1);
    return { date, value: 10, intervals: 48, cost: 0.8, ...make(i, date) };
  });
const history = (utility: 'electricity' | 'water', days: DayTotal[]): History => ({ meter: 'M', utility, days, hourProfile: [], heat: [], monthly: [], warnings: [] });
const meter = (utility: 'electricity' | 'water') => ({ number: 'M', label: 'Kampong Test', utility });

describe('detectAnomalies', () => {
  it('flags water that keeps flowing overnight, but not occasional night use', () => {
    const leaking = series(30, () => ({ value: 0.6, overnightMin: 0.004 }));
    expect(detectAnomalies(meter('water'), history('water', leaking)).map((a) => a.kind)).toEqual(['water-leak']);
    const dry = series(30, (i) => ({ value: 0.6, overnightMin: i % 2 ? 0.004 : 0 }));
    expect(detectAnomalies(meter('water'), history('water', dry))).toEqual([]);
  });

  it('flags a clear rise in overnight electricity and prices it at the tariff bands it lands in', () => {
    const days = series(35, (i) => ({ value: 60, overnightMin: i >= 28 ? 1.6 : 1.1 }));
    const [a] = detectAnomalies(meter('electricity'), history('electricity', days));
    expect(a.kind).toBe('always-on-rise');
    expect(a.detail).toContain('1.6 kWh an hour, up from 1.1');
    expect(a.detail).toContain('360 kWh a month'); // 0.5 × 24 × 30
    // A usual month is 1,800 kWh, so the extra is 200 kWh at 8¢ and 160 kWh at 10¢, whatever USMS averaged.
    expect(a.detail).toContain('$32 more');
  });

  it('flags one unusually high day in the last week, ignoring incomplete days', () => {
    const days = series(35, (i) => (i === 33 ? { value: 20 } : i === 32 ? { value: 50, intervals: 10 } : {}));
    const found = detectAnomalies(meter('electricity'), history('electricity', days));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: 'high-day' });
    expect(found[0].detail).toContain('20 kWh, 100% above your usual 10');
  });

  it('stays quiet without enough history', () => {
    expect(detectAnomalies(meter('electricity'), history('electricity', series(5, () => ({ value: 100 }))))).toEqual([]);
  });
});

describe('planTopUp', () => {
  const days = series(10, () => ({ value: 10, cost: 0.8 }));
  const today = addDays(END, 1);

  it('buys what the remaining units do not cover, with a margin, at the recent USMS price', () => {
    const plan = planTopUp({ remainingUnits: 50, balance: 4 }, days, today, addDays(today, 10));
    expect(plan).toMatchObject({ days: 10, dailyUse: 10, unitsNeeded: 110, unitsLeft: 50, unitsToBuy: 60, debt: 0, amount: 5 });
  });

  it('adds debt, applies the $2 minimum and says when no top-up is needed', () => {
    expect(planTopUp({ remainingUnits: 0, balance: -3.4 }, days, today, addDays(today, 1))).toMatchObject({ debt: 3.4, amount: 5 }); // 11 × 0.08 + 3.40 = 4.28
    expect(planTopUp({ remainingUnits: 109, balance: 1 }, days, today, addDays(today, 10))).toMatchObject({ amount: 2 });
    expect(planTopUp({ remainingUnits: 500, balance: 30 }, days, today, addDays(today, 10))).toMatchObject({ unitsToBuy: 0, amount: 0 });
  });

  it('refuses past dates, far dates and thin history', () => {
    expect(planTopUp({ remainingUnits: 1 }, days, today, today)).toHaveProperty('error');
    expect(planTopUp({ remainingUnits: 1 }, days, today, addDays(today, 200))).toHaveProperty('error');
    expect(planTopUp({ remainingUnits: 1 }, days.slice(-2), today, addDays(today, 5))).toHaveProperty('error');
  });
});

describe('rangeStats', () => {
  it('totals a range, counts missing and incomplete days and prices from USMS costs', () => {
    const days = series(10, (i) => (i === 5 ? { intervals: 10 } : {})).filter((_, i) => i !== 7);
    const s = rangeStats(days, addDays(END, -9), END);
    expect(s).toMatchObject({ daysInRange: 10, daysWithReadings: 9, incompleteDays: 1, total: 90, pricePerUnit: 0.08 });
  });
});

describe('buildDataPack', () => {
  const now = Date.parse('2026-10-31T02:00:00Z');
  const { pack, aliases, meterIds } = buildDataPack(demoSummary(now), demoHistories(now), '2026-10-31');

  it('replaces home names and leaves out meter numbers', () => {
    const json = JSON.stringify(pack);
    expect(pack.homes.map((h) => h.name)).toEqual(['Home A', 'Home B']);
    expect(json).not.toContain('Second home');
    expect(json).not.toMatch(/DEMO\d+/);
    expect(json).not.toMatch(/Contoh|Domestic|phase/i);
    expect(Object.values(meterIds)).toEqual(['A-electricity', 'A-water', 'B-electricity', 'B-water']);
    expect(aliases.filter((a) => a.alias.startsWith('Home'))).toEqual([
      { real: 'Home', alias: 'Home A' },
      { real: 'Second home', alias: 'Home B' },
    ]);
  });

  it('keeps the same letters when a home is renamed, and sends the new name to no one', () => {
    const summary = demoSummary(now);
    summary.meters = summary.meters.map((m) => (m.home === 'Home' ? { ...m, label: "Mum's house" } : m));
    const renamed = buildDataPack(summary, demoHistories(now), '2026-10-31');
    expect(renamed.pack.homes.map((h) => h.name)).toEqual(['Home A', 'Home B']);
    expect(JSON.stringify(renamed.pack)).not.toContain('Mum');
    expect(fromAliases('Home A uses more.', renamed.aliases)).toBe("Mum's house uses more.");
    expect(toAliases("How is mum's house doing?", renamed.aliases)).toBe('How is Home A doing?');
  });

  it('includes precomputed week totals and the detected leak under the stand-in name', () => {
    const water = pack.homes[1].meters[1];
    expect(water.lastWeek?.daysWithReadings).toBe(7);
    expect(water.weekBefore?.to).toBe(addDays(water.lastWeek!.from, -1));
    expect(pack.unusualUsage.map((a) => a.title)).toContain('Possible water leak at Home B');
  });

  it('understands a single distinctive word of a home name in questions', () => {
    const summary = demoSummary(now);
    summary.meters = summary.meters.map((m) => ({ ...m, label: m.home === 'Home' ? 'Kampong Kiarong' : 'Kampong Rimba' }));
    const named = buildDataPack(summary, demoHistories(now), '2026-10-31');
    expect(toAliases('rimba', named.aliases)).toBe('Home B');
    expect(toAliases('Compare Kiarong with Kampong Rimba water', named.aliases)).toBe('Compare Home A with B-water');
    expect(toAliases('my kampong', named.aliases)).toBe('my kampong');
    expect(fromAliases('Home B uses more.', named.aliases)).toBe('Kampong Rimba uses more.');
  });

  it('uses the real home names when the household shares them, and still reads older stand-in replies', () => {
    const summary = demoSummary(now);
    summary.meters = summary.meters.map((m) => ({ ...m, label: m.home === 'Home' ? 'Kiarong' : 'Rimba, by the river' }));
    const shared = buildDataPack(summary, demoHistories(now), '2026-10-31', { shareNames: true });
    expect(shared.pack.homes.map((h) => h.name)).toEqual(['Kiarong', 'Rimba, by the river']);
    expect(Object.values(shared.meterIds)).toEqual(['A-electricity', 'A-water', 'B-electricity', 'B-water']);
    expect(shared.pack.unusualUsage.map((a) => a.title)).toContain('Possible water leak at Rimba, by the river');
    expect(toAliases('How is Kiarong doing?', shared.aliases)).toBe('How is Kiarong doing?');
    expect(fromAliases('Home B used more than Kiarong; B-water is in debit.', shared.aliases)).toBe('Rimba, by the river used more than Kiarong; Rimba, by the river water is in debit.');
    expect(packCsv(shared.pack)).toContain('B-water,"Rimba, by the river",water,');
    expect(JSON.stringify(shared.pack)).not.toMatch(/DEMO\d|Contoh/);
  });

  it('writes the figures as one long CSV for chart code, with stand-in names only', () => {
    const csv = packCsv(pack);
    const lines = csv.trim().split('\n');
    expect(lines[0]).toBe('meter,home,utility,unit,kind,period,use,cost,readings');
    expect(lines).toContain(`B-water,Home B,water,m³,day,${pack.homes[1].meters[1].days[0][0]},${pack.homes[1].meters[1].days[0][1]},${pack.homes[1].meters[1].days[0][2]},48`);
    // Every complete day hour by hour, so charts can show any day's hours, not just the last week's.
    expect(lines.filter((l) => l.startsWith('A-electricity,') && l.includes(',hour,'))).toHaveLength(pack.homes[0].meters[0].days.length * 24);
    expect(lines.filter((l) => l.includes(',hour_of_day_average,'))).toHaveLength(4 * 24);
    expect(csv).not.toMatch(/Second home|DEMO\d|Contoh/);
  });

  it('swaps names both ways, longest first', () => {
    expect(toAliases('Is second home leaking? What about home?', aliases)).toBe('Is Home B leaking? What about Home A?');
    expect(fromAliases('Home B uses more than Home A.', aliases)).toBe('Second home uses more than Home.');
    expect(fromAliases('B-water is $3.40 in debit; it can be taken from B-electricity credit.', aliases)).toBe('Second home water is $3.40 in debit; it can be taken from Second home electricity credit.');
  });
});

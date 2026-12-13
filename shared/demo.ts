import type { DayTotal, History, MeterSummary, MonthTotal, Summary, Utility } from './types';
import { isWeekend } from './stats';
import { addDays, bruneiParts, bruneiToday, monthStart } from './time';

// Example data shown before an account is connected. Clearly labelled in the UI; never mixed with live data.
const PROFILES: Record<Utility, number[]> = {
  electricity: [1.5, 1.3, 1.2, 1.2, 1.1, 1.2, 1.6, 2.0, 1.9, 1.5, 1.4, 1.5, 1.6, 1.6, 1.5, 1.6, 1.8, 2.2, 2.7, 3.1, 3.4, 3.3, 2.6, 1.9],
  water: [0.01, 0, 0, 0, 0, 0.03, 0.06, 0.07, 0.04, 0.02, 0.02, 0.03, 0.03, 0.02, 0.02, 0.02, 0.03, 0.04, 0.05, 0.06, 0.05, 0.04, 0.03, 0.02],
};
const PRICE: Record<Utility, number> = { electricity: 0.079, water: 0.11 };

// The second home's water has a small leak (4 litres an hour), so the leak check has something to show.
// Places are made up ("contoh" is Malay for "example").
const HOME = { address: 'No. 1, Simpang Contoh', kampong: 'Kampong Contoh', mukim: 'Mukim Contoh', district: 'Brunei-Muara', postCode: 'BA0000' };
const SECOND = { address: 'No. 2, Jalan Contoh', kampong: 'Kampong Contoh Dua', mukim: 'Mukim Contoh', district: 'Tutong', postCode: 'TA0000' };
const METERS: (MeterSummary & { scale: number; leak?: number })[] = [
  { number: 'DEMO000101', utility: 'electricity', home: 'Home', label: 'Home', place: HOME, since: '2019-03-12 00:00:00', status: 'Active', phase: 'Single Phase', customerType: 'Domestic', balance: 52.1, remainingUnits: 655, scale: 1 },
  { number: 'DEMO000102', utility: 'water', home: 'Home', label: 'Home', place: HOME, since: '2020-07-01 00:00:00', status: 'Active', customerType: 'Domestic', balance: 12.4, remainingUnits: 28.5, scale: 1 },
  { number: 'DEMO000201', utility: 'electricity', home: 'Second home', label: 'Second home', place: SECOND, since: '2022-01-20 00:00:00', status: 'Active', phase: 'Single Phase', customerType: 'Domestic', balance: 27.8, remainingUnits: 350, scale: 0.38 },
  { number: 'DEMO000202', utility: 'water', home: 'Second home', label: 'Second home', place: SECOND, since: '2022-01-20 00:00:00', status: 'Active', customerType: 'Domestic', balance: -3.4, remainingUnits: 0, scale: 0.6, leak: 0.004 },
];

const r = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

function dayHours(utility: Utility, scale: number, date: string, seed: number, leak = 0) {
  const wobble = Math.sin(seed + Number(date.slice(8)) * 1.3);
  const factor = scale * (isWeekend(date) ? 1.12 : 1) * (1 + 0.08 * wobble);
  return PROFILES[utility].map((v, h) => r(leak + v * factor * (1 + 0.15 * Math.sin(seed + h * 0.7 + Number(date.slice(5, 7)) + Number(date.slice(8))))));
}

function history(meter: (typeof METERS)[number], seed: number, now: number): History {
  const today = bruneiToday(now);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const days: DayTotal[] = [];
  const hourRows = [];
  for (let i = 61; i >= 1; i--) {
    const date = addDays(today, -i);
    const hours = dayHours(meter.utility, meter.scale, date, seed, meter.leak);
    const value = r(sum(hours));
    days.push({ date, value, cost: r(value * PRICE[meter.utility], 4), intervals: 48, overnightMin: Math.min(...hours.slice(1, 5)) });
    hourRows.push({ date, hours });
  }
  const hourProfile = PROFILES[meter.utility].map((_, h) => r(sum(days.slice(-30).map((d) => dayHours(meter.utility, meter.scale, d.date, seed, meter.leak)[h])) / 30));
  const nowHour = bruneiParts(now).hour;
  const todayHours = dayHours(meter.utility, meter.scale, today, seed, meter.leak).map((v, h) => (h < nowHour ? v : null));
  const monthly: MonthTotal[] = Array.from({ length: 6 }, (_, i) => {
    const month = monthStart(today, i - 5).slice(0, 7);
    const inMonth = days.filter((d) => d.date.startsWith(month));
    const consumption = inMonth.length >= 25 || i === 5 ? sum(inMonth.map((d) => d.value)) : sum(PROFILES[meter.utility]) * meter.scale * 30 * (0.92 + 0.05 * i);
    return { month, consumption: r(consumption, 2), cost: r(consumption * PRICE[meter.utility], 2) };
  });
  return {
    meter: meter.number,
    utility: meter.utility,
    days,
    hourProfile,
    heat: hourRows.slice(-7),
    hours: hourRows,
    today: { date: today, value: r(sum(todayHours.map((v) => v ?? 0))), hours: todayHours, lastAt: new Date(now).toISOString() },
    monthly,
    warnings: [],
  };
}

export function demoSummary(now = Date.now()): Summary {
  const lastReadingAt = (() => {
    const { date, hour } = bruneiParts(now - 20 * 60_000);
    return `${date} ${String(hour).padStart(2, '0')}:15:00`;
  })();
  return {
    source: 'demo',
    updatedAt: new Date(now).toISOString(),
    meters: METERS.map(({ scale: _scale, leak: _leak, ...m }) => ({ ...m, lastReadingAt })),
    warnings: [],
  };
}

export function demoHistories(now = Date.now()): Record<string, History> {
  return Object.fromEntries(METERS.map((m, i) => [m.number, history(m, i * 2.1, now)]));
}

import type { DayTotal } from './types';
import { addDays } from './time';

/** Brunei's weekend is Friday and Sunday. */
export function isWeekend(date: string) {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return dow === 5 || dow === 0;
}

export function median(values: number[]) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export type MarkedDay = DayTotal & { partial: boolean };

/** Flags days with noticeably fewer readings than usual, so totals aren't read as complete. */
export function markPartial(days: DayTotal[]): MarkedDay[] {
  const typical = median(days.map((d) => d.intervals));
  return days.map((d) => ({ ...d, partial: typical > 0 && d.intervals < typical * 0.9 }));
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export interface PeriodStats {
  start: string;
  end: string;
  days: MarkedDay[];
  coverage: number;
  total: number;
  average: number;
  weekendAverage?: number;
  cost?: number;
  /** Average price per unit, from USMS-reported costs. */
  rate?: number;
  /** Percent change against the previous period; null unless both periods are complete. */
  change: number | null;
  peak?: MarkedDay;
}

/** Stats for the `n` days ending on `end` (inclusive). Missing days are never counted as zero. */
export function periodStats(days: DayTotal[], n: number, end: string): PeriodStats {
  const start = addDays(end, -(n - 1));
  const previousStart = addDays(start, -n);
  const marked = markPartial(days);
  const current = marked.filter((d) => d.date >= start && d.date <= end);
  const previous = marked.filter((d) => d.date >= previousStart && d.date < start);
  const total = sum(current.map((d) => d.value));
  const weekend = current.filter((d) => isWeekend(d.date));
  const costed = current.filter((d) => d.cost !== undefined);
  const costedUnits = sum(costed.map((d) => d.value));
  const cost = costed.length ? sum(costed.map((d) => d.cost ?? 0)) : undefined;
  const complete = (xs: MarkedDay[]) => xs.length === n && xs.every((d) => !d.partial);
  const previousTotal = sum(previous.map((d) => d.value));
  return {
    start,
    end,
    days: current,
    coverage: current.length,
    total,
    average: current.length ? total / current.length : 0,
    weekendAverage: weekend.length ? sum(weekend.map((d) => d.value)) / weekend.length : undefined,
    cost,
    rate: cost !== undefined && costedUnits > 0 ? cost / costedUnits : undefined,
    change: complete(current) && complete(previous) && previousTotal > 0 ? ((total - previousTotal) / previousTotal) * 100 : null,
    peak: current.length ? current.reduce((a, b) => (b.value > a.value ? b : a)) : undefined,
  };
}

/**
 * Expected daily use from `today` on: half the last 7 days' average, half this month's so far. The week follows a
 * change in habits and the month steadies it once a few days are in; on the 1st it's the week alone. The blend is
 * the one the usms Python library (github.com/azsaurr/usms) settled on after backtesting several methods.
 * Undefined with fewer than 3 days of readings in the last 7.
 */
export function dailyPace(days: DayTotal[], today: string): number | undefined {
  const average = (xs: DayTotal[]) => sum(xs.map((d) => d.value)) / xs.length;
  const week = days.filter((d) => d.date >= addDays(today, -7) && d.date < today);
  if (week.length < 3) return undefined;
  const month = days.filter((d) => d.date >= `${today.slice(0, 7)}-01` && d.date < today);
  return (average(week) + (month.length ? average(month) : average(week))) / 2;
}

/** How long prepaid units last at the expected daily use. Undefined when there isn't enough history. */
export function daysLeft(remaining: number | undefined, days: DayTotal[]): number | undefined {
  if (remaining === undefined) return undefined;
  if (remaining <= 0) return 0;
  const end = days.at(-1)?.date;
  if (!end) return undefined;
  const pace = dailyPace(days, addDays(end, 1));
  return pace !== undefined && pace > 0 ? remaining / pace : undefined;
}

/** The consecutive `width`-hour window with the most use, wrapping past midnight. */
export function busiestWindow(profile: (number | null)[], width = 4) {
  let best = { start: 0, total: -1 };
  for (let start = 0; start < 24; start++) {
    let total = 0;
    for (let i = 0; i < width; i++) total += profile[(start + i) % 24] ?? 0;
    if (total > best.total) best = { start, total };
  }
  return best;
}

/** Groups meters by the USMS home they belong to, keeping USMS's order. `label` is the name to show. */
export function groupByProperty<T extends { home: string; label: string }>(meters: T[]) {
  const groups = new Map<string, T[]>();
  for (const m of meters) {
    const key = m.home || 'Home';
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  return [...groups].map(([home, items]) => ({ home, label: items[0].label || home, meters: items }));
}

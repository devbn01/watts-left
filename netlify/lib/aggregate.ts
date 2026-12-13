import type { DayTotal, HeatRow, History, Utility } from '../../shared/types';
import { bruneiParts, numeric, parseStamp } from '../../shared/time';

interface Day {
  value: number;
  cost: number;
  costed: number;
  intervals: number;
  hours: (number | null)[];
  lastAt: number;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Lowest hourly use between 01:00 and 05:00: the "always on" load, or a leak for water. */
export function overnightMin(hours: (number | null)[]) {
  const night = hours.slice(1, 5).filter((v): v is number => v !== null);
  return night.length >= 3 ? round(Math.min(...night)) : undefined;
}

/**
 * Turns raw ConsumptionHistory rows into daily totals, each day hour by hour, an hour-of-day profile and a 7-day heatmap.
 * Usage is daInfos[0].daValue; cumulativeMeterReadingValue is a meter reading and is never summed.
 * Duplicate timestamps are dropped and missing hours stay null rather than zero.
 */
export function aggregateIntervals(rows: unknown, utility: Utility, start: string, today: string): Pick<History, 'days' | 'hourProfile' | 'heat' | 'hours' | 'today'> {
  const seen = new Set<number>();
  const byDate = new Map<string, Day>();
  for (const row of Array.isArray(rows) ? rows : []) {
    const info = (row as any)?.daInfos?.[0];
    const value = numeric(info?.daValue);
    const stamp = parseStamp(info?.eventTime);
    if (value === undefined || value < 0 || stamp === undefined || seen.has(stamp)) continue;
    seen.add(stamp);
    // Electricity readings close an interval, so a midnight reading belongs to the day before.
    const { date, hour } = bruneiParts(stamp - (utility === 'electricity' ? 1 : 0));
    if (date < start || date > today) continue;
    let day = byDate.get(date);
    if (!day) {
      day = { value: 0, cost: 0, costed: 0, intervals: 0, hours: Array(24).fill(null), lastAt: 0 };
      byDate.set(date, day);
    }
    day.value += value;
    day.intervals += 1;
    day.hours[hour] = (day.hours[hour] ?? 0) + value;
    day.lastAt = Math.max(day.lastAt, stamp);
    const cost = numeric((row as any)?.monetaryCost);
    if (cost !== undefined && cost >= 0) {
      day.cost += cost;
      day.costed += 1;
    }
  }

  const complete = [...byDate.entries()].filter(([date]) => date < today).sort(([a], [b]) => a.localeCompare(b));
  const days: DayTotal[] = complete.map(([date, d]) => {
    const night = overnightMin(d.hours);
    return {
      date,
      value: round(d.value),
      intervals: d.intervals,
      ...(d.costed === d.intervals ? { cost: round(d.cost) } : {}),
      ...(night === undefined ? {} : { overnightMin: night }),
    };
  });

  const recent = complete.slice(-30);
  const hourProfile = Array.from({ length: 24 }, (_, h) => {
    const values = recent.map(([, d]) => d.hours[h]).filter((v): v is number => v !== null);
    return values.length ? round(values.reduce((a, b) => a + b, 0) / values.length) : null;
  });
  const hours: HeatRow[] = complete.map(([date, d]) => ({ date, hours: d.hours.map((v) => (v === null ? null : round(v))) }));
  const heat = hours.slice(-7);

  const t = byDate.get(today);
  return {
    days,
    hourProfile,
    heat,
    hours,
    today: t ? { date: today, value: round(t.value), hours: t.hours.map((v) => (v === null ? null : round(v))), lastAt: new Date(t.lastAt).toISOString() } : undefined,
  };
}

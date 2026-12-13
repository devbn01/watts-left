import { describe, expect, it } from 'vitest';
import { demoHistories, demoSummary } from '../shared/demo';
import { busiestWindow, dailyPace, daysLeft, groupByProperty, isWeekend, markPartial, periodStats } from '../shared/stats';
import type { DayTotal } from '../shared/types';

const day = (date: string, value: number, intervals = 48, cost?: number): DayTotal => ({ date, value, intervals, ...(cost === undefined ? {} : { cost }) });

describe('isWeekend', () => {
  it('uses the Brunei weekend, Friday and Sunday', () => {
    expect(isWeekend('2026-10-30')).toBe(true); // Friday
    expect(isWeekend('2026-11-01')).toBe(true); // Sunday
    expect(isWeekend('2026-10-31')).toBe(false); // Saturday
  });
});

describe('periodStats', () => {
  it('never zero-fills missing days and hides the comparison when a period is incomplete', () => {
    const s = periodStats([day('2026-10-01', 10), day('2026-10-03', 20)], 3, '2026-10-03');
    expect(s.total).toBe(30);
    expect(s.average).toBe(15);
    expect(s.coverage).toBe(2);
    expect(s.change).toBeNull();
  });

  it('compares complete periods and works out the price from USMS costs', () => {
    const days = [day('2026-10-01', 10, 48, 0.8), day('2026-10-02', 10, 48, 0.8), day('2026-10-03', 15, 48, 1.2), day('2026-10-04', 15, 48, 1.2)];
    const s = periodStats(days, 2, '2026-10-04');
    expect(s.change).toBe(50);
    expect(s.cost).toBeCloseTo(2.4);
    expect(s.rate).toBeCloseTo(0.08);
  });

  it('treats a day with far fewer readings as partial, which blocks the comparison', () => {
    const days = [day('2026-10-01', 10), day('2026-10-02', 10), day('2026-10-03', 4, 20), day('2026-10-04', 10)];
    expect(markPartial(days).map((d) => d.partial)).toEqual([false, false, true, false]);
    expect(periodStats(days, 2, '2026-10-04').change).toBeNull();
  });
});

describe('dailyPace', () => {
  it('blends the last 7 days with the month so far', () => {
    // 1–3 Oct at 100 and 4–10 Oct at 10: the week averages 10, the month (370 over 10 days) 37.
    const days = Array.from({ length: 10 }, (_, i) => day(`2026-10-${String(i + 1).padStart(2, '0')}`, i < 3 ? 100 : 10));
    expect(dailyPace(days, '2026-10-11')).toBe(23.5);
  });
  it('uses the week alone on the 1st, and needs 3 days in the last 7', () => {
    const september = Array.from({ length: 7 }, (_, i) => day(`2026-09-${24 + i}`, 10));
    expect(dailyPace(september, '2026-10-01')).toBe(10);
    expect(dailyPace(september.slice(-2), '2026-10-01')).toBeUndefined();
  });
});

describe('daysLeft', () => {
  it('divides remaining units by the expected daily use', () => {
    const days = Array.from({ length: 10 }, (_, i) => day(`2026-10-${String(i + 1).padStart(2, '0')}`, i < 3 ? 100 : 10));
    expect(daysLeft(235, days)).toBe(10);
  });
  it('is zero when empty and unknown without enough history', () => {
    expect(daysLeft(0, [])).toBe(0);
    expect(daysLeft(50, [day('2026-10-01', 5)])).toBeUndefined();
    expect(daysLeft(undefined, [day('2026-10-01', 5)])).toBeUndefined();
  });
});

describe('busiestWindow', () => {
  it('finds the heaviest hours, wrapping past midnight', () => {
    const profile = Array(24).fill(1);
    profile[22] = profile[23] = profile[0] = profile[1] = 5;
    expect(busiestWindow(profile, 4)).toEqual({ start: 22, total: 20 });
  });
});

describe('demo data', () => {
  it('groups example meters into two homes and gives every meter a history', () => {
    const summary = demoSummary(Date.parse('2026-10-31T02:00:00Z'));
    expect(groupByProperty(summary.meters).map((h) => h.label)).toEqual(['Home', 'Second home']);
    const renamed = summary.meters.map((m) => (m.home === 'Second home' ? { ...m, label: 'Beach house' } : m));
    expect(groupByProperty(renamed).map((h) => [h.home, h.label, h.meters.length])).toEqual([
      ['Home', 'Home', 2],
      ['Second home', 'Beach house', 2],
    ]);
    const histories = demoHistories(Date.parse('2026-10-31T02:00:00Z'));
    for (const m of summary.meters) {
      expect(histories[m.number].days).toHaveLength(61);
      expect(histories[m.number].heat).toHaveLength(7);
    }
  });
});

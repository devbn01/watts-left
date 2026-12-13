import { describe, expect, it } from 'vitest';
import { aggregateIntervals } from '../netlify/lib/aggregate';
import { parseStamp } from '../shared/time';

const row = (eventTime: string, daValue: string | number, monetaryCost?: string | number) => ({ daInfos: [{ daId: '2102', daValue, eventTime }], monetaryCost });

describe('parseStamp', () => {
  it('reads the live space-separated format as Brunei time', () => {
    expect(parseStamp('2026-10-01 00:45:00')).toBe(Date.parse('2026-09-30T16:45:00Z'));
  });
  it('reads T-separated, Z and compact offsets', () => {
    expect(parseStamp('2026-10-01T00:45:00')).toBe(Date.parse('2026-09-30T16:45:00Z'));
    expect(parseStamp('2026-10-01T00:45:00Z')).toBe(Date.parse('2026-10-01T00:45:00Z'));
    expect(parseStamp('2026-10-01 00:45:00+0800')).toBe(Date.parse('2026-09-30T16:45:00Z'));
  });
  it('rejects junk', () => {
    expect(parseStamp('bad')).toBeUndefined();
    expect(parseStamp(undefined)).toBeUndefined();
  });
});

describe('aggregateIntervals', () => {
  it('uses the first daInfo, live timestamps and USMS costs, and keeps today separate', () => {
    const rows = [
      // Live shape: amountConsumedValue mirrors the cost, so it must not be read as usage.
      { ...row('2026-10-01 00:45:00', '0.64', '0.0512'), amountConsumedValue: 0.0512, cumulativeMeterReadingValue: 9999 },
      { daInfos: [{ eventTime: '2026-10-01 01:15:00', daValue: '1.00' }, { eventTime: '2026-10-01 01:15:00', daValue: '500' }], monetaryCost: '0.08' },
      row('2026-10-02 09:00:00', '2', '0.16'),
    ];
    const out = aggregateIntervals(rows, 'electricity', '2026-09-01', '2026-10-02');
    expect(out.days).toEqual([{ date: '2026-10-01', value: 1.64, cost: 0.1312, intervals: 2 }]);
    expect(out.today).toMatchObject({ date: '2026-10-02', value: 2 });
    // A reading stamped 09:00 closes the 08:00–09:00 interval.
    expect(out.today!.hours[8]).toBe(2);
  });

  it('puts an electricity midnight reading on the previous day, but not water', () => {
    const rows = [row('2026-10-02 00:00:00', 3), row('2026-10-02 01:00:00', 1)];
    expect(aggregateIntervals(rows, 'electricity', '2026-09-01', '2026-10-05').days.map((d) => [d.date, d.value])).toEqual([
      ['2026-10-01', 3],
      ['2026-10-02', 1],
    ]);
    expect(aggregateIntervals(rows, 'water', '2026-09-01', '2026-10-05').days.map((d) => [d.date, d.value])).toEqual([['2026-10-02', 4]]);
  });

  it('drops duplicate timestamps, negative and missing values, and dates before the start', () => {
    const rows = [row('2026-10-02 10:00:00', 1), row('2026-10-02 10:00:00', 1), row('2026-10-02 11:00:00', -5), row('2026-10-02 12:00:00', ''), row('2026-08-01 10:00:00', 7)];
    expect(aggregateIntervals(rows, 'water', '2026-09-01', '2026-10-05').days).toEqual([{ date: '2026-10-02', value: 1, intervals: 1 }]);
  });

  it('omits the day cost when any interval lacks one', () => {
    const rows = [row('2026-10-02 10:00:00', 1, '0.1'), row('2026-10-02 11:00:00', 1)];
    expect(aggregateIntervals(rows, 'water', '2026-09-01', '2026-10-05').days[0].cost).toBeUndefined();
  });

  it('averages each hour over days that have it, leaving unread hours null', () => {
    const rows = [row('2026-10-01 20:30:00', 2), row('2026-10-02 20:30:00', 4), row('2026-10-02 07:30:00', 1)];
    const out = aggregateIntervals(rows, 'water', '2026-09-01', '2026-10-05');
    expect(out.hourProfile[20]).toBe(3);
    expect(out.hourProfile[7]).toBe(1);
    expect(out.hourProfile[3]).toBeNull();
    expect(out.heat.map((h) => h.date)).toEqual(['2026-10-01', '2026-10-02']);
    expect(out.heat[0].hours[7]).toBeNull();
    expect(out.hours?.map((h) => h.date)).toEqual(['2026-10-01', '2026-10-02']);
  });
});

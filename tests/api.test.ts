import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api';

const history = (days: number) =>
  new Response(JSON.stringify({ meter: 'M', utility: 'electricity', days: Array.from({ length: days }, (_, i) => ({ date: `2026-10-${10 + i}`, value: 5, intervals: 96 })), hourProfile: [], heat: [], monthly: [], warnings: [] }));

afterEach(() => vi.unstubAllGlobals());

describe('history', () => {
  it('asks again when USMS sends no readings, and keeps the first answer that has some', async () => {
    const fake = vi.fn().mockResolvedValueOnce(history(0)).mockResolvedValueOnce(history(3));
    vi.stubGlobal('fetch', fake);
    const data = await api.history('M', [0, 0]);
    expect(fake).toHaveBeenCalledTimes(2);
    expect(data.days).toHaveLength(3);
  });

  it('stops after two more tries and shows the empty history', async () => {
    const fake = vi.fn().mockImplementation(async () => history(0));
    vi.stubGlobal('fetch', fake);
    expect((await api.history('M', [0, 0])).days).toEqual([]);
    expect(fake).toHaveBeenCalledTimes(3);
  });

  it('keeps the empty history if a retry fails', async () => {
    const fake = vi.fn().mockResolvedValueOnce(history(0)).mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fake);
    expect((await api.history('M', [0, 0])).days).toEqual([]);
  });
});

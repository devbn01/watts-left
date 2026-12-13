import { describe, expect, it } from 'vitest';
import { monthCost } from '../shared/tariffs';

describe('monthCost', () => {
  it('prices each band of a month at its own rate', () => {
    expect(monthCost('electricity', 0)).toBe(0);
    expect(monthCost('electricity', 600)).toBeCloseTo(6);
    expect(monthCost('electricity', 2000)).toBeCloseTo(118); // 6 + 1,400 × 8¢
    expect(monthCost('electricity', 2500)).toBeCloseTo(168); // + 500 × 10¢
    expect(monthCost('electricity', 5000)).toBeCloseTo(438); // + 2,000 × 10¢ + 1,000 × 12¢
    expect(monthCost('water', 60)).toBeCloseTo(54.54 * 0.11 + 5.46 * 0.44);
  });
});

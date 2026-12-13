import { describe, expect, it } from 'vitest';
import { collectMeters } from '../netlify/lib/usms';

describe('collectMeters', () => {
  it('keeps the meter and its place, but no IC numbers', () => {
    const { meters } = collectMeters([
      { applicantType: 'Individual', usmsMeters: [{ meterNumber: 'E0001', meterType: 'ELECTRICITY', kampong: 'Kampong Contoh', paymentResponsible: { icNumber: '00-000001' } }], childs: [] },
    ]);
    expect(meters).toEqual([{ number: 'E0001', utility: 'electricity', label: 'Kampong Contoh', place: { kampong: 'Kampong Contoh' } }]);
    expect(JSON.stringify(meters)).not.toContain('00-000001');
  });
});

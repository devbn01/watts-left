import { expect, it } from 'vitest';
// Homes page formatting of USMS account details.
import { placeLine, tidy, calendarDate } from '../src/format';
it('tidies USMS codes, addresses and dates', () => {
  expect(tidy('ACTIVE')).toBe('Active');
  expect(tidy('Residential-NORMAL')).toBe('Residential-Normal');
  expect(tidy('3_phase')).toBe('3 phase');
  expect(placeLine({ address: 'NO 1, SPG 10, KG CONTOH', kampong: 'Kampong Contoh', mukim: 'Mukim Contoh', district: 'Brunei-Muara', postCode: 'BA0000' })).toBe('NO 1, SPG 10, KG CONTOH, Mukim Contoh, Brunei-Muara, BA0000');
  expect(placeLine({ kampong: 'Kampong Contoh' })).toBe('Kampong Contoh');
  expect(calendarDate('2024-07-14T00:00:00')).toBe('14 Jul 2024');
  expect(calendarDate('2024-07-14')).toBe('14 Jul 2024');
  expect(calendarDate('14/07/2024')).toBe('14/07/2024');
});

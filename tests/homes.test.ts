import { describe, expect, it } from 'vitest';
import { cleanNicknames } from '../netlify/lib/homes';

const homes = ['Kampong Kiarong', 'Kampong Rimba'];

describe('home names', () => {
  it('tidies names and treats blank or unchanged names as the USMS name', () => {
    expect(cleanNicknames({ 'Kampong Kiarong': '  Mum’s\u0007   house ', 'Kampong Rimba': '' }, homes)).toEqual({ 'Kampong Kiarong': 'Mum’s house' });
    expect(cleanNicknames({ 'Kampong Kiarong': 'Kampong Kiarong' }, homes)).toEqual({});
  });

  it('refuses homes that are not on the account, odd lengths and duplicates', () => {
    expect(() => cleanNicknames({ 'Somewhere else': 'Home' }, homes)).toThrow('not on your USMS account');
    expect(() => cleanNicknames({ 'Kampong Kiarong': 'A' }, homes)).toThrow('2 to 32');
    expect(() => cleanNicknames({ 'Kampong Kiarong': 'x'.repeat(33) }, homes)).toThrow('2 to 32');
    expect(() => cleanNicknames({ 'Kampong Kiarong': 'Home', 'Kampong Rimba': 'home' }, homes)).toThrow("can't both be called");
    expect(() => cleanNicknames({ 'Kampong Kiarong': 'kampong rimba' }, homes)).toThrow("can't both be called");
    expect(() => cleanNicknames(['Home'], homes)).toThrow();
    expect(() => cleanNicknames({ 'Kampong Kiarong': 5 }, homes)).toThrow('text');
  });
});

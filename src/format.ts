import type { MeterPlace, Utility } from '../shared/types';
import { addDays, bruneiParts, bruneiToday, parseStamp } from '../shared/time';

/** Green is always electricity and blue is always water. `faint` is for bars outside the period in focus. */
export const UTILITY: Record<Utility, { name: string; unit: string; hue: number; strong: string; light: string; faint: string; wash: string }> = {
  electricity: { name: 'Electricity', unit: 'kWh', hue: 155, strong: 'oklch(0.4 0.09 155)', light: 'oklch(0.8 0.06 155)', faint: 'oklch(0.9 0.03 155)', wash: 'oklch(0.94 0.03 155)' },
  water: { name: 'Water', unit: 'm³', hue: 250, strong: 'oklch(0.42 0.12 250)', light: 'oklch(0.78 0.07 250)', faint: 'oklch(0.9 0.03 250)', wash: 'oklch(0.94 0.03 250)' },
};

export const num = (n: number, digits = 1) => n.toLocaleString('en-GB', { maximumFractionDigits: digits });

export const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(n).toFixed(2)}`;

/** "3,048 kWh", "99.9 kWh", "2.57 m³": fewer decimals as amounts grow. */
export const quantity = (v: number, unit: string) => `${num(v, v < 100 ? (v < 10 ? 2 : 1) : 0)} ${unit}`;

export const maskMeter = (n: string) => `•• ${n.slice(-4)}`;

const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const LONG_DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const DAY_MONTH = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const LONG_MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' });
const FULL_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
// Newer browsers write September as "Sept"; every other month has three letters.
const sep = (s: string) => s.replace(/\bSept\b/, 'Sep');

/** "Sat 24 Oct" */
export const shortDay = (date: string) => sep(DAY.format(new Date(`${date}T00:00:00Z`)));
/** "24 Oct" */
export const dayMonth = (date: string) => sep(DAY_MONTH.format(new Date(`${date}T00:00:00Z`)));
export const longDay = (date: string) => LONG_DAY.format(new Date(`${date}T00:00:00Z`));
export const monthLabel = (month: string) => sep(MONTH.format(new Date(`${month}-01T00:00:00Z`)));
/** "September" */
export const monthName = (month: string) => LONG_MONTH.format(new Date(`${month}-01T00:00:00Z`));
export const hourLabel = (h: number) => String(h).padStart(2, '0');

/** "7–11pm", "10pm–2am": a span of hours on the 12-hour clock. */
export function hourSpan(start: number, end: number) {
  const part = (h: number) => ({ n: h % 12 || 12, pm: h % 24 >= 12 });
  const a = part(start);
  const b = part(end);
  return `${a.n}${a.pm === b.pm ? '' : a.pm ? 'pm' : 'am'}–${b.n}${b.pm ? 'pm' : 'am'}`;
}

const clock = (ms: number) => {
  const p = bruneiParts(ms);
  return `${hourLabel(p.hour)}:${String(p.minute).padStart(2, '0')}`;
};

/** "today 10:15", "yesterday 23:45" or "29 Oct 10:15", in Brunei time. */
export function readingTime(raw: string | undefined, now = Date.now()) {
  const ms = parseStamp(raw) ?? (raw ? Date.parse(raw) : NaN);
  if (!Number.isFinite(ms)) return undefined;
  const date = bruneiParts(ms).date;
  const today = bruneiToday(now);
  if (date === today) return `today ${clock(ms)}`;
  if (date === addDays(today, -1)) return `yesterday ${clock(ms)}`;
  return `${sep(DAY.format(new Date(`${date}T00:00:00Z`))).replace(/^\w+ /, '')} ${clock(ms)}`;
}

/** "12 Mar 2019" from a USMS date, or the text as given if it's in another format. */
export function calendarDate(raw: string | undefined) {
  if (!raw) return undefined;
  const ms = parseStamp(raw) ?? parseStamp(`${raw} 00:00`);
  return ms === undefined ? raw : sep(FULL_DATE.format(new Date(`${bruneiParts(ms).date}T00:00:00Z`)));
}

/** USMS codes for people: "ACTIVE" becomes "Active", "Residential-NORMAL" becomes "Residential-Normal". */
export const tidy = (s: string) => s.replace(/_/g, ' ').replace(/\b([A-Z])([A-Z]+)\b/g, (_, first: string, rest: string) => first + rest.toLowerCase());

/** Address, kampong, mukim, district and postcode on one line, skipping parts the address already has ("KG KIARONG"). */
export function placeLine(place: MeterPlace | undefined) {
  if (!place) return '';
  const address = (place.address ?? '').toLowerCase();
  const has = (p: string) => address.includes(p.toLowerCase().replace(/^(kampong|kg\.?)\s+/, ''));
  const rest = [place.kampong, place.mukim, place.district, place.postCode].filter((p): p is string => Boolean(p) && !has(p!));
  return [place.address, ...rest].filter(Boolean).join(', ');
}

/** Malay greeting for the current Brunei time of day. */
export function greeting(now = Date.now()) {
  const { hour } = bruneiParts(now);
  if (hour >= 5 && hour < 11) return 'Selamat pagi';
  if (hour >= 11 && hour < 14) return 'Selamat tengah hari';
  if (hour >= 14 && hour < 19) return 'Selamat petang';
  return 'Selamat malam';
}

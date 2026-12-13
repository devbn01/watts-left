import type { DataPack, PackMeter, RangeStats } from '../../../shared/insights';
import type { MonthTotal } from '../../../shared/types';
import { UsmsError } from '../usms';

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const bad = (what: string) => new UsmsError(`The usage figures sent for the assistant were not valid (${what}). Refresh the page and try again.`, 400);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const nums = (v: unknown, length: number) => (Array.isArray(v) ? v.slice(0, length).map(num) : []);

function range(v: any): RangeStats | null {
  if (!v || typeof v !== 'object' || !DATE.test(v.from) || !DATE.test(v.to)) return null;
  return {
    from: v.from,
    to: v.to,
    daysInRange: num(v.daysInRange) ?? 0,
    daysWithReadings: num(v.daysWithReadings) ?? 0,
    incompleteDays: num(v.incompleteDays) ?? 0,
    total: num(v.total) ?? 0,
    average: num(v.average) ?? 0,
    ...(num(v.cost) === null ? {} : { cost: num(v.cost)! }),
    ...(num(v.pricePerUnit) === null ? {} : { pricePerUnit: num(v.pricePerUnit)! }),
  };
}

/**
 * Rebuilds the figures the browser sent, keeping only known fields with sane sizes.
 * Only this copy reaches the model and the calculators.
 */
export function sanitizePack(input: unknown): DataPack {
  const raw = input as any;
  if (!raw || typeof raw !== 'object') throw bad('missing');
  if (JSON.stringify(raw).length > 400_000) throw bad('too large');
  if (!DATE.test(raw.today)) throw bad('date');
  if (!Array.isArray(raw.homes) || raw.homes.length > 12) throw bad('homes');
  const homes = raw.homes.map((h: any) => {
    if (!Array.isArray(h?.meters) || h.meters.length > 8) throw bad('meters');
    return {
      // "Home A", or the household's own name for the home if it chose to share names.
      name: text(h.name, 40).replace(/[\u0000-\u001f\u007f]/g, ''),
      meters: h.meters.map((m: any): PackMeter => {
        if (typeof m?.id !== 'string' || (m.utility !== 'electricity' && m.utility !== 'water') || !Array.isArray(m.days)) throw bad('meter');
        return {
          id: text(m.id, 40),
          utility: m.utility,
          unit: m.utility === 'electricity' ? 'kWh' : 'm³',
          balance: num(m.balance),
          remainingUnits: num(m.remainingUnits),
          lastReading: typeof m.lastReading === 'string' ? m.lastReading.slice(0, 32) : null,
          daysOfCreditLeft: num(m.daysOfCreditLeft),
          days: m.days.slice(-80).flatMap((d: any) =>
            Array.isArray(d) && DATE.test(d[0]) && num(d[1]) !== null ? [[d[0], num(d[1])!, num(d[2]), num(d[3]) ?? 0] as [string, number, number | null, number]] : [],
          ),
          averageByHour: nums(m.averageByHour, 24),
          last7DaysByHour: (Array.isArray(m.last7DaysByHour) ? m.last7DaysByHour.slice(-7) : []).flatMap((r: any) =>
            DATE.test(r?.date) ? [{ date: r.date, hours: nums(r.hours, 24) }] : [],
          ),
          monthly: (Array.isArray(m.monthly) ? m.monthly.slice(-12) : []).flatMap((x: any): MonthTotal[] =>
            /^\d{4}-\d{2}$/.test(x?.month) && num(x.consumption) !== null ? [{ month: x.month, consumption: num(x.consumption)!, ...(num(x.cost) === null ? {} : { cost: num(x.cost)! }) }] : [],
          ),
          todaySoFar: num(m.todaySoFar),
          hoursByDay: (Array.isArray(m.hoursByDay) ? m.hoursByDay.slice(-70) : []).flatMap((r: any) => (DATE.test(r?.date) ? [{ date: r.date, hours: nums(r.hours, 24) }] : [])),
          lastWeek: range(m.lastWeek),
          weekBefore: range(m.weekBefore),
        };
      }),
    };
  });
  const unusualUsage = (Array.isArray(raw.unusualUsage) ? raw.unusualUsage.slice(0, 20) : []).map((a: any) => ({
    meter: text(a?.meter, 40),
    title: text(a?.title, 200),
    detail: text(a?.detail, 600),
  }));
  return { today: raw.today, currency: 'BND', weekend: 'Friday and Sunday', homes, unusualUsage };
}

/** The chat so far: alternating turns starting and ending with the user. */
export function parseTurns(input: unknown): ChatTurn[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > 21) throw new UsmsError('Start a new conversation and try again.', 400);
  const turns = input.map((t: any, i: number): ChatTurn => {
    const role = i % 2 === 0 ? 'user' : 'assistant';
    if (t?.role !== role || typeof t.text !== 'string' || !t.text.trim()) throw new UsmsError('Start a new conversation and try again.', 400);
    if (role === 'user' && t.text.length > 1000) throw new UsmsError('Questions can be up to 1,000 characters.', 400);
    return { role, text: t.text.slice(0, 8000) };
  });
  if (turns.at(-1)!.role !== 'user') throw new UsmsError('Start a new conversation and try again.', 400);
  return turns;
}

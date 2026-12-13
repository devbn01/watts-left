import type { DayTotal, History, MeterSummary, MonthTotal, Summary, Utility } from './types';
import { dailyPace, daysLeft, isWeekend, markPartial, median } from './stats';
import { monthCost } from './tariffs';
import { addDays } from './time';

// Everything here is plain calculation. The AI features only put these results into words.

const UNIT: Record<Utility, string> = { electricity: 'kWh', water: 'm³' };
const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
export const dayName = (date: string) => DAY.format(new Date(`${date}T00:00:00Z`));
const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;
const show = (n: number, d = 1) => n.toLocaleString('en-GB', { maximumFractionDigits: d });
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Below this, overnight water use is treated as nothing flowing (3 litres an hour). */
const LEAK_M3_PER_HOUR = 0.003;

export interface Anomaly {
  id: string;
  meter: string;
  kind: 'water-leak' | 'always-on-rise' | 'high-day';
  title: string;
  detail: string;
  /** A suggested question for the assistant. */
  question: string;
}

/** Average price per unit over the last `n` days that USMS costed. */
export function recentRate(days: DayTotal[], n = 7) {
  const costed = days.slice(-n).filter((d) => d.cost !== undefined && d.value > 0);
  const units = sum(costed.map((d) => d.value));
  return units > 0 ? sum(costed.map((d) => d.cost ?? 0)) / units : undefined;
}

export function detectAnomalies(meter: Pick<MeterSummary, 'number' | 'label' | 'utility'>, history: History): Anomaly[] {
  const out: Anomaly[] = [];
  const unit = UNIT[meter.utility];
  const complete = markPartial(history.days).filter((d) => !d.partial);
  const end = history.days.at(-1)?.date;
  if (!end) return out;

  if (meter.utility === 'water') {
    const nights = history.days.slice(-7).filter((d) => d.overnightMin !== undefined);
    const flowing = nights.filter((d) => (d.overnightMin ?? 0) >= LEAK_M3_PER_HOUR);
    if (nights.length >= 5 && flowing.length >= Math.max(5, nights.length - 1)) {
      const perHour = median(flowing.map((d) => d.overnightMin ?? 0));
      out.push({
        id: `${meter.number}-water-leak`,
        meter: meter.number,
        kind: 'water-leak',
        title: `Possible water leak at ${meter.label}`,
        detail: `Water kept flowing between 1am and 5am on ${flowing.length} of the last ${nights.length} nights, at least ${show(perHour * 1000, 0)} litres an hour (about ${show(perHour * 24 * 1000, 0)} litres a day). If nothing should be running overnight, check toilet cisterns, taps and any water tank.`,
        question: `Could there be a water leak at ${meter.label}?`,
      });
    }
  }

  if (meter.utility === 'electricity') {
    const withNight = complete.filter((d) => d.overnightMin !== undefined);
    const recent = withNight.filter((d) => d.date > addDays(end, -7)).map((d) => d.overnightMin ?? 0);
    const before = withNight.filter((d) => d.date <= addDays(end, -7) && d.date > addDays(end, -35)).map((d) => d.overnightMin ?? 0);
    if (recent.length >= 5 && before.length >= 10) {
      const now = median(recent);
      const was = median(before);
      if (now - was >= 0.2 && now >= was * 1.25) {
        const extra = (now - was) * 24 * 30;
        // Extra use lands on top of a usual month, so it's priced at the bands that month reaches, not the average.
        const usualDays = complete.filter((d) => d.date <= addDays(end, -7) && d.date > addDays(end, -35));
        const usualMonth = (sum(usualDays.map((d) => d.value)) / usualDays.length) * 30;
        const extraCost = monthCost('electricity', usualMonth + extra) - monthCost('electricity', usualMonth);
        out.push({
          id: `${meter.number}-always-on`,
          meter: meter.number,
          kind: 'always-on-rise',
          title: `Always-on electricity is up at ${meter.label}`,
          detail: `Between 1am and 5am the house now uses about ${show(now, 2)} kWh an hour, up from ${show(was, 2)} over the previous weeks. That adds roughly ${show(extra, 0)} kWh a month, about $${show(extraCost, 2)} more on the tiered tariff. Something may now be staying on that didn't before.`,
          question: `Why has my overnight electricity use gone up at ${meter.label}?`,
        });
      }
    }
  }

  const lastWeek = complete.filter((d) => d.date > addDays(end, -7));
  const usual = complete.filter((d) => d.date <= addDays(end, -7) && d.date > addDays(end, -35)).map((d) => d.value);
  const floor = meter.utility === 'electricity' ? 5 : 0.3;
  if (lastWeek.length && usual.length >= 14) {
    const typical = median(usual);
    const top = lastWeek.reduce((a, b) => (b.value > a.value ? b : a));
    if (top.value >= typical * 1.4 && top.value - typical >= floor) {
      out.push({
        id: `${meter.number}-high-${top.date}`,
        meter: meter.number,
        kind: 'high-day',
        title: `High ${meter.utility} use at ${meter.label} on ${dayName(top.date)}`,
        detail: `${show(top.value, 2)} ${unit}, ${show(((top.value - typical) / typical) * 100, 0)}% above your usual ${show(typical, 2)} ${unit} a day.`,
        question: `Why was ${meter.utility} use at ${meter.label} so high on ${dayName(top.date)}?`,
      });
    }
  }
  return out;
}

export interface TopUpPlan {
  until: string;
  days: number;
  dailyUse: number;
  unitsNeeded: number;
  unitsLeft: number;
  unitsToBuy: number;
  /** Debt that a top-up clears first. */
  debt: number;
  rate?: number;
  /** Suggested top-up in whole BND, or undefined when USMS sent no prices. */
  amount?: number;
  margin: number;
}

/** How much to top up to last until `until`, at the expected daily use plus a safety margin. */
export function planTopUp(
  meter: Pick<MeterSummary, 'balance' | 'remainingUnits'>,
  days: DayTotal[],
  today: string,
  until: string,
  margin = 0.1,
): TopUpPlan | { error: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || until <= today) return { error: 'Choose a date after today.' };
  const span = Math.round((Date.parse(`${until}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (span > 180) return { error: 'Choose a date within the next 6 months.' };
  const dailyUse = dailyPace(days, today);
  if (dailyUse === undefined) return { error: 'Planning needs at least 3 days of recent readings.' };
  const unitsNeeded = dailyUse * span * (1 + margin);
  const unitsLeft = Math.max(0, meter.remainingUnits ?? 0);
  const unitsToBuy = Math.max(0, unitsNeeded - unitsLeft);
  const debt = Math.max(0, -(meter.balance ?? 0));
  const rate = recentRate(days);
  let amount: number | undefined;
  if (rate !== undefined) {
    const raw = unitsToBuy * rate + debt;
    // USMS's minimum top-up is $2.
    amount = raw <= 0 ? 0 : Math.max(2, Math.ceil(raw));
  }
  return { until, days: span, dailyUse: round(dailyUse), unitsNeeded: round(unitsNeeded), unitsLeft: round(unitsLeft), unitsToBuy: round(unitsToBuy), debt: round(debt, 2), rate, amount, margin };
}

export interface RangeStats {
  from: string;
  to: string;
  daysInRange: number;
  daysWithReadings: number;
  incompleteDays: number;
  total: number;
  average: number;
  cost?: number;
  pricePerUnit?: number;
}

export function rangeStats(days: DayTotal[], from: string, to: string): RangeStats {
  const marked = markPartial(days);
  const inRange = marked.filter((d) => d.date >= from && d.date <= to);
  const costed = inRange.filter((d) => d.cost !== undefined);
  const total = sum(inRange.map((d) => d.value));
  const costedUnits = sum(costed.map((d) => d.value));
  const cost = costed.length ? sum(costed.map((d) => d.cost ?? 0)) : undefined;
  return {
    from,
    to,
    daysInRange: Math.max(0, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1),
    daysWithReadings: inRange.length,
    incompleteDays: inRange.filter((d) => d.partial).length,
    total: round(total),
    average: inRange.length ? round(total / inRange.length) : 0,
    cost: cost === undefined ? undefined : round(cost, 2),
    pricePerUnit: cost !== undefined && costedUnits > 0 ? round(cost / costedUnits, 4) : undefined,
  };
}

// ---------- What the AI sees ----------

/** One meter's figures. `days` rows are [date, use, USMS cost or null, readings that day]. */
export interface PackMeter {
  id: string;
  utility: Utility;
  unit: string;
  balance: number | null;
  remainingUnits: number | null;
  lastReading: string | null;
  daysOfCreditLeft: number | null;
  days: [string, number, number | null, number][];
  averageByHour: (number | null)[];
  last7DaysByHour: { date: string; hours: (number | null)[] }[];
  monthly: MonthTotal[];
  todaySoFar: number | null;
  /** Every complete day hour by hour. Kept out of the prompt; the day_detail tool reads it. */
  hoursByDay?: { date: string; hours: (number | null)[] }[];
  /** The last 7 complete days and the 7 before, already totalled. */
  lastWeek: RangeStats | null;
  weekBefore: RangeStats | null;
}

export interface DataPack {
  today: string;
  currency: 'BND';
  weekend: 'Friday and Sunday';
  homes: { name: string; meters: PackMeter[] }[];
  unusualUsage: { meter: string; title: string; detail: string }[];
}

/** Maps real home and meter names to the stand-ins the AI sees. */
export interface Alias {
  real: string;
  alias: string;
  /** Only for questions: a single word of the name ("rimba"). Replies get the full name back. */
  inbound?: boolean;
  /** Only for replies: the stand-in a home had before its name was shared, so older text still reads right. */
  outbound?: boolean;
}

// Words too common in place names to stand for one home on their own.
const GENERIC = new Set(['kampong', 'home', 'house', 'rumah', 'jalan', 'simpang', 'mukim', 'flat', 'unit', 'block', 'first', 'second', 'main']);
const nameWords = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [];

const LETTERS = 'ABCDEFGHIJKL';

/**
 * Builds the figures sent to the AI. Homes become "Home A", "Home B", unless the household chose to
 * share its home names. Meter numbers, IC numbers and addresses are never included.
 */
export function buildDataPack(
  summary: Summary,
  histories: Record<string, History>,
  today: string,
  { shareNames = false }: { shareNames?: boolean } = {},
): { pack: DataPack; aliases: Alias[]; meterIds: Record<string, string> } {
  const aliases: Alias[] = [];
  const meterIds: Record<string, string> = {};
  const homes: DataPack['homes'] = [];
  const unusualUsage: DataPack['unusualUsage'] = [];
  // Letters follow the order USMS lists the homes, so renaming a home never reshuffles them.
  const byHome = new Map<string, Alias>();
  const letters = new Map<string, string>();
  for (const m of summary.meters) {
    let alias = byHome.get(m.home);
    if (!alias) {
      const letter = LETTERS[homes.length] ?? String(homes.length + 1);
      letters.set(m.home, letter);
      alias = { real: m.label, alias: shareNames ? m.label : `Home ${letter}` };
      byHome.set(m.home, alias);
      aliases.push(alias);
      if (shareNames) aliases.push({ real: m.label, alias: `Home ${letter}`, outbound: true });
      homes.push({ name: alias.alias, meters: [] });
    }
    const home = homes.find((h) => h.name === alias!.alias)!;
    const sameKind = home.meters.filter((x) => x.utility === m.utility).length;
    const id = `${letters.get(m.home)}-${m.utility}${sameKind ? `-${sameKind + 1}` : ''}`;
    meterIds[m.number] = id;
    // Meter ids are meant for the tools, but restore them too if one slips into a reply.
    aliases.push({ real: `${m.label} ${m.utility}${sameKind ? ` ${sameKind + 1}` : ''}`, alias: id });
    const h = histories[m.number];
    const left = h ? daysLeft(m.remainingUnits, h.days) : undefined;
    const end = h?.days.at(-1)?.date;
    home.meters.push({
      id,
      utility: m.utility,
      unit: UNIT[m.utility],
      balance: m.balance ?? null,
      remainingUnits: m.remainingUnits ?? null,
      lastReading: m.lastReadingAt ?? null,
      daysOfCreditLeft: left === undefined ? null : round(left, 1),
      days: (h?.days ?? []).map((d) => [d.date, round(d.value), d.cost === undefined ? null : round(d.cost, 4), d.intervals]),
      averageByHour: (h?.hourProfile ?? []).map((v) => (v === null ? null : round(v))),
      last7DaysByHour: (h?.heat ?? []).map((r) => ({ date: r.date, hours: r.hours.map((v) => (v === null ? null : round(v))) })),
      monthly: (h?.monthly ?? []).map((x) => ({ month: x.month, consumption: round(x.consumption), ...(x.cost === undefined ? {} : { cost: round(x.cost, 2) }) })),
      todaySoFar: h?.today ? round(h.today.value) : null,
      hoursByDay: (h?.hours ?? h?.heat ?? []).map((r) => ({ date: r.date, hours: r.hours.map((v) => (v === null ? null : round(v))) })),
      lastWeek: h && end ? rangeStats(h.days, addDays(end, -6), end) : null,
      weekBefore: h && end ? rangeStats(h.days, addDays(end, -13), addDays(end, -7)) : null,
    });
    if (h) {
      for (const a of detectAnomalies({ number: id, label: alias.alias, utility: m.utility }, h)) {
        unusualUsage.push({ meter: id, title: a.title, detail: a.detail });
      }
    }
  }
  const homeAliases = [...byHome.values()];
  for (const home of homeAliases) {
    for (const word of new Set(nameWords(home.real))) {
      if (!GENERIC.has(word) && !homeAliases.some((other) => other !== home && nameWords(other.real).includes(word))) {
        aliases.push({ real: word, alias: home.alias, inbound: true });
      }
    }
  }
  return { pack: { today, currency: 'BND', weekend: 'Friday and Sunday', homes, unusualUsage }, aliases, meterIds };
}

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' });
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const daysApart = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
const clock = (h: number) => `${String(h % 24).padStart(2, '0')}:00`;

/**
 * One day for one meter against a usual day, for the day_detail tool: the same weekday within 8 weeks (or
 * the days around it), its rank, the days either side and, where the meter reports through the day, which
 * hours made the difference and what that cost.
 */
export function dayDetail(meter: PackMeter, date: string) {
  const days = markPartial(packDays(meter));
  const day = days.find((d) => d.date === date);
  if (!day) {
    return { error: days.length ? `No readings for ${date}. This meter has days from ${days[0].date} to ${days.at(-1)!.date}.` : 'This meter has no complete days yet.' };
  }
  const name = WEEKDAY.format(new Date(`${date}T00:00:00Z`));
  const others = days.filter((d) => d.date !== date && !d.partial);
  const near = others.filter((d) => daysApart(d.date, date) <= 15);
  const same = others.filter((d) => weekday(d.date) === weekday(date) && daysApart(d.date, date) <= 56);
  const bySame = same.length >= 2;
  const usual = median((bySame ? same : near).map((d) => d.value));
  const window = [...near, day].sort((a, b) => b.value - a.value);
  const price = day.cost !== undefined && day.value > 0 ? day.cost / day.value : recentRate(packDays(meter), 30);
  const neighbour = (offset: number) => {
    const d = days.find((x) => x.date === addDays(date, offset));
    return d ? { date: d.date, use: round(d.value, 2) } : null;
  };

  let hourly: Record<string, unknown>;
  const row = meter.hoursByDay?.find((r) => r.date === date);
  if (!row) hourly = { note: 'No hour-by-hour readings for this day.' };
  else if (row.hours.filter((v) => v !== null && v > 0).length < 6) hourly = { note: 'This meter reports about once a day, so there is no hour-by-hour detail.' };
  else {
    const complete = new Set(others.map((d) => d.date));
    const peers = (meter.hoursByDay ?? []).filter((r) => complete.has(r.date));
    const samePeers = peers.filter((r) => weekday(r.date) === weekday(date) && daysApart(r.date, date) <= 56);
    const basis = samePeers.length >= 2 ? samePeers : peers.filter((r) => daysApart(r.date, date) <= 15);
    const usualHours = Array.from({ length: 24 }, (_, h) => {
      const values = basis.map((r) => r.hours[h]).filter((v): v is number => v !== null);
      return values.length ? median(values) : null;
    });
    const diffs = row.hours.map((v, h) => (v === null || usualHours[h] === null ? 0 : v - usualHours[h]!));
    // The four hours that moved most in the same direction as the day as a whole.
    const direction = day.value >= usual ? 1 : -1;
    let best = { start: 0, total: -Infinity };
    for (let start = 0; start <= 20; start++) {
      const total = direction * sum(diffs.slice(start, start + 4));
      if (total > best.total) best = { start, total };
    }
    const change = direction * best.total;
    hourly = {
      comparedWith: samePeers.length >= 2 ? `each hour's median over ${samePeers.length} other ${name}s` : "each hour's median over the days around it",
      biggestChange: {
        from: clock(best.start),
        to: clock(best.start + 4),
        use: round(sum(row.hours.slice(best.start, best.start + 4).map((v) => v ?? 0)), 2),
        usual: round(sum(usualHours.slice(best.start, best.start + 4).map((v) => v ?? 0)), 2),
        difference: round(change, 2),
        ...(price === undefined ? {} : { costDifference: round(change * price, 2) }),
      },
      restOfDayDifference: round(sum(diffs) - change, 2),
      hours: row.hours.map((v, h) => ({ hour: clock(h), use: v === null ? null : round(v, 2), usual: usualHours[h] === null ? null : round(usualHours[h]!, 2) })),
    };
  }

  return {
    meter: meter.id,
    unit: meter.unit,
    date,
    weekday: name,
    weekend: isWeekend(date),
    use: round(day.value, 2),
    cost: day.cost ?? null,
    pricePerUnit: price === undefined ? null : round(price, 4),
    readings: day.intervals,
    incomplete: day.partial,
    usual: {
      basis: bySame ? `median of ${same.length} other ${name}s within 8 weeks` : 'median of the days within 15 days',
      use: round(usual, 2),
      difference: round(day.value - usual, 2),
      percent: usual > 0 ? round(((day.value - usual) / usual) * 100, 0) : null,
      ...(price === undefined ? {} : { costDifference: round((day.value - usual) * price, 2) }),
    },
    averageOfDaysAround: near.length ? round(sum(near.map((d) => d.value)) / near.length, 2) : null,
    rank: { position: window.indexOf(day) + 1, of: window.length, meaning: '1 is the highest day within 15 days either side' },
    dayBefore: neighbour(-1),
    dayAfter: neighbour(1),
    hourly,
  };
}

/** Turns a pack meter back into the day totals the calculators use. */
export function packDays(meter: PackMeter): DayTotal[] {
  return meter.days.map(([date, value, cost, intervals]) => ({ date, value, intervals, ...(cost === null ? {} : { cost }) }));
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Replaces every name in one pass, longest first, so a replacement is never matched again. */
function swap(text: string, pairs: [from: string, to: string][], flags: string) {
  if (!pairs.length) return text;
  const sorted = [...pairs].sort((a, b) => b[0].length - a[0].length);
  const lookup = new Map(sorted.map(([from, to]) => [flags.includes('i') ? from.toLowerCase() : from, to]));
  const pattern = new RegExp(`(?<![\\w])(${sorted.map(([from]) => escape(from)).join('|')})(?![\\w])`, flags);
  return text.replace(pattern, (m) => lookup.get(flags.includes('i') ? m.toLowerCase() : m) ?? m);
}

/** Replaces real home names with their stand-ins before text goes to the AI. */
export function toAliases(text: string, aliases: Alias[]) {
  return swap(text, aliases.filter((a) => !a.outbound).map((a) => [a.real, a.alias]), 'gi');
}

/** Restores real home and meter names in the AI's reply. */
export function fromAliases(text: string, aliases: Alias[]) {
  return swap(text, aliases.filter((a) => !a.inbound).map((a) => [a.alias, a.real]), 'g');
}

/**
 * The figures as one long CSV, for code the model runs in a provider's sandbox: one row per meter
 * and period. kind is day, hour (last 7 days), month or hour_of_day_average. Same stand-in names as the pack.
 */
export function packCsv(pack: DataPack) {
  const rows: unknown[][] = [['meter', 'home', 'utility', 'unit', 'kind', 'period', 'use', 'cost', 'readings']];
  const hh = (h: number) => String(h).padStart(2, '0');
  for (const home of pack.homes) {
    for (const m of home.meters) {
      const base = [m.id, home.name, m.utility, m.unit];
      for (const [date, use, cost, readings] of m.days) rows.push([...base, 'day', date, use, cost, readings]);
      for (const d of m.hoursByDay ?? m.last7DaysByHour) d.hours.forEach((use, h) => rows.push([...base, 'hour', `${d.date}T${hh(h)}:00`, use, null, null]));
      for (const x of m.monthly) rows.push([...base, 'month', x.month, x.consumption, x.cost ?? null, null]);
      m.averageByHour.forEach((use, h) => rows.push([...base, 'hour_of_day_average', hh(h), use, null, null]));
    }
  }
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `${rows.map((r) => r.map(cell).join(',')).join('\n')}\n`;
}

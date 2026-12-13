import { planTopUp, type Anomaly, type DataPack, type PackMeter } from '../shared/insights';
import { busiestWindow, isWeekend } from '../shared/stats';
import { addDays, monthStart } from '../shared/time';
import type { DayTotal } from '../shared/types';
import { SUGGESTIONS } from './Assistant';
import { hourSpan, longDay, money, num, quantity, UTILITY } from './format';

// Wattson in the demo: sample answers worked out from the example figures, so the demo never calls an AI
// and its answers always match the dashboard. Text uses the pack's stand-in names; the caller restores real ones.

type Found = { home: string; meter: PackMeter };

const meters = (pack: DataPack): Found[] => pack.homes.flatMap((h) => h.meters.map((meter) => ({ home: h.name, meter })));
const name = (m: PackMeter) => UTILITY[m.utility].name.toLowerCase();
const dayTotals = (m: PackMeter): DayTotal[] => m.days.map(([date, value, cost, intervals]) => ({ date, value, ...(cost === null ? {} : { cost }), intervals }));
const sumOf = (xs: (number | null)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);

function change(m: PackMeter) {
  if (!m.lastWeek || !m.weekBefore?.total) return undefined;
  return Math.round(((m.lastWeek.total - m.weekBefore.total) / m.weekBefore.total) * 100);
}
const changeWords = (pct: number) => (Math.abs(pct) < 3 ? 'about the same as the week before' : `${Math.abs(pct)}% ${pct > 0 ? 'higher' : 'lower'} than the week before`);

/** The sample "Today's summary". */
export function demoSummaryText(pack: DataPack) {
  return pack.homes
    .map((h) => {
      const sentences: string[] = [];
      for (const m of h.meters) {
        const pct = change(m);
        if (m.balance !== null && m.balance < 0) {
          sentences.push(`${UTILITY[m.utility].name} is ${money(-m.balance)} in debit, so top it up soon.`);
          if (m.utility === 'water') sentences.push('If it stays in debit for 48 hours, USMS takes it from your electricity credit.');
        } else if (m.daysOfCreditLeft !== null) {
          sentences.push(`${UTILITY[m.utility].name} has about ${Math.round(m.daysOfCreditLeft)} days of credit left${pct === undefined ? '' : `, and last week's use was ${changeWords(pct)}`}.`);
        }
      }
      const ids = new Set(h.meters.map((m) => m.id));
      for (const a of pack.unusualUsage.filter((u) => ids.has(u.meter))) sentences.push(`Worth a look: ${a.title.charAt(0).toLowerCase()}${a.title.slice(1)}.`);
      return `${h.name}: ${sentences.join(' ')}`;
    })
    .join('\n\n');
}

function weekCompare(pack: DataPack) {
  const lines = meters(pack).flatMap(({ home, meter: m }) => {
    const pct = change(m);
    if (!m.lastWeek || pct === undefined) return [];
    const cost = m.lastWeek.cost === undefined ? '' : `, costing ${money(m.lastWeek.cost)}`;
    return [`- ${home} ${name(m)}: ${quantity(m.lastWeek.total, m.unit)} over the last 7 days${cost}, ${changeWords(pct)} (${quantity(m.weekBefore!.total, m.unit)}).`];
  });
  return ['Here are the last 7 days against the 7 before:', '', ...lines, '', 'The Usage screen shows the same comparison day by day.'].join('\n');
}

function busiestHours(pack: DataPack) {
  const out: string[] = [];
  for (const { home, meter: m } of meters(pack).filter((x) => x.meter.utility === 'electricity')) {
    const profile = m.averageByHour;
    const day = sumOf(profile);
    if (!day) continue;
    const peak = busiestWindow(profile, 4);
    const quiet = profile.reduce<number>((best, v, h) => ((v ?? Infinity) < (profile[best] ?? Infinity) ? h : best), 0);
    const recent = dayTotals(m).slice(-28);
    const avg = (xs: DayTotal[]) => (xs.length ? sumOf(xs.map((d) => d.value)) / xs.length : 0);
    const weekend = avg(recent.filter((d) => isWeekend(d.date)));
    const weekday = avg(recent.filter((d) => !isWeekend(d.date)));
    const lift = weekday ? Math.round(((weekend - weekday) / weekday) * 100) : 0;
    out.push(
      `${home}: your busiest stretch is ${hourSpan(peak.start, peak.start + 4)}, which takes about ${Math.round((peak.total / day) * 100)}% of a day's electricity. ` +
        `The quietest hour is around ${hourSpan(quiet, quiet + 1)}, at ${quantity(profile[quiet] ?? 0, 'kWh')}, which is roughly what stays on all the time, like the fridge and anything on standby.` +
        (Math.abs(lift) >= 3 ? ` Fridays and Sundays use about ${Math.abs(lift)}% ${lift > 0 ? 'more' : 'less'} than weekdays.` : ''),
    );
  }
  return [...out, '', 'These are averages over the last 30 days; the Usage screen shows them hour by hour.'].join('\n\n').replace(/\n{3,}/g, '\n\n');
}

function topUpToNextMonth(pack: DataPack) {
  const until = addDays(monthStart(pack.today, 2), -1);
  const lines = meters(pack).flatMap(({ home, meter: m }) => {
    const plan = planTopUp({ balance: m.balance ?? undefined, remainingUnits: m.remainingUnits ?? undefined }, dayTotals(m), pack.today, until);
    if ('error' in plan || plan.amount === undefined) return [];
    const debt = plan.debt > 0 ? `, which first clears the ${money(plan.debt)} in debit` : '';
    return [
      plan.amount === 0
        ? `- ${home} ${name(m)}: no top-up needed. You have enough credit at about ${quantity(plan.dailyUse, m.unit)} a day.`
        : `- ${home} ${name(m)}: about $${plan.amount}${debt}, for ${quantity(plan.unitsToBuy, m.unit)} at about ${quantity(plan.dailyUse, m.unit)} a day.`,
    ];
  });
  return [`To last until ${longDay(until)}, with a 10% margin:`, '', ...lines, '', 'Top up for a month on the dashboard works this out for any meter.'].join('\n');
}

function unusual(pack: DataPack, anomalies: Anomaly[]) {
  const lines: string[] = [];
  for (const { home, meter: m } of meters(pack)) {
    if (m.balance !== null && m.balance < 0)
      lines.push(`- ${home} ${name(m)} is ${money(-m.balance)} in debit.${m.utility === 'water' ? ' If it stays in debit for 48 hours, USMS takes it from your electricity credit.' : ''}`);
    else if (m.daysOfCreditLeft !== null && m.daysOfCreditLeft < 5) lines.push(`- ${home} ${name(m)} has about ${num(m.daysOfCreditLeft, 1)} days of credit left.`);
  }
  for (const a of pack.unusualUsage) lines.push(`- ${a.title}. ${a.detail}`);
  if (!lines.length && !anomalies.length) return 'Nothing stands out. Use over the last week is in line with the weeks before, and every meter has more than 5 days of credit.';
  return ['A few things stand out:', '', ...lines].join('\n');
}

const FOLLOW_UP: Record<Anomaly['kind'], string> = {
  'water-leak': 'A quick check: turn off every tap and look at the water meter. If it’s still moving, water is escaping somewhere.',
  'always-on-rise': 'Common causes are a fridge or freezer working harder, a water heater left on, or something new running on standby.',
  'high-day': 'The hour-by-hour view on the Usage screen shows when the extra went in.',
};

/** A sample answer for one of the suggested questions or a notification's question, or undefined if there isn't one. */
export function demoReply(question: string, pack: DataPack, anomalies: Anomaly[]): string | undefined {
  const [compare, hours, topUp, odd] = SUGGESTIONS;
  if (question === compare) return weekCompare(pack);
  if (question === hours) return busiestHours(pack);
  if (question === topUp) return topUpToNextMonth(pack);
  if (question === odd) return unusual(pack, anomalies);
  const a = anomalies.find((x) => x.question === question);
  return a && `${a.detail}\n\n${FOLLOW_UP[a.kind]}`;
}

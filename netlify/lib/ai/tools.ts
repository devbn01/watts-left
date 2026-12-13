import { dayDetail, packDays, planTopUp, rangeStats, type DataPack } from '../../../shared/insights';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Calculators the model calls instead of doing arithmetic. Shared by both providers. */
export const TOOL_DEFS = [
  {
    name: 'usage_total',
    description:
      'Total use, average use per day and the cost USMS charged for one meter between two dates, inclusive. Also reports how many days have readings and how many of those are incomplete.',
    parameters: {
      type: 'object' as const,
      properties: {
        meter: { type: 'string', description: 'Meter id from the data, for example "A-electricity".' },
        from: { type: 'string', description: 'First day, YYYY-MM-DD.' },
        to: { type: 'string', description: 'Last day, YYYY-MM-DD.' },
      },
      required: ['meter', 'from', 'to'],
      additionalProperties: false,
    },
  },
  {
    name: 'day_detail',
    description:
      'One day for one meter compared with a usual day: the median of the same weekday within 8 weeks (or of the days around it), the cost of the difference, its rank among the days around it, and the days either side. For meters that report through the day it also gives each hour against the usual for that hour, and the 4-hour stretch that differed most. Call it for any question about a particular day.',
    parameters: {
      type: 'object' as const,
      properties: {
        meter: { type: 'string', description: 'Meter id from the data, for example "A-electricity".' },
        date: { type: 'string', description: 'The day, YYYY-MM-DD.' },
      },
      required: ['meter', 'date'],
      additionalProperties: false,
    },
  },
  {
    name: 'plan_top_up',
    description:
      "How much credit to buy so a meter lasts until a date, at expected daily use (half the last 7 days' average, half this month's so far) plus a 10% margin, priced at what USMS charged recently. Includes any debt the top-up clears first.",
    parameters: {
      type: 'object' as const,
      properties: {
        meter: { type: 'string', description: 'Meter id from the data, for example "A-electricity".' },
        until: { type: 'string', description: 'The date the credit should last until, YYYY-MM-DD.' },
      },
      required: ['meter', 'until'],
      additionalProperties: false,
    },
  },
];

const STATUS: Record<string, string> = {
  usage_total: 'Adding up your usage…',
  day_detail: 'Looking at that day…',
  plan_top_up: 'Working out a top-up…',
};

export interface ToolResult {
  output: string;
  isError: boolean;
  status: string;
}

const fail = (message: string, name: string): ToolResult => ({ output: JSON.stringify({ error: message }), isError: true, status: STATUS[name] ?? 'Checking…' });

/** Runs one calculator. The input is untrusted model output, so every field is checked first. */
export function runTool(pack: DataPack, name: string, input: unknown): ToolResult {
  const args = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const meter = pack.homes.flatMap((h) => h.meters).find((m) => m.id === args.meter);
  if (!(name in STATUS)) return fail(`Unknown tool ${name}.`, name);
  if (!meter) return fail(`No meter with id ${String(args.meter)}. Use an id from the data.`, name);
  const days = packDays(meter);

  if (name === 'usage_total') {
    if (typeof args.from !== 'string' || typeof args.to !== 'string' || !DATE.test(args.from) || !DATE.test(args.to) || args.from > args.to) {
      return fail('from and to must be YYYY-MM-DD dates, with from on or before to.', name);
    }
    return { output: JSON.stringify({ meter: meter.id, unit: meter.unit, ...rangeStats(days, args.from, args.to) }), isError: false, status: STATUS[name] };
  }

  if (name === 'day_detail') {
    if (typeof args.date !== 'string' || !DATE.test(args.date)) return fail('date must be a YYYY-MM-DD date.', name);
    const detail = dayDetail(meter, args.date);
    if ('error' in detail) return fail(String(detail.error), name);
    return { output: JSON.stringify(detail), isError: false, status: STATUS[name] };
  }

  if (typeof args.until !== 'string' || !DATE.test(args.until)) return fail('until must be a YYYY-MM-DD date.', name);
  const plan = planTopUp({ balance: meter.balance ?? undefined, remainingUnits: meter.remainingUnits ?? undefined }, days, pack.today, args.until);
  if ('error' in plan) return fail(plan.error, name);
  return { output: JSON.stringify({ meter: meter.id, unit: meter.unit, currency: 'BND', ...plan }), isError: false, status: STATUS[name] };
}

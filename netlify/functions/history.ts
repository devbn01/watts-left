import type { Config } from '@netlify/functions';
import type { History } from '../../shared/types';
import { addDays, bruneiToday, monthStart } from '../../shared/time';
import { aggregateIntervals } from '../lib/aggregate';
import { assertSameOrigin, client, failure, json, readSession } from '../lib/http';
import { isGlobalError, UsmsError } from '../lib/usms';

// POST so the meter number stays out of URLs and logs.
export default async (req: Request) => {
  try {
    if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    assertSameOrigin(req);
    const session = await readSession(req);
    const body = (await req.json().catch(() => null)) as { meter?: unknown } | null;
    // Only meters from the signed-in account's hierarchy can be read.
    const meter = session.meters.find((m) => m.number === body?.meter);
    if (!meter) throw new UsmsError('That meter is not on your account.', 404);

    const api = client(session.deviceId);
    await api.checkSession(session);
    const today = bruneiToday();
    const start = addDays(today, -61);
    // Two one-month windows of raw readings: the app never asks USMS for more than about a month at once.
    const askRecent = () => api.consumption(meter.number, addDays(today, -30), today);
    const askOlder = () => api.consumption(meter.number, start, addDays(today, -31));
    const [firstRecent, firstOlder, monthly] = await Promise.allSettled([askRecent(), askOlder(), api.monthly(meter.number, monthStart(today, -5), today)]);
    const [recent, older] = await Promise.all([retryEmpty(firstRecent, askRecent), retryEmpty(firstOlder, askOlder)]);
    for (const r of [recent, older, monthly]) if (r.status === 'rejected' && isGlobalError(r.reason)) throw r.reason;

    const warnings: string[] = [];
    if (recent.status === 'rejected') warnings.push('Recent readings are unavailable right now. Try refreshing later.');
    if (older.status === 'rejected') warnings.push('Readings from more than a month ago are unavailable, so period comparisons are hidden.');
    if (monthly.status === 'rejected') warnings.push('Monthly totals are unavailable right now.');
    const rows = [...(recent.status === 'fulfilled' ? recent.value : []), ...(older.status === 'fulfilled' ? older.value : [])];

    const history: History = {
      meter: meter.number,
      utility: meter.utility,
      ...aggregateIntervals(rows, meter.utility, start, today),
      monthly: monthly.status === 'fulfilled' ? monthly.value : [],
      warnings,
    };
    return json(history);
  } catch (e) {
    return failure(e);
  }
};

/** USMS sometimes answers with an empty list and has the readings moments later, so an empty window is asked for once more. */
async function retryEmpty(first: PromiseSettledResult<unknown[]>, ask: () => Promise<unknown[]>): Promise<PromiseSettledResult<unknown[]>> {
  if (first.status === 'rejected' || first.value.length) return first;
  await new Promise((done) => setTimeout(done, 1000));
  const [again] = await Promise.allSettled([ask()]);
  return again;
}

// One request per meter on each load, for up to 12 meters.
export const config: Config = { path: '/api/history', rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] } };

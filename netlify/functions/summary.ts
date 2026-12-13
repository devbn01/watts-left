import type { Config } from '@netlify/functions';
import type { MeterSummary, Summary } from '../../shared/types';
import { readNicknames } from '../lib/homes';
import { client, failure, json, readSession } from '../lib/http';
import { isGlobalError } from '../lib/usms';

export default async (req: Request) => {
  try {
    const session = await readSession(req);
    const api = client(session.deviceId);
    await api.checkSession(session);
    const [details, nicknames] = await Promise.all([Promise.allSettled(session.meters.map((m) => api.meterDetails(m.number))), readNicknames(session)]);
    const global = details.find((d) => d.status === 'rejected' && isGlobalError(d.reason));
    if (global?.status === 'rejected') throw global.reason;
    const meters: MeterSummary[] = session.meters.map(({ label: home, ...m }, i) => {
      const d = details[i];
      const named = { ...m, home, label: nicknames[home] ?? home };
      return d.status === 'fulfilled' ? { ...named, ...d.value } : { ...named, error: 'Balance and remaining units are unavailable right now.' };
    });
    const summary: Summary = {
      source: 'live',
      updatedAt: new Date().toISOString(),
      meters,
      warnings: meters.length ? [] : ['USMS returned no water or electricity meters for this account.'],
    };
    return json(summary);
  } catch (e) {
    return failure(e);
  }
};

export const config: Config = { path: '/api/summary', rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] } };

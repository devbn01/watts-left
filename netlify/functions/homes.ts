import type { Config } from '@netlify/functions';
import { cleanNicknames, saveNicknames } from '../lib/homes';
import { assertSameOrigin, failure, json, readSession } from '../lib/http';

/** Saves the household's names for its homes. The whole set is replaced each time. */
export default async (req: Request) => {
  try {
    if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    assertSameOrigin(req);
    const session = await readSession(req);
    const body = (await req.json().catch(() => null)) as { nicknames?: unknown } | null;
    const nicknames = cleanNicknames(body?.nicknames, [...new Set(session.meters.map((m) => m.label))]);
    await saveNicknames(session, nicknames);
    return json({ nicknames });
  } catch (e) {
    return failure(e);
  }
};

export const config: Config = { path: '/api/homes', rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] } };

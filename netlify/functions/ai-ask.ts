import type { Config } from '@netlify/functions';
import { resolveAi } from '../lib/ai/config';
import { useAllowance } from '../lib/ai/quota';
import { runAi } from '../lib/ai/run';
import { eventStream } from '../lib/ai/stream';
import { parseTurns, sanitizePack } from '../lib/ai/validate';
import { sha256Hex } from '../lib/crypto';
import { assertSameOrigin, failure, json, readSession } from '../lib/http';

export default async (req: Request) => {
  try {
    if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    assertSameOrigin(req);
    const session = await readSession(req);
    const config = await resolveAi(req, session);
    const body = (await req.json().catch(() => null)) as { pack?: unknown; turns?: unknown } | null;
    const pack = sanitizePack(body?.pack);
    const turns = parseTurns(body?.turns);
    await useAllowance(await sha256Hex(session.selfcareId), 'ask', config.source);
    return eventStream(async (send) => {
      send({ t: 'meta', at: new Date().toISOString(), cached: false, model: config.model });
      await runAi({ config, pack, turns, tools: true, charts: true, maxTokens: 8000, send, signal: req.signal });
    });
  } catch (e) {
    return failure(e);
  }
};

export const config: Config = {
  path: '/api/ai/ask',
  rateLimit: { windowLimit: 15, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

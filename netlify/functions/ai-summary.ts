import type { Config } from '@netlify/functions';
import { resolveAi } from '../lib/ai/config';
import { SUMMARY_REQUEST } from '../lib/ai/prompt';
import { cachedSummary, saveSummary, useAllowance } from '../lib/ai/quota';
import { runAi } from '../lib/ai/run';
import { eventStream } from '../lib/ai/stream';
import { sanitizePack } from '../lib/ai/validate';
import { sha256Hex } from '../lib/crypto';
import { assertSameOrigin, failure, json, readSession } from '../lib/http';

// One summary per account per day, reused until the person asks for a rewrite.
export default async (req: Request) => {
  try {
    if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    assertSameOrigin(req);
    const session = await readSession(req);
    const config = await resolveAi(req, session);
    const body = (await req.json().catch(() => null)) as { pack?: unknown; rewrite?: unknown } | null;
    const pack = sanitizePack(body?.pack);
    const owner = await sha256Hex(session.selfcareId);
    const key = `summary/${owner}/${pack.today}/${config.provider}/${config.model}`;

    if (body?.rewrite !== true) {
      const hit = await cachedSummary(key);
      if (hit) {
        return eventStream(async (send) => {
          send({ t: 'meta', at: hit.at, cached: true, model: hit.model });
          send({ t: 'text', v: hit.text });
        });
      }
    }
    await useAllowance(owner, 'summary', config.source);
    return eventStream(async (send) => {
      const at = new Date().toISOString();
      send({ t: 'meta', at, cached: false, model: config.model });
      const text = await runAi({ config, pack, turns: [{ role: 'user', text: SUMMARY_REQUEST }], tools: false, charts: false, maxTokens: 4000, send, signal: req.signal });
      if (text.trim()) await saveSummary(key, { text, at, model: config.model });
    });
  } catch (e) {
    return failure(e);
  }
};

export const config: Config = {
  path: '/api/ai/summary',
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

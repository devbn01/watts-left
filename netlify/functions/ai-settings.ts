import type { Config } from '@netlify/functions';
import { PROVIDER_NAME } from '../../shared/ai-models';
import { checkKeyFormat, checkModel, clearedCookie, isProvider, readSaved, savedCookie, serverDefault } from '../lib/ai/config';
import { aiErrorMessage } from '../lib/ai/stream';
import { assertSameOrigin, failure, json, readSession } from '../lib/http';
import { UsmsError, type Session } from '../lib/usms';

/** What the Settings panel shows. The key itself never leaves the server; only its last 4 characters do. */
async function describe(req: Request, session: Session, saved?: Awaited<ReturnType<typeof readSaved>> | null) {
  const own = saved === undefined ? await readSaved(req, session) : saved;
  const server = serverDefault();
  return {
    own: own ? { provider: own.provider, model: own.model, keyHint: own.apiKey.slice(-4) } : null,
    server: server ? { provider: server.provider, model: server.model } : null,
    active: own ? 'own' : server ? 'server' : null,
  };
}

export default async (req: Request) => {
  try {
    const session = await readSession(req);
    if (req.method === 'GET') return json(await describe(req, session));
    assertSameOrigin(req);

    if (req.method === 'DELETE') {
      return json(await describe(req, session, null), 200, { 'Set-Cookie': clearedCookie() });
    }
    if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

    const body = (await req.json().catch(() => null)) as { provider?: unknown; apiKey?: unknown; model?: unknown } | null;
    if (!isProvider(body?.provider)) throw new UsmsError('Choose Anthropic, OpenAI or OpenRouter.', 400);
    const provider = body.provider;
    const model = typeof body.model === 'string' ? body.model.trim() : '';
    if (!model) throw new UsmsError('Choose a model.', 400);
    const existing = await readSaved(req, session);
    // A blank key keeps the saved one, as long as it is for the same provider.
    const apiKey = typeof body.apiKey === 'string' && body.apiKey.trim() ? body.apiKey.trim() : existing?.provider === provider ? existing.apiKey : '';
    if (!apiKey) throw new UsmsError(`Paste your ${PROVIDER_NAME[provider]} API key.`, 400);
    checkKeyFormat(provider, apiKey);
    try {
      await checkModel(provider, apiKey, model);
    } catch (e) {
      throw e instanceof UsmsError ? e : new UsmsError(aiErrorMessage(e), 400);
    }
    const saved = { provider, apiKey, model, owner: session.selfcareId, expires: 0 };
    return json(await describe(req, session, saved), 200, { 'Set-Cookie': await savedCookie({ provider, apiKey, model, owner: session.selfcareId }) });
  } catch (e) {
    return failure(e);
  }
};

export const config: Config = {
  path: '/api/ai/settings',
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

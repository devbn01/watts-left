import type { Config } from '@netlify/functions';
import { PROVIDER_NAME } from '../../shared/ai-models';
import { checkKeyFormat, isProvider, listModels, readSaved } from '../lib/ai/config';
import { aiErrorMessage } from '../lib/ai/stream';
import { assertSameOrigin, failure, json, readSession } from '../lib/http';
import { UsmsError } from '../lib/usms';

// Checks a key and lists the models it can use, before anything is saved.
export default async (req: Request) => {
  try {
    if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    assertSameOrigin(req);
    const session = await readSession(req);
    const body = (await req.json().catch(() => null)) as { provider?: unknown; apiKey?: unknown } | null;
    if (!isProvider(body?.provider)) throw new UsmsError('Choose Anthropic, OpenAI or OpenRouter.', 400);
    const provider = body.provider;
    const saved = await readSaved(req, session);
    const apiKey = typeof body.apiKey === 'string' && body.apiKey.trim() ? body.apiKey.trim() : saved?.provider === provider ? saved.apiKey : '';
    if (!apiKey) throw new UsmsError(`Paste your ${PROVIDER_NAME[provider]} API key first.`, 400);
    checkKeyFormat(provider, apiKey);
    try {
      return json(await listModels(provider, apiKey));
    } catch (e) {
      throw new UsmsError(aiErrorMessage(e), 400);
    }
  } catch (e) {
    return failure(e);
  }
};

export const config: Config = {
  path: '/api/ai/models',
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

import type { Config } from '@netlify/functions';
import { serverDefault } from '../lib/ai/config';
import { json, settings } from '../lib/http';
import { checkUsmsConnection } from '../lib/usms';

// Reports whether the app is configured and USMS is reachable. Sends no identity upstream.
export default async () => {
  const { key, secret } = settings();
  return json({
    configured: new TextEncoder().encode(key).length === 32 && /^[0-9a-f]{64}$/i.test(secret),
    // Which provider the site's own key uses, if any. People can still add their own key in Settings.
    siteAiProvider: serverDefault()?.provider ?? null,
    usms: await checkUsmsConnection(),
  });
};

export const config: Config = { path: '/api/health', rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] } };

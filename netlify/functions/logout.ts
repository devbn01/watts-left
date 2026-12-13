import type { Config } from '@netlify/functions';
import { assertSameOrigin, failure, json, sessionCookie } from '../lib/http';

// Forgets this browser's session. It does not sign out of USMS itself.
export default async (req: Request) => {
  try {
    if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    assertSameOrigin(req);
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', true) });
  } catch (e) {
    return failure(e);
  }
};

export const config: Config = { path: '/api/logout' };

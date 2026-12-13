import type { Config } from '@netlify/functions';
import { assertConfigured, assertSameOrigin, client, failure, json, newDeviceId, SESSION_HOURS, sessionCookie, settings } from '../lib/http';
import { sealSession, UsmsError, type Session } from '../lib/usms';

export default async (req: Request) => {
  try {
    if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    assertSameOrigin(req);
    assertConfigured();
    const body = (await req.json().catch(() => null)) as { ic?: unknown; password?: unknown } | null;
    const ic = typeof body?.ic === 'string' ? body.ic.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!ic || !password || ic.length > 40 || password.length > 128) throw new UsmsError('Enter your IC number and password.', 400);
    const { secret } = settings();

    const deviceId = newDeviceId();
    const { warnings, ...result } = await client(deviceId).login(ic, password);
    const session: Session = { ...result, deviceId, expires: Date.now() + SESSION_HOURS * 3_600_000 };
    let sealed = await sealSession(session, secret);
    // Browsers drop cookies over about 4 KB. Without the addresses everything but the Homes page details still works.
    if (sealed.length > 3800) sealed = await sealSession({ ...session, meters: session.meters.map(({ place: _place, ...m }) => m) }, secret);
    return json({ ok: true, meters: result.meters.length, warnings }, 200, { 'Set-Cookie': sessionCookie(sealed) });
  } catch (e) {
    return failure(e);
  }
};

// Open to any USMS account, so sign-ins are limited per visitor: it slows guessing, and USMS locks an account after 5 wrong passwords.
export const config: Config = { path: '/api/login', rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ['ip', 'domain'] } };

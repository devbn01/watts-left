import { readCookie } from './crypto';
import { openSession, UsmsClient, UsmsError } from './usms';

const COOKIE = '__Host-ul-session';
export const SESSION_HOURS = 8;

export function settings() {
  return {
    key: process.env.USMS_AES_KEY ?? '',
    secret: process.env.SESSION_SECRET ?? '',
  };
}

/** Fails before contacting USMS, so a login is never made that the app can't keep. */
export function assertConfigured() {
  const { key, secret } = settings();
  if (new TextEncoder().encode(key).length !== 32 || !/^[0-9a-f]{64}$/i.test(secret)) {
    throw new UsmsError('This app is missing its USMS_AES_KEY or SESSION_SECRET setting.', 503);
  }
}

export function client(deviceId: string) {
  return new UsmsClient(settings().key, deviceId);
}

export function newDeviceId() {
  return [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** State-changing requests must come from this site's own pages. */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get('origin');
  if (!origin || origin !== new URL(req.url).origin || req.headers.get('sec-fetch-site') === 'cross-site') {
    throw new UsmsError('This request must come from the dashboard.', 403);
  }
}

export async function readSession(req: Request) {
  const value = readCookie(req, COOKIE);
  if (!value) throw new UsmsError('Connect your USMS account to see your usage.', 401);
  return openSession(value, settings().secret);
}

export function sessionCookie(value: string, clear = false) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${clear ? 0 : SESSION_HOURS * 3600}`;
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store, max-age=0', Vary: 'Cookie', ...headers } });
}

export function failure(e: unknown) {
  if (e instanceof UsmsError) return json({ error: e.message }, e.status);
  console.error('Unexpected error', e instanceof Error ? e.message : 'unknown');
  return json({ error: 'Something went wrong. Please try again.' }, 500);
}

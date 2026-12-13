import type { MeterPlace, MonthTotal, Utility } from '../../shared/types';
import { numeric } from '../../shared/time';
import { b64, openJson, sealJson, SecretError } from './crypto';

// Ported from Utility Lens (Sites edition). The request sequence follows docs/usms-api-map.md.
const BASE = 'https://www.usms.com.bn/SmartMeterMobileApi/api/';
const APP_VERSION = '2.8';
const SESSION_CONTEXT = 'utility-lens-netlify-v1';
const encoder = new TextEncoder();

export interface SessionMeter {
  number: string;
  utility: Utility;
  /** The USMS name for the property: kampong, address or account name. */
  label: string;
  place?: MeterPlace;
  since?: string;
}

/**
 * Everything the app keeps between requests, sealed in an HttpOnly cookie. Never the password, and no IC
 * numbers.
 * Meter addresses are kept so the household can see them on the Meters screen.
 */
export interface Session {
  selfcareId: string;
  sessionId: string;
  deviceId: string;
  meters: SessionMeter[];
  expires: number;
}

export class UsmsError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
  }
}

const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
/** Trimmed text, cut short so a long address can't push the session cookie past the browser's limit. */
const clip = (v: unknown) => str(v).trim().replace(/\s+/g, ' ').slice(0, 100);
const succeeded = (x: any) => String(x?.Status ?? x?.status ?? '').toLowerCase() === 'success';

/** AES-256-CBC, zero IV, PKCS#7, base64 — what the USMS app sends. The key is 32 UTF-8 bytes, not hex. */
export async function encrypt(value: string, key: string) {
  if (encoder.encode(key).length !== 32) throw new UsmsError('The USMS connection has not been configured.', 503);
  const k = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'AES-CBC' }, false, ['encrypt']);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-CBC', iv: new Uint8Array(16) }, k, encoder.encode(value));
  return b64(new Uint8Array(cipher));
}

export async function sealSession(session: Session, secret: string) {
  try {
    return await sealJson(session, secret, SESSION_CONTEXT);
  } catch (e) {
    if (e instanceof SecretError) throw new UsmsError('The secure session has not been configured.', 503);
    throw e;
  }
}

export async function openSession(cookie: string, secret: string): Promise<Session> {
  try {
    const s = await openJson(cookie, secret, SESSION_CONTEXT);
    if (!s.expires || s.expires < Date.now() || !s.sessionId || !s.selfcareId || !s.deviceId || !Array.isArray(s.meters)) throw new Error();
    return s;
  } catch (e) {
    if (e instanceof SecretError) throw new UsmsError('The secure session has not been configured.', 503);
    throw new UsmsError('Your connection has expired. Please connect USMS again.', 401);
  }
}

/** USMS sends "N" when no update is needed; treat any truthy spelling as a forced update. */
function isForcedUpdate(value: unknown) {
  return value === true || value === 1 || ['true', 'y', 'yes', '1'].includes(String(value).toLowerCase());
}

export function collectMeters(roots: unknown) {
  const meters: SessionMeter[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  function walk(nodes: unknown, depth = 0) {
    if (!Array.isArray(nodes) || depth > 12) return;
    for (const node of nodes) {
      for (const m of Array.isArray(node?.usmsMeters) ? node.usmsMeters : []) {
        const number = str(m.meterNumber);
        if (!number || seen.has(number)) continue;
        seen.add(number);
        const type = str(m.meterType).toUpperCase();
        if (type !== 'WATER' && type !== 'ELECTRICITY') {
          warnings.push('A meter of an unsupported type was left out.');
          continue;
        }
        const place = Object.fromEntries(
          (['address', 'kampong', 'mukim', 'district', 'postCode'] as const).flatMap((k) => (clip(m[k]) ? [[k, clip(m[k])]] : [])),
        ) as MeterPlace;
        meters.push({
          number,
          utility: type.toLowerCase() as Utility,
          label: str(m.kampong) || str(m.address) || str(node.name) || 'Home',
          ...(Object.keys(place).length ? { place } : {}),
          ...(clip(m.activeDate) ? { since: clip(m.activeDate) } : {}),
        });
      }
      walk(node?.childs, depth + 1);
    }
  }
  walk(roots);
  return { meters, warnings };
}

export function normalizeMonthly(rows: unknown): MonthTotal[] {
  const months = new Map<string, MonthTotal>();
  for (const r of Array.isArray(rows) ? rows : []) {
    const month = str(r?.month).slice(0, 7);
    const consumption = numeric(r?.consumption);
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(month) && consumption !== undefined && consumption >= 0) {
      months.set(month, { month, consumption, cost: numeric(r?.monetaryCost) });
    }
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/** Errors that mean the whole request should stop: signed out, or the connector needs updating. */
export function isGlobalError(e: unknown) {
  return e instanceof UsmsError && (e.status === 401 || e.status === 503);
}

// Keeps the global receiver; some runtimes reject an unbound fetch.
const upstreamFetch: typeof fetch = (input, init) => globalThis.fetch(input, init);

export async function checkUsmsConnection() {
  const started = Date.now();
  try {
    // A GET to this POST-only endpoint checks the route without sending any identity.
    const response = await upstreamFetch(`${BASE}IsAlreadyRegister`, { method: 'GET', redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(8000) });
    await response.body?.cancel();
    return { reachable: response.status === 405, status: response.status, elapsedMs: Date.now() - started };
  } catch {
    return { reachable: false, status: null, elapsedMs: Date.now() - started };
  }
}

export class UsmsClient {
  constructor(private key: string, private deviceId: string, private transport: typeof fetch = upstreamFetch) {}

  private async post(endpoint: string, body: unknown, token?: string): Promise<any> {
    let response: Response;
    try {
      response = await this.transport(BASE + endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(token ? { Authorization: `Token ${token}` } : {}) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(9000),
        redirect: 'manual',
        cache: 'no-store',
      });
    } catch {
      throw new UsmsError('USMS could not be reached. Please try again later.');
    }
    if (response.status >= 300 && response.status < 400) throw new UsmsError('USMS redirected the connection. The connector address needs updating.');
    if (!response.ok) {
      throw new UsmsError(response.status === 429 ? 'USMS is limiting requests. Please wait before trying again.' : `USMS returned an error (${response.status}). Please try again later.`);
    }
    const text = await response.text();
    if (text.length > 8_000_000) throw new UsmsError('USMS returned more data than this dashboard can process.');
    try {
      return JSON.parse(text);
    } catch {
      throw new UsmsError('USMS returned an unexpected response. The connection may need updating.');
    }
  }

  private e(value: string) {
    return encrypt(value, this.key);
  }

  private check(x: any, message: string, status = 502) {
    if (!succeeded(x)) throw new UsmsError(message, status);
    return x;
  }

  /** Registers one protected call and returns its token. Registration names differ from endpoint names. */
  private async register(name: string) {
    const x = await this.post('ApiReg', { DeviceID: this.deviceId, ApiName: await this.e(name), AppVersion: APP_VERSION });
    if (isForcedUpdate(x?.ForceUpdate)) throw new UsmsError('USMS requires an app update. This connector needs updating before it can reconnect.', 503);
    this.check(x, 'USMS did not accept this connection. Device or app-version compatibility may have changed.');
    if (!str(x.RefNo)) throw new UsmsError('USMS did not return a request reference.');
    return this.e(`${this.deviceId}:${str(x.RefNo)}`);
  }

  private async read(endpoint: string, name: string, body: unknown) {
    return this.post(endpoint, body, await this.register(name));
  }

  /** Residential sign-in. Never retried: USMS locks the account after repeated failures. */
  async login(ic: string, password: string): Promise<Omit<Session, 'deviceId' | 'expires'> & { warnings: string[] }> {
    const IC = await this.e(ic);
    this.check(await this.post('IsAlreadyRegister', { IC, CustomerType: 'R' }), 'USMS could not find a residential account for that IC number.', 401);
    this.check(await this.post('ValidUsernamePass', { IC, Pass: await this.e(password), CustomerType: 'R' }), 'USMS did not accept that IC number and password.', 401);
    const hierarchyToken = await this.register('AccHierarchy');
    const main = this.check(await this.post('GetMainSelfcareID', { IC, CustomerType: 'R' }), 'USMS did not return your account identifier.');
    const selfcareId = str(main.SelfcareID);
    if (!selfcareId) throw new UsmsError('Your account identifier is missing.');
    const login = this.check(
      await this.post('UpdSession', { SelfcareID: await this.e(selfcareId), SessionType: await this.e('Login') }),
      'USMS could not start a session.',
      401,
    );
    const sessionId = str(login.sessionId);
    if (!sessionId) throw new UsmsError('USMS did not return a session.');
    const hierarchy = this.check(
      await this.post('AccHierarchy', { idNumber: IC, AppVersion: APP_VERSION }, hierarchyToken),
      'USMS could not list your meters.',
    );
    const { meters, warnings } = collectMeters(hierarchy.result);
    if (meters.length > 12) throw new UsmsError('This account has more than 12 meters, which this app does not support yet.');
    return { selfcareId, sessionId, meters, warnings };
  }

  async checkSession(session: Session) {
    this.check(
      await this.post('ChkSession', { SelfcareID: await this.e(session.selfcareId), SessionID: await this.e(session.sessionId) }),
      'Your USMS session has expired. Please connect again.',
      401,
    );
  }

  async meterDetails(meterNumber: string) {
    const x = this.check(await this.read('GetMeterDetails', 'MeterDetails', { MeterNo: await this.e(meterNumber) }), 'Meter details are unavailable.');
    const r = x.result ?? {};
    return {
      balance: numeric(r.currentBalance),
      remainingUnits: numeric(r.currentUnits),
      lastReadingAt: str(r.lastReadingEventTime) || str(r.lastUpdated) || undefined,
      status: str(r.meterStatus) || undefined,
      phase: str(r.meterPhase) || undefined,
      customerType: str(r.customerType) || undefined,
    };
  }

  /** Raw interval readings. Dates are plain YYYY-MM-DD; keep each request to about a month. */
  async consumption(meterNumber: string, start: string, end: string): Promise<unknown[]> {
    const x = this.check(
      await this.read('ConsumptionHistory', 'ConsumptionHis', { MeterNo: await this.e(meterNumber), StartDate: start, EndDate: end }),
      'Daily readings are unavailable.',
    );
    if (x.errorCode) throw new UsmsError('Daily readings are unavailable.');
    return Array.isArray(x.result) ? x.result : [];
  }

  async monthly(meterNumber: string, start: string, end: string) {
    const x = this.check(
      await this.read('MonthlyConsumptionHistory', 'MonthlyConsumptionHis', { MeterNo: await this.e(meterNumber), StartDate: start, EndDate: end }),
      'Monthly totals are unavailable.',
    );
    if (x.errorCode) throw new UsmsError('Monthly totals are unavailable.');
    return normalizeMonthly(x.result?.data);
  }
}

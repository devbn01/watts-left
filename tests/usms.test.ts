import { createCipheriv } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { collectMeters, encrypt, normalizeMonthly, openSession, sealSession, UsmsClient, type Session } from '../netlify/lib/usms';

const key = '0123456789abcdef0123456789abcdef';
const secret = 'a1'.repeat(32);

type Call = { endpoint: string; body: any; token: string | null };

/** A fake USMS that records calls and answers each endpoint from `answers`. */
function fakeUsms(answers: Record<string, any> = {}) {
  const calls: Call[] = [];
  const transport: typeof fetch = async (input, init) => {
    const endpoint = String(input).split('/').at(-1)!;
    calls.push({ endpoint, body: JSON.parse(String(init?.body ?? '{}')), token: new Headers(init?.headers).get('authorization') });
    const answer = typeof answers[endpoint] === 'function' ? answers[endpoint](calls) : answers[endpoint];
    return Response.json(answer ?? { Status: 'success' });
  };
  return { calls, transport };
}

const happy = {
  ApiReg: { Status: 'Success', RefNo: 'reference', ForceUpdate: 'N' },
  GetMainSelfcareID: { Status: 'success', SelfcareID: 'main-id' },
  UpdSession: { Status: 'success', sessionId: 'session-id' },
  AccHierarchy: { status: 'success', result: [{ usmsMeters: [{ meterNumber: 'ALLOWED', meterType: 'WATER', kampong: 'Kampong Test' }] }] },
};

describe('encryption', () => {
  it('matches AES-256-CBC with a zero IV and PKCS#7, using the key as UTF-8 bytes', async () => {
    const plain = 'Water 水 12.4';
    const cipher = createCipheriv('aes-256-cbc', Buffer.from(key), Buffer.alloc(16));
    const expected = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]).toString('base64');
    expect(await encrypt(plain, key)).toBe(expected);
  });

  it('refuses a key that is not 32 bytes', async () => {
    await expect(encrypt('x', 'short')).rejects.toThrow(/not been configured/);
  });
});

describe('sessions', () => {
  const session: Session = { selfcareId: 'a', sessionId: 'b', deviceId: 'c', meters: [{ number: 'M1', utility: 'water', label: 'Home' }], expires: Date.now() + 10_000 };

  it('round-trips and rejects tampering, a different secret and expiry', async () => {
    const token = await sealSession(session, secret);
    expect(await openSession(token, secret)).toEqual(session);
    const [iv, payload] = token.split('.');
    const bytes = Buffer.from(payload, 'base64');
    bytes[0] ^= 1;
    await expect(openSession(`${iv}.${bytes.toString('base64')}`, secret)).rejects.toThrow(/expired/);
    await expect(openSession(token, 'b2'.repeat(32))).rejects.toThrow(/expired/);
    await expect(openSession(await sealSession({ ...session, expires: 1 }, secret), secret)).rejects.toThrow(/expired/);
  });
});

describe('account hierarchy', () => {
  it('walks child accounts, deduplicates, skips unknown types and labels by kampong', () => {
    const { meters, warnings } = collectMeters([
      {
        name: 'Owner',
        usmsMeters: [{ meterNumber: 'E1', meterType: 'ELECTRICITY', kampong: 'Kampong Kiarong', district: ' Brunei  Muara ', postCode: '', activeDate: '2019-03-12T00:00:00', email: 'x@example.com' }],
        childs: [{ usmsMeters: [{ meterNumber: 'E1', meterType: 'ELECTRICITY' }, { meterNumber: 'W1', meterType: 'WATER', address: 'No 16' }, { meterNumber: 'G1', meterType: 'GAS' }] }],
      },
    ]);
    expect(meters).toEqual([
      { number: 'E1', utility: 'electricity', label: 'Kampong Kiarong', place: { kampong: 'Kampong Kiarong', district: 'Brunei Muara' }, since: '2019-03-12T00:00:00' },
      { number: 'W1', utility: 'water', label: 'No 16', place: { address: 'No 16' } },
    ]);
    expect(warnings).toHaveLength(1);
  });
});

describe('monthly totals', () => {
  it('keeps year and missing costs, and rejects invalid months and values', () => {
    expect(
      normalizeMonthly([
        { month: '2026-01-01T00:00:00', consumption: '12.2', monetaryCost: null },
        { month: '2025-12-01T00:00:00', consumption: 30, monetaryCost: 2 },
        { month: '2026-13-01', consumption: 2 },
        { month: '2026-02-01', consumption: -1 },
      ]),
    ).toEqual([
      { month: '2025-12', consumption: 30, cost: 2 },
      { month: '2026-01', consumption: 12.2, cost: undefined },
    ]);
  });
});

describe('login and reads', () => {
  it('stops after a rejected password without retrying', async () => {
    const { calls, transport } = fakeUsms({ ValidUsernamePass: { Status: 'failed' } });
    await expect(new UsmsClient(key, 'dev', transport).login('ic', 'wrong')).rejects.toThrow(/did not accept/);
    expect(calls.map((c) => c.endpoint)).toEqual(['IsAlreadyRegister', 'ValidUsernamePass']);
  });

  it('follows the app sequence, keeps the password out of the result and authorises reads with the device token', async () => {
    const { calls, transport } = fakeUsms({
      ...happy,
      GetMeterDetails: { status: 'success', result: { currentBalance: '-3.40', currentUnits: 0, lastReadingEventTime: '2026-10-31 10:15:00', meterStatus: 'ACTIVE' } },
    });
    const api = new UsmsClient(key, 'test-device', transport);
    const result = await api.login('ic', 'secret-password');
    expect(JSON.stringify(result)).not.toContain('secret-password');
    expect(result.meters).toEqual([{ number: 'ALLOWED', utility: 'water', label: 'Kampong Test', place: { kampong: 'Kampong Test' } }]);
    expect(calls.map((c) => c.endpoint)).toEqual(['IsAlreadyRegister', 'ValidUsernamePass', 'ApiReg', 'GetMainSelfcareID', 'UpdSession', 'AccHierarchy']);
    expect(calls.find((c) => c.endpoint === 'UpdSession')!.token).toBeNull();

    const details = await api.meterDetails('ALLOWED');
    expect(details).toEqual({ balance: -3.4, remainingUnits: 0, lastReadingAt: '2026-10-31 10:15:00', status: 'ACTIVE' });
    const read = calls.at(-1)!;
    expect(read.endpoint).toBe('GetMeterDetails');
    expect(read.body.MeterNo).toBe(await encrypt('ALLOWED', key));
    expect(read.token).toBe(`Token ${await encrypt('test-device:reference', key)}`);
  });

  it('sends consumption dates as plain text and only the meter number encrypted', async () => {
    const { calls, transport } = fakeUsms({ ...happy, ConsumptionHistory: { status: 'success', result: [{ daInfos: [] }] } });
    const rows = await new UsmsClient(key, 'dev', transport).consumption('M1', '2026-10-01', '2026-10-31');
    expect(rows).toHaveLength(1);
    const body = calls.at(-1)!.body;
    expect(body).toEqual({ MeterNo: await encrypt('M1', key), StartDate: '2026-10-01', EndDate: '2026-10-31' });
  });

  it('treats an errorCode in history as unavailable', async () => {
    const { transport } = fakeUsms({ ...happy, ConsumptionHistory: { status: 'success', errorCode: 'E1', result: [] } });
    await expect(new UsmsClient(key, 'dev', transport).consumption('M1', '2026-10-01', '2026-10-31')).rejects.toThrow(/unavailable/);
  });

  it('accepts ForceUpdate "N", as live USMS sends, but stops on "Y" before starting a session', async () => {
    const ok = fakeUsms(happy);
    await expect(new UsmsClient(key, 'dev', ok.transport).login('ic', 'pw')).resolves.toBeTruthy();

    const forced = fakeUsms({ ...happy, ApiReg: { Status: 'Success', RefNo: 'ref', ForceUpdate: 'Y' } });
    await expect(new UsmsClient(key, 'dev', forced.transport).login('ic', 'pw')).rejects.toThrow(/requires an app update/);
    expect(forced.calls.map((c) => c.endpoint)).not.toContain('UpdSession');
  });

  it('reports an expired upstream session as a sign-in problem', async () => {
    const { calls, transport } = fakeUsms({ ChkSession: { Status: 'failed' } });
    const session: Session = { selfcareId: 'a', sessionId: 'b', deviceId: 'c', meters: [], expires: Date.now() + 10_000 };
    await expect(new UsmsClient(key, 'c', transport).checkSession(session)).rejects.toMatchObject({ status: 401 });
    expect(calls.map((c) => c.endpoint)).toEqual(['ChkSession']);
  });

  it('rejects redirects instead of following them', async () => {
    const transport: typeof fetch = async () => new Response(null, { status: 302, headers: { location: 'https://example.com' } });
    await expect(new UsmsClient(key, 'dev', transport).consumption('M1', '2026-10-01', '2026-10-31')).rejects.toThrow(/redirected/);
  });
});

import { describe, expect, it } from 'vitest';
import { demoHistories, demoSummary } from '../shared/demo';
import { buildDataPack, detectAnomalies, fromAliases } from '../shared/insights';
import { SUGGESTIONS } from '../src/Assistant';
import { demoReply, demoSummaryText } from '../src/demoWattson';

const now = Date.parse('2026-11-06T10:00:00+08:00');
const summary = demoSummary(now);
const histories = demoHistories(now);
const { pack, aliases } = buildDataPack(summary, histories, '2026-11-06');
const anomalies = summary.meters.flatMap((m) => detectAnomalies(m, histories[m.number]));

describe('demo Wattson', () => {
  it('answers every suggested question from the example figures', () => {
    for (const q of SUGGESTIONS) {
      const reply = demoReply(q, pack, anomalies);
      expect(reply, q).toBeTruthy();
      expect(reply).not.toMatch(/NaN|undefined|Infinity/);
    }
    expect(demoReply(SUGGESTIONS[2], pack, anomalies)).toContain('until Thursday 31 December');
  });

  it('answers the question a notification asks, and nothing else', () => {
    expect(anomalies.map((a) => a.kind)).toContain('water-leak');
    const leak = anomalies.find((a) => a.kind === 'water-leak')!;
    expect(demoReply(leak.question, pack, anomalies)).toContain(leak.detail);
    expect(demoReply('What is my IC number?', pack, anomalies)).toBeUndefined();
  });

  it('writes a summary that names the debt and the possible leak, with real home names restored', () => {
    const text = fromAliases(demoSummaryText(pack), aliases);
    expect(text).toContain('Water is $3.40 in debit, so top it up soon.');
    expect(text).toMatch(/possible water leak at Second home/);
    expect(text).not.toMatch(/Home [AB]\b|NaN|undefined/);
  });
});

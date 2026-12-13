import { getStore } from '@netlify/blobs';
import { bruneiToday } from '../../../shared/time';
import { UsmsError } from '../usms';

// Daily caps per account: a safety net against runaway costs, not a billing system.
const LIMITS = {
  server: { summary: 6, ask: 40 },
  own: { summary: 20, ask: 200 },
};

function store() {
  return getStore({ name: 'utility-lens-ai', consistency: 'strong' });
}

/** Counts one use and refuses past the day's cap. If storage is unavailable, the request is allowed and logged. */
export async function useAllowance(owner: string, kind: 'summary' | 'ask', source: 'own' | 'server') {
  const limit = LIMITS[source][kind];
  const key = `quota/${owner}/${bruneiToday()}/${kind}`;
  try {
    const s = store();
    const used = Number(await s.get(key)) || 0;
    if (used >= limit) {
      throw new UsmsError(kind === 'ask' ? `You've reached today's limit of ${limit} questions. It resets at midnight.` : `Today's summary has been rewritten ${limit} times already. It resets at midnight.`, 429);
    }
    await s.set(key, String(used + 1));
  } catch (e) {
    if (e instanceof UsmsError) throw e;
    console.warn('AI allowance check skipped: storage unavailable');
  }
}

export interface CachedSummary {
  text: string;
  at: string;
  model: string;
}

export async function cachedSummary(key: string): Promise<CachedSummary | undefined> {
  try {
    return ((await store().get(key, { type: 'json' })) as CachedSummary | null) ?? undefined;
  } catch {
    return undefined;
  }
}

export async function saveSummary(key: string, value: CachedSummary) {
  try {
    await store().setJSON(key, value);
  } catch {
    console.warn('Summary not cached: storage unavailable');
  }
}

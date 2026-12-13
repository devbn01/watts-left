import type { AiEvent, AiSettings, ModelOption, Provider } from '../shared/ai-models';
import type { History, Summary } from '../shared/types';

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function call<T>(path: string, body?: unknown, method?: 'DELETE'): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      credentials: 'same-origin',
      headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('You appear to be offline. Check your connection and try again.', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? 'Something went wrong. Please try again.', res.status);
  return data as T;
}

/** USMS sometimes sends no readings and has them moments later, so an empty history is asked for twice more before it's shown. */
async function loadHistory(meter: string, waits = [2000, 4000]) {
  let data = await call<History>('/api/history', { meter });
  for (const wait of waits) {
    if (data.days.length) break;
    await new Promise((done) => setTimeout(done, wait));
    data = await call<History>('/api/history', { meter }).catch(() => data);
  }
  return data;
}

export const api = {
  summary: () => call<Summary>('/api/summary'),
  history: loadHistory,
  login: (ic: string, password: string) => call<{ ok: true; meters: number; warnings: string[] }>('/api/login', { ic, password }),
  logout: () => call<{ ok: true }>('/api/logout', {}),
  aiSettings: () => call<AiSettings>('/api/ai/settings'),
  saveAiSettings: (provider: Provider, model: string, apiKey: string) => call<AiSettings>('/api/ai/settings', { provider, model, apiKey }),
  saveHomeNames: (nicknames: Record<string, string>) => call<{ nicknames: Record<string, string> }>('/api/homes', { nicknames }),
  removeAiKey: () => call<AiSettings>('/api/ai/settings', undefined, 'DELETE'),
  aiModels: (provider: Provider, apiKey: string) => call<{ models: ModelOption[]; suggested: ModelOption[] }>('/api/ai/models', { provider, apiKey }),
};

/** Posts to an assistant endpoint and calls `onEvent` for each line of its stream. */
export async function streamAi(path: string, body: unknown, onEvent: (event: AiEvent) => void, signal?: AbortSignal) {
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError('You appear to be offline. Check your connection and try again.', 0);
  }
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(data.error ?? 'Something went wrong. Please try again.', res.status);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline: number;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) onEvent(JSON.parse(line) as AiEvent);
    }
  }
}

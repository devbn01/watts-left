import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { DEFAULT_MODEL, MODELS, modelChoice, PROVIDER_NAME, PROVIDERS, type ModelOption, type Provider } from '../../../shared/ai-models';
import { openJson, readCookie, sealJson } from '../crypto';
import { settings } from '../http';
import { UsmsError, type Session } from '../usms';
import { checkOpenRouterModel, listOpenRouterModels } from './openrouter';

export type { Provider };

export interface AiConfig {
  provider: Provider;
  apiKey: string;
  model: string;
  /** Whether the person's own key is used, or the site's. */
  source: 'own' | 'server';
}

interface Saved {
  provider: Provider;
  apiKey: string;
  model: string;
  /** The USMS account the key was saved under. Another account on the same browser can't use it. */
  owner: string;
  expires: number;
}

const COOKIE = '__Host-ul-ai';
const CONTEXT = 'utility-lens-ai-v1';
const KEEP_DAYS = 30;

export const isProvider = (v: unknown): v is Provider => PROVIDERS.includes(v as Provider);

const KEY_FORMAT: Record<Provider, { pattern: RegExp; prefix: string }> = {
  anthropic: { pattern: /^sk-ant-[\w-]{20,280}$/, prefix: 'sk-ant-' },
  openai: { pattern: /^sk-[\w-]{20,280}$/, prefix: 'sk-' },
  openrouter: { pattern: /^sk-or-[\w-]{20,280}$/, prefix: 'sk-or-' },
};

/** A loose shape check, so obvious paste mistakes are caught before calling the provider. */
export function checkKeyFormat(provider: Provider, key: string) {
  const { pattern, prefix } = KEY_FORMAT[provider];
  if (!pattern.test(key)) throw new UsmsError(`That doesn't look like an ${PROVIDER_NAME[provider]} API key. They start with "${prefix}".`, 400);
}

export async function readSaved(req: Request, session: Session): Promise<Saved | undefined> {
  const token = readCookie(req, COOKIE);
  if (!token) return undefined;
  try {
    const saved: Saved = await openJson(token, settings().secret, CONTEXT);
    if (saved.owner !== session.selfcareId || saved.expires < Date.now() || !isProvider(saved.provider)) return undefined;
    return saved;
  } catch {
    return undefined;
  }
}

export async function savedCookie(value: Omit<Saved, 'expires'>) {
  const token = await sealJson({ ...value, expires: Date.now() + KEEP_DAYS * 86_400_000 }, settings().secret, CONTEXT);
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${KEEP_DAYS * 86_400}`;
}

export const clearedCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

/** The site's own key: ANTHROPIC_API_KEY, or OPENAI_API_KEY / OPENROUTER_API_KEY with AI_MODEL. */
export function serverDefault(): Omit<AiConfig, 'source'> | undefined {
  const model = process.env.AI_MODEL?.trim();
  if (process.env.ANTHROPIC_API_KEY) {
    return { provider: 'anthropic', apiKey: process.env.ANTHROPIC_API_KEY, model: model && modelChoice(model) ? model : DEFAULT_MODEL };
  }
  if (process.env.OPENAI_API_KEY && model) return { provider: 'openai', apiKey: process.env.OPENAI_API_KEY, model };
  if (process.env.OPENROUTER_API_KEY && model) return { provider: 'openrouter', apiKey: process.env.OPENROUTER_API_KEY, model };
  return undefined;
}

/** The person's own key wins; otherwise the site's key; otherwise AI is off. */
export async function resolveAi(req: Request, session: Session): Promise<AiConfig> {
  const saved = await readSaved(req, session);
  if (saved) return { provider: saved.provider, apiKey: saved.apiKey, model: saved.model, source: 'own' };
  const server = serverDefault();
  if (server) return { ...server, source: 'server' };
  throw new UsmsError('The assistant is off. Add an Anthropic, OpenAI or OpenRouter API key in Settings to turn it on.', 503);
}

// Chat-capable OpenAI models only: no audio, image, embedding, moderation or dated snapshot ids.
const OPENAI_CHAT = /^(gpt-|o\d|chatgpt-)/;
const OPENAI_SKIP = /(audio|realtime|tts|transcribe|image|search|embedding|instruct|moderation|dall-e|whisper|computer|davinci|babbage|-\d{4}-\d{2}-\d{2}$)/;

/**
 * Lists the models a key can use, plus suggested presets where the provider has many. This also
 * proves the key works; none of the providers charge for it.
 */
export async function listModels(provider: Provider, apiKey: string): Promise<{ models: ModelOption[]; suggested: ModelOption[] }> {
  if (provider === 'anthropic') {
    await new Anthropic({ apiKey, maxRetries: 0 }).models.retrieve(DEFAULT_MODEL);
    return { models: MODELS.map(({ id, name, description }) => ({ id, name, description })), suggested: [] };
  }
  if (provider === 'openrouter') return listOpenRouterModels(apiKey);
  const found: { id: string; created: number }[] = [];
  for await (const m of new OpenAI({ apiKey, maxRetries: 0 }).models.list()) {
    if (OPENAI_CHAT.test(m.id) && !OPENAI_SKIP.test(m.id)) found.push({ id: m.id, created: m.created });
  }
  const models = found
    .sort((a, b) => b.created - a.created)
    .slice(0, 200)
    .map((m) => ({ id: m.id, name: m.id, description: '' }));
  return { models, suggested: [] };
}

/** Confirms the key can use the model before it is saved. */
export async function checkModel(provider: Provider, apiKey: string, model: string) {
  if (provider === 'anthropic') {
    if (!modelChoice(model)) throw new UsmsError('Choose one of the listed Claude models.', 400);
    await new Anthropic({ apiKey, maxRetries: 0 }).models.retrieve(model);
    return;
  }
  if (provider === 'openrouter') {
    if (!/^[\w.-]+\/[\w.:-]+$/.test(model) || model.length > 120) throw new UsmsError('Choose one of the listed OpenRouter models.', 400);
    await checkOpenRouterModel(apiKey, model);
    return;
  }
  if (!OPENAI_CHAT.test(model) || model.length > 80) throw new UsmsError('Choose one of the listed OpenAI models.', 400);
  await new OpenAI({ apiKey, maxRetries: 0 }).models.retrieve(model);
}

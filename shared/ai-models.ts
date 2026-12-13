export interface ModelChoice {
  id: string;
  name: string;
  description: string;
  /** Whether the API may re-run a safety decline on a fallback model (`fallbacks: "default"`). */
  serverFallback: boolean;
}

export const MODELS: ModelChoice[] = [
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', description: 'Best answers. Recommended.', serverFallback: true },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', description: 'Faster, about half the price.', serverFallback: true },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', description: 'Fastest and cheapest.', serverFallback: false },
];

export const DEFAULT_MODEL = MODELS[0].id;

export type Provider = 'anthropic' | 'openai' | 'openrouter';

export const PROVIDERS: Provider[] = ['anthropic', 'openai', 'openrouter'];

export const PROVIDER_NAME: Record<Provider, string> = { anthropic: 'Anthropic', openai: 'OpenAI', openrouter: 'OpenRouter' };

/** One line of the newline-delimited JSON stream from the assistant endpoints. */
export type AiEvent =
  | { t: 'meta'; at: string; cached: boolean; model: string }
  | { t: 'status'; v: string }
  | { t: 'text'; v: string }
  /** A chart the model drew by running code, as a data: URL. */
  | { t: 'image'; v: string }
  /** Something the person should know about this answer, shown under it. */
  | { t: 'note'; v: string }
  | { t: 'error'; v: string }
  | { t: 'done' };

/** Whether the assistant can draw charts, which it does by writing and running Python in the provider's sandbox. */
export const CHART_SUPPORT: Record<Provider, { works: boolean; note: string }> = {
  anthropic: {
    works: true,
    note: "Charts: Claude draws them by writing and running Python in Anthropic's sandbox. Your figures are copied there for the code to read. Sandbox time can add a small charge.",
  },
  openai: {
    works: true,
    note: "Charts: only with OpenAI models that support Code Interpreter; other models answer in words. Your figures are copied to OpenAI's sandbox for the code to read. Each chart adds a small sandbox charge.",
  },
  openrouter: { works: false, note: "Charts: not available. OpenRouter models can't run code here, so answers are in words only." },
};

/** What the Settings panel shows. The key never reaches the browser; only its last 4 characters. */
export interface AiSettings {
  own: { provider: Provider; model: string; keyHint: string } | null;
  server: { provider: Provider; model: string } | null;
  active: 'own' | 'server' | null;
}

export interface ModelOption {
  id: string;
  name: string;
  description: string;
}

export const modelChoice = (id: string | undefined) => MODELS.find((m) => m.id === id);

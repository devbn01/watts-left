import OpenAI from 'openai';
import type { ChatCompletionStreamParams } from 'openai/resources/chat/completions';
import type { ModelOption } from '../../../shared/ai-models';
import { UsmsError } from '../usms';
import { CHARTS_UNAVAILABLE, packText, SYSTEM_PROMPT } from './prompt';
import type { RunOptions } from './run';
import { AiRefusal } from './stream';
import { runTool, TOOL_DEFS } from './tools';

const BASE_URL = 'https://openrouter.ai/api/v1';

/**
 * Sent with every request: only route to companies that don't store or train on the data, and only to
 * ones that support every parameter sent, so the calculators (tools) always work.
 */
const ROUTING = { data_collection: 'deny', require_parameters: true } as const;

const TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = TOOL_DEFS.map((d) => ({
  type: 'function',
  function: { name: d.name, description: d.description, parameters: d.parameters },
}));

/** Vendors offered as presets, in display order. The newest tool-capable model of each is suggested. */
const PRESET_VENDORS: [prefix: string, label: string][] = [
  ['anthropic/', 'Anthropic'],
  ['openai/', 'OpenAI'],
  ['google/', 'Google'],
  ['meta-llama/', 'Meta'],
  ['deepseek/', 'DeepSeek'],
  ['mistralai/', 'Mistral'],
  ['qwen/', 'Qwen'],
  ['x-ai/', 'xAI'],
];

interface OpenRouterModel {
  id: string;
  name?: string;
  created?: number;
  pricing?: { prompt?: string; completion?: string };
}

async function get(path: string, apiKey: string) {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new UsmsError('OpenRouter could not be reached. Try again shortly.', 502);
  }
  if (response.status === 401 || response.status === 403) throw new UsmsError('The API key was rejected. Check it in Settings.', 400);
  if (!response.ok) throw new UsmsError(`OpenRouter returned an error (${response.status}). Try again shortly.`, 502);
  return response.json();
}

/** Price per million tokens, from OpenRouter's per-token strings. */
function price(m: OpenRouterModel) {
  const per = (v?: string) => (v === undefined || Number.isNaN(Number(v)) ? undefined : Number(v) * 1e6);
  const input = per(m.pricing?.prompt);
  const output = per(m.pricing?.completion);
  if (input === undefined || output === undefined) return '';
  if (input === 0 && output === 0) return 'Free. Often has no provider that meets the privacy setting.';
  const fmt = (n: number) => `$${n < 1 ? n.toFixed(2) : n.toFixed(n < 10 ? 2 : 0)}`;
  return `${fmt(input)} in · ${fmt(output)} out per million tokens`;
}

/** Checks the key, then lists the models that support tool calling, newest first, with vendor presets. */
export async function listOpenRouterModels(apiKey: string): Promise<{ models: ModelOption[]; suggested: ModelOption[] }> {
  await get('/key', apiKey);
  const body = (await get('/models?supported_parameters=tools', apiKey)) as { data?: OpenRouterModel[] };
  const all = (Array.isArray(body.data) ? body.data : [])
    .filter((m) => typeof m.id === 'string')
    .sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
  const option = (m: OpenRouterModel, vendor?: string): ModelOption => ({ id: m.id, name: vendor ? `${vendor}: ${m.name ?? m.id}` : m.name ?? m.id, description: price(m) });
  const suggested = PRESET_VENDORS.flatMap(([prefix, vendor]) => {
    const newest = all.find((m) => m.id.startsWith(prefix) && !m.id.endsWith(':free'));
    return newest ? [option(newest, vendor)] : [];
  });
  return { models: all.map((m) => option(m)), suggested };
}

/** Confirms the key works and the model supports tool calling. */
export async function checkOpenRouterModel(apiKey: string, model: string) {
  const { models } = await listOpenRouterModels(apiKey);
  if (!models.some((m) => m.id === model)) throw new UsmsError("That model isn't available on OpenRouter with tool calling. Choose one from the list.", 400);
}

export async function runOpenRouter({ config, pack, turns, tools, charts, maxTokens, send, signal }: RunOptions): Promise<string> {
  const client = new OpenAI({ apiKey: config.apiKey, baseURL: BASE_URL, maxRetries: 1, defaultHeaders: { 'X-OpenRouter-Title': "Watt's Left" } });
  // One system message: some providers behind OpenRouter reject more than one.
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: 'system', content: `${SYSTEM_PROMPT}\n\n${packText(pack)}${charts ? `\n\n${CHARTS_UNAVAILABLE}` : ''}` },
    ...turns.map((t) => ({ role: t.role, content: t.text })),
  ];

  let text = '';
  for (let step = 0; step < 6; step++) {
    // `provider` is an OpenRouter field the OpenAI SDK doesn't type; the SDK passes it through unchanged.
    const params = { model: config.model, messages, max_tokens: maxTokens, ...(tools ? { tools: TOOLS } : {}), provider: ROUTING };
    const stream = client.chat.completions.stream(params as ChatCompletionStreamParams, { signal });
    stream.on('content', (delta) => {
      text += delta;
      send({ t: 'text', v: delta });
    });
    const completion = await stream.finalChatCompletion();
    const choice = completion.choices[0];
    if (!choice) throw new Error('OpenRouter returned no answer.');
    if (choice.message.refusal) throw new AiRefusal();
    const finish = choice.finish_reason as string;
    if (finish === 'error') throw new Error('The model stopped with an error partway through.');
    const calls = (choice.message.tool_calls ?? []).filter((c): c is OpenAI.Chat.Completions.ChatCompletionMessageFunctionToolCall => c.type === 'function');
    // A response cut off at the length limit may hold a partial tool call, so it isn't run.
    if (!calls.length || finish === 'length') return text;

    messages.push({ role: 'assistant', content: choice.message.content ?? null, tool_calls: calls });
    for (const call of calls) {
      let args: unknown;
      try {
        args = JSON.parse(call.function.arguments);
      } catch {
        args = undefined;
      }
      const result = runTool(pack, call.function.name, args);
      send({ t: 'status', v: result.status });
      messages.push({ role: 'tool', tool_call_id: call.id, content: result.output });
    }
  }
  throw new Error('The assistant took too many steps.');
}

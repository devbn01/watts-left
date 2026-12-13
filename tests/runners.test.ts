import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiEvent } from '../shared/ai-models';
import { demoHistories, demoSummary } from '../shared/demo';
import { buildDataPack } from '../shared/insights';
import { runAnthropic } from '../netlify/lib/ai/anthropic';
import { STATUS_CODE } from '../netlify/lib/ai/images';
import { listOpenRouterModels, runOpenRouter } from '../netlify/lib/ai/openrouter';

const now = Date.parse('2026-10-31T02:00:00Z');
const { pack } = buildDataPack(demoSummary(now), demoHistories(now), '2026-10-31');
const turns = [{ role: 'user' as const, text: 'How much electricity did Home A use from 24 to 30 October?' }];

/** A fake network: each call returns the next scripted response and records the request. */
function scriptFetch(responses: (() => Response)[]) {
  const requests: { url: string; headers: Headers; body: any }[] = [];
  const fake = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({ url: String(input), headers: new Headers(init?.headers), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const next = responses.shift();
    if (!next) throw new Error('unexpected request');
    return next();
  });
  vi.stubGlobal('fetch', fake);
  return requests;
}

const sse = (events: [string | null, unknown][]) =>
  new Response(events.map(([event, data]) => `${event ? `event: ${event}\n` : ''}data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });

afterEach(() => vi.unstubAllGlobals());

describe('runAnthropic', () => {
  const message = (stopReason: string, blocks: [string, unknown][]) =>
    sse([
      ['message_start', { type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } }],
      ...blocks.map(([e, d]) => [e, d] as [string, unknown]),
      ['message_delta', { type: 'message_delta', delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 20 } }],
      ['message_stop', { type: 'message_stop' }],
    ]);

  it('runs the calculator the model asks for, sends the result back and streams the answer', async () => {
    const requests = scriptFetch([
      () =>
        message('tool_use', [
          ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_1', name: 'usage_total', input: {} } }],
          ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"meter":"A-electricity","from":"2026-10-24",' } }],
          ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '"to":"2026-10-30"}' } }],
          ['content_block_stop', { type: 'content_block_stop', index: 0 }],
        ]),
      () =>
        message('end_turn', [
          ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
          ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Home A used ' } }],
          ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'about 330 kWh.' } }],
          ['content_block_stop', { type: 'content_block_stop', index: 0 }],
        ]),
    ]);
    const events: AiEvent[] = [];
    const text = await runAnthropic({ config: { provider: 'anthropic', apiKey: 'sk-ant-test', model: 'claude-opus-5-5', source: 'own' }, pack, turns, tools: true, charts: false, maxTokens: 8000, send: (e) => events.push(e) });

    expect(text).toBe('Home A used about 330 kWh.');
    expect(events).toContainEqual({ t: 'status', v: 'Adding up your usage…' });
    const [first, second] = requests;
    expect(first.url).toContain('/v1/messages');
    expect(first.headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    expect(first.body).toMatchObject({ model: 'claude-opus-5-5', fallbacks: 'default', output_config: { effort: 'low' }, stream: true });
    expect(first.body.system[1].cache_control).toEqual({ type: 'ephemeral' });
    expect(first.body.tools[0]).toMatchObject({ name: 'usage_total', strict: true, eager_input_streaming: true });
    const toolResult = second.body.messages.at(-1).content[0];
    expect(toolResult).toMatchObject({ type: 'tool_result', tool_use_id: 'toolu_1' });
    expect(JSON.parse(toolResult.content)).toMatchObject({ meter: 'A-electricity', daysWithReadings: 7 });
    expect(second.body.messages.at(-2).content[0]).toMatchObject({ type: 'tool_use', id: 'toolu_1' });
  });

  it('leaves out fallbacks for Haiku, which has none', async () => {
    const requests = scriptFetch([
      () =>
        message('end_turn', [
          ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
          ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Fine.' } }],
          ['content_block_stop', { type: 'content_block_stop', index: 0 }],
        ]),
    ]);
    await runAnthropic({ config: { provider: 'anthropic', apiKey: 'sk-ant-test', model: 'claude-haiku-5-5', source: 'own' }, pack, turns, tools: false, charts: false, maxTokens: 4000, send: () => {} });
    expect(requests[0].body.fallbacks).toBeUndefined();
    expect(requests[0].headers.get('anthropic-beta') ?? '').not.toContain('server-side-fallback');
  });
});

describe('runAnthropic with charts', () => {
  /** A fake network that answers by method and URL, for runs that also use the Files API. */
  function routeFetch(routes: [method: string, url: RegExp, respond: () => Response][]) {
    const requests: { method: string; url: string; body: any }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        let body: any = init?.body;
        try {
          body = typeof body === 'string' ? JSON.parse(body) : body;
        } catch {
          /* not JSON: an upload */
        }
        requests.push({ method, url, body });
        const route = routes.find(([m, pattern]) => m === method && pattern.test(url));
        if (!route) throw new Error(`unexpected ${method} ${url}`);
        return route[2]();
      }),
    );
    return requests;
  }

  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const file = (id: string, filename: string, mime: string) => ({ id, type: 'file', filename, mime_type: mime, size_bytes: 11, created_at: '2026-10-31T00:00:00Z', downloadable: true });

  it('uploads the figures, offers code execution, and sends back the chart the code saved', async () => {
    const requests = routeFetch([
      ['POST', /\/v1\/files(\?|$)/, () => Response.json(file('file_upload', 'usage.csv', 'text/csv'))],
      [
        'POST',
        /\/v1\/messages/,
        () =>
          sse([
            ['message_start', { type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, container: { id: 'cont_1', expires_at: '2026-11-30T00:00:00Z', skills: null }, usage: { input_tokens: 10, output_tokens: 1 } } }],
            ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 'srvtoolu_1', name: 'bash_code_execution', input: { command: 'python chart.py' } } }],
            ['content_block_stop', { type: 'content_block_stop', index: 0 }],
            ['content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'bash_code_execution_tool_result', tool_use_id: 'srvtoolu_1', content: { type: 'bash_code_execution_result', stdout: '', stderr: '', return_code: 0, content: [{ type: 'bash_code_execution_output', file_id: 'file_chart' }] } } }],
            ['content_block_stop', { type: 'content_block_stop', index: 1 }],
            ['content_block_start', { type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } }],
            ['content_block_delta', { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: 'Water use peaked on 26 Oct.' } }],
            ['content_block_stop', { type: 'content_block_stop', index: 2 }],
            ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 20 } }],
            ['message_stop', { type: 'message_stop' }],
          ]),
      ],
      ['GET', /\/v1\/files\/file_chart\/content/, () => new Response(png, { headers: { 'content-type': 'image/png' } })],
      ['GET', /\/v1\/files\/file_chart(\?|$)/, () => Response.json(file('file_chart', 'chart.png', 'image/png'))],
      ['DELETE', /\/v1\/files\//, () => Response.json({ id: 'x', type: 'file_deleted' })],
    ]);
    const events: AiEvent[] = [];
    const text = await runAnthropic({ config: { provider: 'anthropic', apiKey: 'sk-ant-test', model: 'claude-opus-5-5', source: 'own' }, pack, turns, tools: true, charts: true, maxTokens: 8000, send: (e) => events.push(e) });

    expect(text).toBe('Water use peaked on 26 Oct.');
    expect(events).toContainEqual({ t: 'status', v: STATUS_CODE });
    expect(events).toContainEqual({ t: 'image', v: `data:image/png;base64,${Buffer.from(png).toString('base64')}` });
    const ask = requests.find((r) => r.method === 'POST' && /\/v1\/messages/.test(r.url))!;
    expect(ask.body.tools.map((t: any) => t.type ?? t.name)).toContain('code_execution_20260120');
    expect(ask.body.messages.at(-1).content).toContainEqual({ type: 'container_upload', file_id: 'file_upload' });
    expect(ask.body.system).toHaveLength(3);
    expect(ask.body.system[2].text).toContain('OUTPUT_DIR');
    expect(requests.filter((r) => r.method === 'DELETE').map((r) => r.url.split('/').at(-1)?.split('?')[0]).sort()).toEqual(['file_chart', 'file_upload']);
  });
});

describe('runOpenRouter', () => {
  const chunk = (delta: unknown, finish: string | null = null) => [null, { id: 'c1', object: 'chat.completion.chunk', created: 1, model: 'vendor/model', choices: [{ index: 0, delta, finish_reason: finish }] }] as [null, unknown];

  it('routes privately, runs the calculator and streams the answer', async () => {
    const requests = scriptFetch([
      () =>
        sse([
          chunk({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'plan_top_up', arguments: '' } }] }),
          chunk({ tool_calls: [{ index: 0, function: { arguments: '{"meter":"B-water",' } }] }),
          chunk({ tool_calls: [{ index: 0, function: { arguments: '"until":"2026-11-30"}' } }] }),
          chunk({}, 'tool_calls'),
          [null, '[DONE]'],
        ]),
      () => sse([chunk({ role: 'assistant', content: 'Top up about ' }), chunk({ content: '$5.' }), chunk({}, 'stop'), [null, '[DONE]']]),
    ]);
    const events: AiEvent[] = [];
    const text = await runOpenRouter({ config: { provider: 'openrouter', apiKey: 'sk-or-v1-test', model: 'vendor/model', source: 'own' }, pack, turns, tools: true, charts: false, maxTokens: 8000, send: (e) => events.push(e) });

    expect(text).toBe('Top up about $5.');
    expect(events).toContainEqual({ t: 'status', v: 'Working out a top-up…' });
    const [first, second] = requests;
    expect(first.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(first.headers.get('authorization')).toBe('Bearer sk-or-v1-test');
    expect(first.body).toMatchObject({ model: 'vendor/model', stream: true, provider: { data_collection: 'deny', require_parameters: true } });
    expect(first.body.messages).toHaveLength(2);
    expect(first.body.messages[0].role).toBe('system');
    const tool = second.body.messages.at(-1);
    expect(tool).toMatchObject({ role: 'tool', tool_call_id: 'call_1' });
    expect(JSON.parse(tool.content)).toMatchObject({ meter: 'B-water', debt: 3.4 });
  });

  it('suggests the newest paid tool-capable model per company, with prices', async () => {
    scriptFetch([
      () => Response.json({ data: { label: 'sk-or-v1-abc' } }),
      () =>
        Response.json({
          data: [
            { id: 'anthropic/claude-old', name: 'Claude Old', created: 100, pricing: { prompt: '0.000003', completion: '0.000015' } },
            { id: 'anthropic/claude-new', name: 'Claude New', created: 200, pricing: { prompt: '0.000004', completion: '0.00002' } },
            { id: 'meta-llama/llama-x:free', name: 'Llama X (free)', created: 300, pricing: { prompt: '0', completion: '0' } },
            { id: 'meta-llama/llama-y', name: 'Llama Y', created: 250, pricing: { prompt: '0.0000002', completion: '0.0000006' } },
          ],
        }),
    ]);
    const { models, suggested } = await listOpenRouterModels('sk-or-v1-test');
    expect(suggested.map((m) => m.id)).toEqual(['anthropic/claude-new', 'meta-llama/llama-y']);
    expect(suggested[0]).toMatchObject({ name: 'Anthropic: Claude New', description: '$4.00 in · $20 out per million tokens' });
    expect(suggested[1].description).toBe('$0.20 in · $0.60 out per million tokens');
    expect(models[0].id).toBe('meta-llama/llama-x:free');
    expect(models[0].description).toMatch(/^Free/);
  });

  it('reports a rejected key plainly', async () => {
    scriptFetch([() => new Response('{}', { status: 401 })]);
    await expect(listOpenRouterModels('sk-or-v1-bad')).rejects.toThrow('The API key was rejected');
  });
});

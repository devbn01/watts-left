import OpenAI, { toFile } from 'openai';
import { packCsv } from '../../../shared/insights';
import { imageType, imageUrl, quietly, STATUS_CODE } from './images';
import { CHARTS_UNAVAILABLE, chartsWithCode, packText, SYSTEM_PROMPT } from './prompt';
import type { RunOptions } from './run';
import { AiRefusal } from './stream';
import { runTool, TOOL_DEFS } from './tools';

const TOOLS: OpenAI.Responses.FunctionTool[] = TOOL_DEFS.map((d) => ({
  type: 'function',
  name: d.name,
  description: d.description,
  parameters: d.parameters,
  strict: true,
}));

const SAVE = 'Show each chart with plt.show(); charts you show are passed to the person. There is no need to save files.';
const NO_CODE = "This model can't run code, so it can't draw charts. In Settings, choose an OpenAI model that supports Code Interpreter.";

type Output = OpenAI.Responses.ResponseOutputItem;
type Echo =
  | OpenAI.Responses.ResponseOutputMessage
  | OpenAI.Responses.ResponseFunctionToolCall
  | OpenAI.Responses.ResponseReasoningItem
  | OpenAI.Responses.ResponseCodeInterpreterToolCall;

const echoable = (item: Output, withReasoning: boolean): item is Echo =>
  item.type === 'message' || item.type === 'function_call' || item.type === 'code_interpreter_call' || (withReasoning && item.type === 'reasoning');

/** The SDK's stream helper adds parsed_arguments to tool calls, and the API rejects that field when a call is sent back. */
export function echoItem(item: Echo): Echo {
  if (item.type !== 'function_call') return item;
  const { parsed_arguments: _parsed, ...call } = item as Echo & { parsed_arguments?: unknown };
  return call as Echo;
}

export async function runOpenAI({ config, pack, turns, tools, charts, maxTokens, send, signal }: RunOptions): Promise<string> {
  const client = new OpenAI({ apiKey: config.apiKey, maxRetries: 1 });
  // Charts: the model runs Python in Code Interpreter, reading the figures from an uploaded CSV.
  // Models without Code Interpreter reject the tool, and the answer is retried without it.
  let code = charts && tools;
  let upload: OpenAI.Files.FileObject | undefined;
  if (code) {
    try {
      upload = await client.files.create({ file: await toFile(Buffer.from(packCsv(pack)), 'usage.csv', { type: 'text/csv' }), purpose: 'user_data' }, { signal });
    } catch (e) {
      if (!(e instanceof OpenAI.APIError) || e.status === 401) throw e;
      code = false;
      send({ t: 'note', v: "Charts are off for this answer: OpenAI didn't accept the upload of your figures for the code to read." });
    }
  }
  const containers = new Set<string>();
  try {
    return await converse();
  } finally {
    // Sandboxes would otherwise idle for 20 minutes with the figures in them.
    for (const id of containers) await quietly(() => client.containers.delete(id));
    if (upload) await quietly(() => client.files.delete(upload!.id));
  }

  async function converse() {
  // The data goes first and never changes within a conversation, so OpenAI's automatic prompt caching applies.
  const input: OpenAI.Responses.ResponseInput = [{ role: 'developer', content: packText(pack) }, ...turns.map((t) => ({ role: t.role, content: t.text }))];
  // Nothing is stored at OpenAI (store: false). Reasoning models then need their reasoning sent back
  // encrypted between tool calls; models without reasoning reject the option, so it is dropped once on a 400.
  let withReasoning = true;

  let text = '';
  let shown = 0;
  // Later steps of the same answer reuse the sandbox, with the uploaded figures in it.
  let container: string | undefined;
  for (let step = 0; step < 8; step++) {
    const codeTool: OpenAI.Responses.Tool = { type: 'code_interpreter', container: container ?? { type: 'auto', file_ids: upload ? [upload.id] : [] } };
    let response: OpenAI.Responses.Response;
    try {
      const stream = client.responses.stream(
        {
          model: config.model,
          instructions: charts ? `${SYSTEM_PROMPT}\n\n${code ? chartsWithCode(SAVE) : CHARTS_UNAVAILABLE}` : SYSTEM_PROMPT,
          input,
          max_output_tokens: maxTokens,
          store: false,
          include: [...(withReasoning ? (['reasoning.encrypted_content'] as const) : []), ...(code ? (['code_interpreter_call.outputs'] as const) : [])],
          ...(tools ? { tools: code ? [...TOOLS, codeTool] : TOOLS } : {}),
        },
        { signal },
      );
      stream.on('response.output_text.delta', (event) => {
        text += event.delta;
        send({ t: 'text', v: event.delta });
      });
      stream.on('response.code_interpreter_call.in_progress', () => send({ t: 'status', v: STATUS_CODE }));
      response = await stream.finalResponse();
    } catch (e) {
      if (withReasoning && e instanceof OpenAI.BadRequestError && /reasoning|encrypted/i.test(e.message) && !text) {
        withReasoning = false;
        step--;
        continue;
      }
      if (code && e instanceof OpenAI.BadRequestError && /code.?interpreter|tool|container/i.test(e.message) && !text) {
        code = false;
        send({ t: 'note', v: NO_CODE });
        step--;
        continue;
      }
      throw e;
    }
    for (const item of response.output) {
      if (item.type !== 'code_interpreter_call') continue;
      containers.add((container = item.container_id));
      for (const out of item.outputs ?? []) {
        const url = out.type === 'image' ? await shownImage(out.url) : undefined;
        if (url) {
          shown++;
          send({ t: 'image', v: url });
        }
      }
    }

    if (response.output.some((item) => item.type === 'message' && item.content.some((c) => c.type === 'refusal'))) throw new AiRefusal();
    if (response.status === 'failed') throw new Error(response.error?.message ?? 'OpenAI could not complete the response.');
    const calls = response.output.filter((item): item is OpenAI.Responses.ResponseFunctionToolCall => item.type === 'function_call');
    // An incomplete response may have cut a tool call short, so its tools are not run.
    if (!calls.length || response.status === 'incomplete') {
      if (!shown && containers.size) await savedCharts();
      return text;
    }

    input.push(...response.output.filter((item) => echoable(item, withReasoning)).map(echoItem));
    for (const call of calls) {
      let args: unknown;
      try {
        args = JSON.parse(call.arguments);
      } catch {
        args = undefined;
      }
      const result = runTool(pack, call.name, args);
      send({ t: 'status', v: result.status });
      input.push({ type: 'function_call_output', call_id: call.call_id, output: result.output });
    }
  }
  throw new Error('The assistant took too many steps.');
  }

  /** A chart the code showed. Data URLs are used as they are; an OpenAI URL is fetched with the key; anything else is skipped. */
  async function shownImage(url: string) {
    if (/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(url)) return url.length <= 6_000_000 ? url : undefined;
    if (!url.startsWith('https://api.openai.com/')) return undefined;
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${config.apiKey}` }, signal });
      return res.ok ? await imageUrl(res, res.headers.get('content-type')?.split(';')[0] ?? '') : undefined;
    } catch {
      return undefined;
    }
  }

  /** Fallback when no chart came back in the response: images the code saved in its sandbox, via the Containers API. */
  async function savedCharts() {
    try {
      for (const id of containers) {
        for await (const file of client.containers.files.list(id, { order: 'asc' }, { signal })) {
          const type = imageType(file.path);
          if (!type) continue;
          const url = await imageUrl(await client.containers.files.content.retrieve(file.id, { container_id: id }, { signal }), type);
          if (url) send({ t: 'image', v: url });
        }
      }
    } catch (e) {
      // Some OpenAI regions don't offer the Containers API.
      if (!(e instanceof OpenAI.APIError)) throw e;
      console.warn('Chart files unavailable', e.message);
      send({ t: 'note', v: "The code ran, but OpenAI didn't return the chart image for this account." });
    }
  }
}

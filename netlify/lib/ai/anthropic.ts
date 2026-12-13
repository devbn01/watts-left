import Anthropic, { toFile } from '@anthropic-ai/sdk';
import { modelChoice } from '../../../shared/ai-models';
import { packCsv } from '../../../shared/insights';
import { imageUrl, quietly, STATUS_CODE } from './images';
import { chartsWithCode, packText, SYSTEM_PROMPT } from './prompt';
import type { RunOptions } from './run';
import { AiRefusal } from './stream';
import { runTool, TOOL_DEFS } from './tools';

const TOOLS: Anthropic.Beta.BetaTool[] = TOOL_DEFS.map((d) => ({
  name: d.name,
  description: d.description,
  input_schema: d.parameters,
  strict: true,
  eager_input_streaming: true,
}));

// Every Claude model offered supports code execution; no beta header is needed.
const CODE_TOOL: Anthropic.Beta.BetaToolUnion = { type: 'code_execution_20260120', name: 'code_execution' };
const SAVE = "Save each chart as a PNG directly inside the folder named by the OUTPUT_DIR environment variable, for example os.path.join(os.environ['OUTPUT_DIR'], 'chart.png'). Only files there are shown to the person.";

/**
 * After a mid-answer fallback, only text from before the last `fallback` block is echoed back;
 * thinking and tool calls from the declined attempt are dropped.
 */
export function echoable(content: Anthropic.Beta.BetaContentBlock[]): Anthropic.Beta.BetaContentBlockParam[] {
  const boundary = content.map((b) => b.type).lastIndexOf('fallback');
  if (boundary < 0) return content;
  return content.filter((b, i) => i >= boundary || b.type === 'text');
}

export async function runAnthropic({ config, pack, turns, tools, charts, maxTokens, send, signal }: RunOptions): Promise<string> {
  const client = new Anthropic({ apiKey: config.apiKey, maxRetries: 1 });
  // The data block is identical across summary and chat calls, so it is cached between them; the chart rules come after it.
  const system: Anthropic.Beta.BetaTextBlockParam[] = [
    { type: 'text', text: SYSTEM_PROMPT },
    { type: 'text', text: packText(pack), cache_control: { type: 'ephemeral' } },
    ...(charts ? [{ type: 'text' as const, text: chartsWithCode(SAVE) }] : []),
  ];
  const messages: Anthropic.Beta.BetaMessageParam[] = turns.map((t) => ({ role: t.role, content: t.text }));
  // For charts, the figures go into the sandbox as a CSV so the code reads them rather than retyping them.
  const upload = charts ? await client.files.upload({ file: await toFile(Buffer.from(packCsv(pack)), 'usage.csv', { type: 'text/csv' }) }, { signal }) : undefined;
  try {
    if (upload) {
      const last = messages[messages.length - 1];
      last.content = [
        { type: 'text', text: last.content as string },
        { type: 'container_upload', file_id: upload.id },
      ];
    }
    return await converse();
  } finally {
    if (upload) await quietly(() => client.files.delete(upload.id));
  }

  async function converse() {
  // Server-side fallback re-runs a safety decline on Anthropic's recommended model.
  const fallback = modelChoice(config.model)?.serverFallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {};

  let text = '';
  let jsonRetries = 0;
  let container: string | undefined;
  for (let step = 0; step < 8; step++) {
    const stream = client.beta.messages.stream(
      {
        model: config.model,
        max_tokens: maxTokens,
        system,
        messages,
        output_config: { effort: 'low' },
        ...(tools ? { tools: charts ? [...TOOLS, CODE_TOOL] : TOOLS } : {}),
        // Later steps of the same answer keep the sandbox, with the uploaded figures in it.
        ...(container ? { container } : {}),
        ...fallback,
      },
      { signal },
    );
    stream.on('text', (delta) => {
      text += delta;
      send({ t: 'text', v: delta });
    });
    stream.on('streamEvent', (event) => {
      if (event.type === 'content_block_start' && event.content_block.type === 'server_tool_use') send({ t: 'status', v: STATUS_CODE });
    });

    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await stream.finalMessage();
      jsonRetries = 0;
    } catch (e) {
      // With eager input streaming, a tool input that isn't valid JSON rejects here. Retry that, nothing else.
      if (e instanceof Anthropic.APIError || (e as Error)?.name === 'AbortError' || jsonRetries++ >= 2) throw e;
      continue;
    }

    if (message.stop_reason === 'refusal') throw new AiRefusal();
    container = message.container?.id ?? container;
    const boundary = message.content.map((b) => b.type).lastIndexOf('fallback');
    await sendCharts(message.content.filter((_, i) => i > boundary));
    // A long sandbox run pauses; sending the turn back as it is lets the server carry on.
    if (message.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: echoable(message.content) });
      continue;
    }
    const calls = message.content.filter((b, i): b is Anthropic.Beta.BetaToolUseBlock => i > boundary && b.type === 'tool_use');
    // max_tokens with a tool call means its input may be cut off, so the tool is not run.
    if (message.stop_reason !== 'tool_use' || !calls.length) return text;

    messages.push({ role: 'assistant', content: echoable(message.content) });
    messages.push({
      role: 'user',
      content: calls.map((call) => {
        const result = runTool(pack, call.name, call.input);
        send({ t: 'status', v: result.status });
        return { type: 'tool_result' as const, tool_use_id: call.id, content: result.output, ...(result.isError ? { is_error: true } : {}) };
      }),
    });
  }
  throw new Error('The assistant took too many steps.');
  }

  /** Sends images the code saved to OUTPUT_DIR, then deletes them from the account's file storage. */
  async function sendCharts(content: Anthropic.Beta.BetaContentBlock[]) {
    for (const block of content) {
      if (block.type !== 'bash_code_execution_tool_result' || block.content.type !== 'bash_code_execution_result') continue;
      for (const output of block.content.content) {
        const meta = await client.files.retrieveMetadata(output.file_id, null, { signal });
        const url = await imageUrl(await client.files.download(output.file_id, null, { signal }), meta.mime_type);
        if (url) send({ t: 'image', v: url });
        await quietly(() => client.files.delete(output.file_id));
      }
    }
  }
}

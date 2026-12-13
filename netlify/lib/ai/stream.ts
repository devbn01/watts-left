import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import type { AiEvent } from '../../../shared/ai-models';
import { UsmsError } from '../usms';

export type Send = (event: AiEvent) => void;

/** The model declined to answer on safety grounds. */
export class AiRefusal extends Error {}

/** Turns any provider error into a sentence the person can act on. Never includes the key. */
export function aiErrorMessage(e: unknown): string {
  if (e instanceof AiRefusal) return "The assistant couldn't answer that. Try asking another way.";
  if (e instanceof UsmsError) return e.message;
  const status = e instanceof Anthropic.APIError || e instanceof OpenAI.APIError ? e.status : undefined;
  if (e instanceof OpenAI.APIError && (e.code === 'insufficient_quota' || e.type === 'insufficient_quota')) return 'This OpenAI key has run out of credit. Add credit or use another key in Settings.';
  // OpenRouter: no company serving this model meets the "no data collection" setting, or the account is out of credit.
  if (e instanceof OpenAI.APIError && /no endpoints|data policy|data collection/i.test(e.message)) {
    return "No company serving this model on OpenRouter meets the privacy setting (no storing or training on your data). Choose another model in Settings.";
  }
  if (status === 402) return 'This OpenRouter account is out of credit. Add credit or choose a cheaper model.';
  if (status === 401) return 'The API key was rejected. Check it in Settings.';
  if (status === 403) return "This API key isn't allowed to use the chosen model. Pick another model in Settings.";
  if (status === 404) return "The chosen model wasn't found. Pick another model in Settings.";
  if (status === 429) return 'The AI service is limiting requests from this key. Try again in a minute.';
  if (status !== undefined && status >= 500) return 'The AI service is busy right now. Try again shortly.';
  if (status === 400) {
    console.error('AI request rejected', (e as Error).message);
    return 'The AI service rejected the request. If you chose an unusual model, try another one in Settings.';
  }
  if ((e as Error)?.name === 'AbortError') return 'Stopped.';
  console.error('AI request failed', e instanceof Error ? e.message : 'unknown');
  return 'Something went wrong talking to the AI service. Try again.';
}

/** Streams events as newline-delimited JSON, ending with `done` or an `error`. */
export function eventStream(run: (send: Send) => Promise<void>) {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      const send: Send = (event) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      try {
        await run(send);
        send({ t: 'done' });
      } catch (e) {
        send({ t: 'error', v: aiErrorMessage(e) });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

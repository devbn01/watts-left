import type { DataPack } from '../../../shared/insights';
import { runAnthropic } from './anthropic';
import type { AiConfig } from './config';
import { runOpenAI } from './openai';
import { runOpenRouter } from './openrouter';
import type { Send } from './stream';
import type { ChatTurn } from './validate';

export interface RunOptions {
  config: AiConfig;
  pack: DataPack;
  turns: ChatTurn[];
  /** Whether the calculators are offered. */
  tools: boolean;
  /** Whether this is a chat where the model may draw charts by running code, where the provider allows it. */
  charts: boolean;
  maxTokens: number;
  send: Send;
  signal?: AbortSignal;
}

/** Runs one answer on the configured provider, streaming text through `send`. Returns the full text. */
export function runAi(options: RunOptions) {
  switch (options.config.provider) {
    case 'openai':
      return runOpenAI(options);
    case 'openrouter':
      return runOpenRouter(options);
    default:
      return runAnthropic(options);
  }
}

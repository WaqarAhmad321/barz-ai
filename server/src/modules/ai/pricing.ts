import type { AiMessage } from "../../core/integrations/ai.js";

interface Price {
  input: number;
  output: number;
  cache_read: number;
  cache_write_5m: number;
  cache_write_1h: number;
}

// USD per million tokens.
const PRICES: Record<string, Price> = {
  "claude-sonnet-5-5": {
    input: 2,
    output: 10,
    cache_read: 0.2,
    cache_write_5m: 2.5,
    cache_write_1h: 4,
  },
  "claude-opus-5-5": {
    input: 4,
    output: 20,
    cache_read: 0.2,
    cache_write_5m: 5,
    cache_write_1h: 8,
  },
  "claude-haiku-5-5": {
    input: 0.1,
    output: 0.5,
    cache_read: 0.01,
    cache_write_5m: 0.125,
    cache_write_1h: 0.2,
  },
};

// An unknown serving model (a new fallback) is charged at the most expensive row.
const MOST_EXPENSIVE: Price = PRICES["claude-opus-5-5"] ?? {
  input: 4,
  output: 20,
  cache_read: 0.2,
  cache_write_5m: 5,
  cache_write_1h: 8,
};

const MICRO_PER_USD = 1_000_000;
const TOKENS_PER_MILLION = 1_000_000;
const CHARACTERS_PER_TOKEN = 3;

export function priceOf(model: string): Price {
  return PRICES[model] ?? MOST_EXPENSIVE;
}

export function hasPrice(model: string): boolean {
  return model in PRICES;
}

// The most a call can cost: its input at full price plus its whole output allowance.
export function maxCostMicroUsd(model: string, inputCharacters: number, maxTokens: number): number {
  const price = priceOf(model);
  const usd =
    ((inputCharacters / CHARACTERS_PER_TOKEN) * price.input + maxTokens * price.output) /
    TOKENS_PER_MILLION;
  return Math.ceil(usd * MICRO_PER_USD);
}

export interface TokenUsage {
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
}

interface UsageLike {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_creation?: {
    ephemeral_5m_input_tokens?: number;
    ephemeral_1h_input_tokens?: number;
  } | null;
}

function costOfUsage(model: string, usage: UsageLike): number {
  const price = priceOf(model);
  const fiveMinute =
    usage.cache_creation?.ephemeral_5m_input_tokens ?? usage.cache_creation_input_tokens ?? 0;
  const oneHour = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  return (
    (usage.input_tokens * price.input +
      usage.output_tokens * price.output +
      (usage.cache_read_input_tokens ?? 0) * price.cache_read +
      fiveMinute * price.cache_write_5m +
      oneHour * price.cache_write_1h) /
    TOKENS_PER_MILLION
  );
}

// Sums every model that served the call (a fallback adds an iteration) at its own price.
export function actualCost(message: AiMessage): { micro_usd: number; usage: TokenUsage } {
  const usage = message.usage;
  const iterations = usage.iterations ?? [];
  const usd =
    iterations.length > 0
      ? iterations.reduce((sum, entry) => {
          const model =
            "model" in entry && typeof entry.model === "string" ? entry.model : message.model;
          return sum + costOfUsage(model, entry);
        }, 0)
      : costOfUsage(message.model, usage);
  return {
    micro_usd: Math.ceil(usd * MICRO_PER_USD),
    usage: {
      input: usage.input_tokens,
      output: usage.output_tokens,
      cache_read: usage.cache_read_input_tokens ?? 0,
      cache_write: usage.cache_creation_input_tokens ?? 0,
    },
  };
}

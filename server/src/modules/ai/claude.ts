import { createHash } from "node:crypto";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { BetaTextBlockParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { z } from "zod";
import type { CoreServices } from "../../app.js";
import { AppError } from "../../core/http/errors.js";
import {
  AiUnavailableError,
  toAiError,
  type AiMessage,
  type AiPromptKind,
  type AiRequest,
} from "../../core/integrations/ai.js";
import type { AiModel } from "../../config.js";
import type { Budget } from "./budget.js";
import { BASE_SYSTEM } from "./prompts/base.js";
import type { Effort } from "./prompts/tools.js";
import { actualCost, maxCostMicroUsd, type TokenUsage } from "./pricing.js";

const OUTPUT_RETRY_FACTOR = 1.5;
const USER_HASH_CHARS = 32;

export class AiRefusedError extends AppError {
  constructor() {
    super(
      "ai_refused",
      "I can't write that one. Rap can be raw and explicit, but I won't write hate or go after real people.",
    );
  }
}

export class AiInvalidOutputError extends AppError {
  constructor() {
    super("ai_invalid_output", "The co-writer's answer came back malformed. Try again.");
  }
}

export interface Spend {
  micro_usd: number;
  usage: TokenUsage;
}

export interface StructuredCall<Schema extends z.ZodType> {
  readonly kind: AiPromptKind;
  readonly userId: string;
  readonly system: readonly string[];
  readonly user: string;
  // Text ahead of `user` that several calls share; it carries a cache breakpoint of its own.
  readonly context?: string;
  readonly schema: Schema;
  readonly effort: Effort;
  readonly max_tokens: number;
  readonly timeout_ms: number;
  readonly model?: AiModel;
  readonly signal?: AbortSignal;
  readonly assistant?: string;
  readonly repair?: string;
}

export function hashedUser(userId: string): string {
  return createHash("sha256").update(`barz-ai:${userId}`).digest("hex").slice(0, USER_HASH_CHARS);
}

// The fixed system blocks carry cache breakpoints, so every user shares the cached prefix.
export function systemBlocks(extra: readonly string[]): BetaTextBlockParam[] {
  return [BASE_SYSTEM, ...extra].map((text) => ({
    type: "text" as const,
    text,
    cache_control: { type: "ephemeral" as const, ttl: "1h" as const },
  }));
}

export function textOf(message: AiMessage): string {
  return message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
}

function addSpend(total: Spend, message: AiMessage): Spend {
  const cost = actualCost(message);
  return {
    micro_usd: total.micro_usd + cost.micro_usd,
    usage: {
      input: total.usage.input + cost.usage.input,
      output: total.usage.output + cost.usage.output,
      cache_read: total.usage.cache_read + cost.usage.cache_read,
      cache_write: total.usage.cache_write + cost.usage.cache_write,
    },
  };
}

export const NO_SPEND: Spend = {
  micro_usd: 0,
  usage: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
};

export function createClaude(core: CoreServices, budget: Budget) {
  const client = core.ai;

  // Holds the call's most expensive outcome while it runs, then books what it actually cost.
  async function charged<T>(
    userId: string,
    kind: AiPromptKind,
    maxMicro: number,
    run: () => Promise<{ value: T; spend: Spend }>,
  ): Promise<{ value: T; spend: Spend }> {
    if (!client.available) {
      throw new AiUnavailableError("unconfigured");
    }
    const reservation = await budget.reserve(userId, maxMicro, core.clock.now());
    try {
      const result = await run();
      await budget.settle(reservation, kind, result.spend.micro_usd);
      return result;
    } catch (error) {
      await budget.release(reservation);
      throw error;
    }
  }

  async function finalMessage(
    request: AiRequest,
    kind: AiPromptKind,
    timeout_ms: number,
    signal?: AbortSignal,
    model?: AiModel,
  ) {
    try {
      return await client
        .stream(request, {
          kind,
          timeout_ms,
          ...(signal === undefined ? {} : { signal }),
          ...(model === undefined ? {} : { model }),
        })
        .finalMessage();
    } catch (error) {
      throw toAiError(error);
    }
  }

  // The most a structured call can cost, for a hold that covers several calls.
  function maxCost(call: {
    system: readonly string[];
    user: string;
    output_tokens: number;
    model?: AiModel;
  }): number {
    const inputCharacters = BASE_SYSTEM.length + call.system.join("").length + call.user.length;
    return maxCostMicroUsd(call.model ?? client.model, inputCharacters, call.output_tokens);
  }

  async function parsedAnswer<Schema extends z.ZodType>(
    call: StructuredCall<Schema>,
  ): Promise<{
    value: { output: z.output<Schema>; text: string; model: string };
    spend: Spend;
  }> {
    const format = zodOutputFormat(call.schema);
    const messages: AiRequest["messages"] = [
      {
        role: "user",
        content:
          call.context === undefined
            ? call.user
            : [
                { type: "text", text: call.context, cache_control: { type: "ephemeral" } },
                { type: "text", text: call.user },
              ],
      },
    ];
    if (call.assistant !== undefined && call.repair !== undefined) {
      messages.push(
        { role: "assistant", content: call.assistant },
        { role: "user", content: call.repair },
      );
    }
    let spend = NO_SPEND;
    let maxTokens = call.max_tokens;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const message = await finalMessage(
        {
          max_tokens: maxTokens,
          system: systemBlocks(call.system),
          messages,
          thinking: { type: "adaptive" },
          output_config: {
            effort: call.effort,
            format: { type: "json_schema", schema: format.schema },
          },
          metadata: { user_id: hashedUser(call.userId) },
        },
        call.kind,
        call.timeout_ms,
        call.signal,
        call.model,
      );
      spend = addSpend(spend, message);
      if (message.stop_reason === "refusal") {
        throw new AiRefusedError();
      }
      if (message.stop_reason === "max_tokens") {
        maxTokens = Math.round(maxTokens * OUTPUT_RETRY_FACTOR);
        continue;
      }
      let raw: unknown;
      try {
        raw = JSON.parse(textOf(message));
      } catch {
        continue;
      }
      const parsed = call.schema.safeParse(raw);
      if (parsed.success) {
        return {
          value: { output: parsed.data, text: textOf(message), model: message.model },
          spend,
        };
      }
    }
    throw new AiInvalidOutputError();
  }

  return {
    // Read live, so a client that goes offline is seen at once.
    get available() {
      return client.available;
    },
    model: client.model,
    provider: client.provider,
    charged,
    finalMessage,

    // The raw stream, for chat: the caller reads its events and maps failures with toAiError.
    open(request: AiRequest, kind: AiPromptKind, timeout_ms: number, signal: AbortSignal) {
      return client.stream(request, { kind, timeout_ms, signal });
    },

    maxCost,

    // A structured answer parsed with its schema (bounds included), retried once.
    async structured<Schema extends z.ZodType>(call: StructuredCall<Schema>) {
      return charged(
        call.userId,
        call.kind,
        maxCost({ ...call, output_tokens: call.max_tokens * 2 }),
        () => parsedAnswer(call),
      );
    },

    // The same call under a hold the caller made and settles (the writer loop's one reservation).
    async structuredUnderHold<Schema extends z.ZodType>(call: StructuredCall<Schema>) {
      if (!client.available) {
        throw new AiUnavailableError("unconfigured");
      }
      return parsedAnswer(call);
    },
  };
}

export type Claude = ReturnType<typeof createClaude>;

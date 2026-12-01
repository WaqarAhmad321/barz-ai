import { describe, expect, it } from "vitest";
import type { AiMessage } from "../../core/integrations/ai.js";
import { actualCost, maxCostMicroUsd } from "./pricing.js";

function message(model: string, usage: Partial<AiMessage["usage"]>): AiMessage {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model,
    content: [],
    container: null,
    context_management: null,
    diagnostics: null,
    stop_details: null,
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: {
      input_tokens: 0,
      output_tokens: 0,
      cache_creation: null,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      fallback_credit: null,
      inference_geo: null,
      iterations: null,
      output_tokens_details: null,
      server_tool_use: null,
      service_tier: "standard",
      speed: null,
      ...usage,
    },
  };
}

describe("pricing", () => {
  it("charges Sonnet input, output and cache reads at their own rates", () => {
    const cost = actualCost(
      message("claude-sonnet-5-5", {
        input_tokens: 1_000_000,
        output_tokens: 100_000,
        cache_read_input_tokens: 1_000_000,
      }),
    );
    expect(cost.micro_usd).toBe(2_000_000 + 1_000_000 + 200_000);
    expect(cost.usage).toEqual({
      input: 1_000_000,
      output: 100_000,
      cache_read: 1_000_000,
      cache_write: 0,
    });
  });

  it("splits cache writes by TTL", () => {
    const cost = actualCost(
      message("claude-opus-5-5", {
        cache_creation_input_tokens: 2_000_000,
        cache_creation: {
          ephemeral_5m_input_tokens: 1_000_000,
          ephemeral_1h_input_tokens: 1_000_000,
        },
      }),
    );
    expect(cost.micro_usd).toBe(5_000_000 + 8_000_000);
  });

  it("prices each model that served a fallback, and an unknown model at the top rate", () => {
    const fallback = actualCost(
      message("claude-sonnet-5-5", {
        iterations: [
          {
            type: "message",
            model: "claude-opus-5-5",
            input_tokens: 1_000_000,
            output_tokens: 0,
            cache_creation: null,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 0,
          },
          {
            type: "message",
            model: "claude-sonnet-5-5",
            input_tokens: 1_000_000,
            output_tokens: 0,
            cache_creation: null,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 0,
          },
        ],
      }),
    );
    expect(fallback.micro_usd).toBe(4_000_000 + 2_000_000);
    expect(actualCost(message("claude-new-model", { output_tokens: 1_000_000 })).micro_usd).toBe(
      20_000_000,
    );
  });

  it("reserves the input estimate plus the whole output allowance", () => {
    expect(maxCostMicroUsd("claude-sonnet-5-5", 3_000_000, 100_000)).toBe(2_000_000 + 1_000_000);
  });
});

import Anthropic from "@anthropic-ai/sdk";
import type { AiProvider } from "@barz/shared";
import type { AppConfig } from "../../config.js";
import { ServiceUnavailableError } from "../http/errors.js";
import type { IntegrationStatus } from "./availability.js";

const SDK_MAX_RETRIES = 2;

export interface AiMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AiTextRequest {
  system: string;
  messages: readonly AiMessage[];
  maxOutputTokens: number;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface AiTextResult {
  text: string;
  usage: AiUsage;
}

export interface AiClient {
  readonly provider: AiProvider;
  readonly status: IntegrationStatus;
  generateText(request: AiTextRequest): Promise<AiTextResult>;
}

export class AiUnavailableError extends ServiceUnavailableError {
  constructor(options: { cause?: unknown } = {}) {
    super(
      "ai_unavailable",
      "The AI co-writer is unavailable right now. Try again in a minute.",
      options,
    );
  }
}

function unconfiguredAiClient(provider: AiProvider): AiClient {
  return {
    provider,
    status: "unconfigured",
    generateText: () => Promise.reject(new AiUnavailableError()),
  };
}

function anthropicClient(ai: AppConfig["ai"], apiKey: string): AiClient {
  let sdk: Anthropic | undefined;
  const client = () =>
    (sdk ??= new Anthropic({ apiKey, timeout: ai.timeoutMs, maxRetries: SDK_MAX_RETRIES }));
  return {
    provider: "anthropic",
    status: "ok",
    async generateText(request) {
      const message = await client().messages.create({
        model: ai.model,
        max_tokens: request.maxOutputTokens,
        system: request.system,
        messages: request.messages.map(({ role, content }) => ({ role, content })),
      });
      return {
        text: message.content
          .flatMap((block) => (block.type === "text" ? [block.text] : []))
          .join(""),
        usage: {
          inputTokens: message.usage.input_tokens,
          outputTokens: message.usage.output_tokens,
        },
      };
    },
  };
}

// The deterministic stub (AI_PROVIDER=stub) lands with core's ai-stub.ts; until then it reports
// itself unconfigured like a missing key.
export function createAiClient(ai: AppConfig["ai"]): AiClient {
  if (ai.provider === "anthropic" && ai.apiKey !== null) {
    return anthropicClient(ai, ai.apiKey);
  }
  return unconfiguredAiClient(ai.provider);
}

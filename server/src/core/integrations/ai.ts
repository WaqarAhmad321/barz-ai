import Anthropic from "@anthropic-ai/sdk";
import type { BetaMessageStream } from "@anthropic-ai/sdk/lib/BetaMessageStream";
import type { BetaMessageStreamParams } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { AiProvider } from "@barz/shared";
import type { AiModel, AppConfig } from "../../config.js";
import { AppError, ServiceUnavailableError } from "../http/errors.js";
import type { Logger } from "../logger.js";
import { createStubAiClient } from "./ai-stub.js";

const SDK_MAX_RETRIES = 2;
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
const DEFAULT_RETRY_AFTER_SECONDS = 30;

export const AI_PROMPT_KINDS = [
  "chat",
  "rewrite",
  "punchline",
  "metaphor",
  "continue",
  "hook",
  "chorus",
  "bridge",
  "verse",
  "titles",
  "concept",
  "structure",
  "feedback",
  "flow_feedback",
  "rhymes",
  "chat_summary",
  "rank_beats",
  "delivery_feedback",
  "mix_advice",
  "pocket_parse",
  "writer_plan",
  "writer_draft",
  "writer_judge",
  "writer_rewrite",
] as const;
export type AiPromptKind = (typeof AI_PROMPT_KINDS)[number];

export type AiRequest = Omit<BetaMessageStreamParams, "model" | "stream" | "betas" | "fallbacks">;

export interface AiCallOptions {
  // Read by the stub to pick its canned answer; never sent upstream.
  kind: AiPromptKind;
  // Overrides the configured model for this call (the writer loop's judge).
  model?: AiModel;
  signal?: AbortSignal;
  timeout_ms?: number;
  max_retries?: number;
}

export type AiStream = BetaMessageStream;
export type AiMessage = Anthropic.Beta.Messages.BetaMessage;

export interface AiClient {
  readonly provider: AiProvider;
  readonly model: AiModel;
  readonly available: boolean;
  stream(request: AiRequest, options: AiCallOptions): AiStream;
}

export type AiUnavailableReason =
  "unconfigured" | "timeout" | "overloaded" | "rate_limited" | "connection" | "server";

export class AiUnavailableError extends ServiceUnavailableError {
  readonly reason: AiUnavailableReason;
  readonly retryAfterSeconds: number;

  constructor(
    reason: AiUnavailableReason,
    options: { cause?: unknown; retryAfterSeconds?: number } = {},
  ) {
    const retryAfterSeconds = options.retryAfterSeconds ?? DEFAULT_RETRY_AFTER_SECONDS;
    super("ai_unavailable", "The AI co-writer is unavailable right now. Try again in a minute.", {
      cause: options.cause,
      headers: { "Retry-After": String(retryAfterSeconds) },
    });
    this.reason = reason;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function retryAfterOf(error: InstanceType<typeof Anthropic.APIError>): number | undefined {
  const header = error.headers?.get("retry-after");
  if (header === null || header === undefined || !/^\d+$/.test(header)) {
    return undefined;
  }
  return Math.max(1, Number(header));
}

function unavailable(
  reason: AiUnavailableReason,
  error: InstanceType<typeof Anthropic.APIError>,
): AiUnavailableError {
  const retryAfterSeconds = retryAfterOf(error);
  return new AiUnavailableError(reason, {
    cause: error,
    ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
  });
}

type SdkApiError = InstanceType<typeof Anthropic.APIError>;
type AnthropicErrorType = NonNullable<SdkApiError["type"]>;

function isSdkApiError(error: unknown): error is SdkApiError {
  return error instanceof Anthropic.APIError;
}

// The SDK throws a status-less APIError for an SSE `error` event; its type says what failed.
const STREAM_ERROR_REASONS: ReadonlyMap<AnthropicErrorType, AiUnavailableReason> = new Map([
  ["overloaded_error", "overloaded"],
  ["rate_limit_error", "rate_limited"],
  ["api_error", "server"],
  ["timeout_error", "timeout"],
]);

function streamErrorReason(error: SdkApiError): AiUnavailableReason | undefined {
  if (error.status !== undefined || error.type === null) {
    return undefined;
  }
  return STREAM_ERROR_REASONS.get(error.type);
}

const AI_REQUEST_FAILED = new AppError(
  "internal_error",
  "Something went wrong on our side. Try again in a moment.",
);

// Timeouts, connection failures, 429, 529, 5xx and their mid-stream error events are Claude being
// unavailable (503); auth and request errors are our bug (500, logged by the caller with the cause).
export function toAiError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return unavailable("timeout", error);
  }
  if (error instanceof Anthropic.APIUserAbortError) {
    return unavailable("timeout", error);
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return unavailable("connection", error);
  }
  if (error instanceof Anthropic.RateLimitError) {
    return unavailable("rate_limited", error);
  }
  if (error instanceof Anthropic.InternalServerError) {
    return unavailable(error.status === 529 ? "overloaded" : "server", error);
  }
  if (isSdkApiError(error)) {
    const reason = streamErrorReason(error);
    if (reason !== undefined) {
      return unavailable(reason, error);
    }
  }
  return AI_REQUEST_FAILED;
}

function unconfiguredClient(provider: AiProvider, model: AiModel): AiClient {
  return {
    provider,
    model,
    available: false,
    stream() {
      throw new AiUnavailableError("unconfigured");
    },
  };
}

function anthropicClient(ai: AppConfig["ai"], apiKey: string): AiClient {
  let sdk: Anthropic | undefined;
  const client = () =>
    (sdk ??= new Anthropic({ apiKey, timeout: ai.timeoutMs, maxRetries: SDK_MAX_RETRIES }));
  return {
    provider: "anthropic",
    model: ai.model,
    available: true,
    stream(request, options) {
      return client().beta.messages.stream(
        {
          ...request,
          model: options.model ?? ai.model,
          betas: [FALLBACK_BETA],
          fallbacks: "default",
        },
        {
          timeout: options.timeout_ms ?? ai.timeoutMs,
          maxRetries: options.max_retries ?? SDK_MAX_RETRIES,
          ...(options.signal === undefined ? {} : { signal: options.signal }),
        },
      );
    },
  };
}

export interface AiClientDeps {
  ai: AppConfig["ai"];
  logger: Logger;
}

export function createAiClient({ ai, logger }: AiClientDeps): AiClient {
  if (ai.provider === "stub") {
    return createStubAiClient(ai.model);
  }
  if (ai.apiKey === null) {
    logger.warn("ANTHROPIC_API_KEY is unset; the AI co-writer reports itself unavailable");
    return unconfiguredClient(ai.provider, ai.model);
  }
  return anthropicClient(ai, ai.apiKey);
}

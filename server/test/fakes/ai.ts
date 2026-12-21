import Anthropic from "@anthropic-ai/sdk";
import type { AiModel } from "../../src/config.js";
import {
  AiUnavailableError,
  type AiCallOptions,
  type AiClient,
  type AiPromptKind,
  type AiRequest,
  type AiStream,
} from "../../src/core/integrations/ai.js";
import { createStubAiClient } from "../../src/core/integrations/ai-stub.js";

export interface AiCall {
  request: AiRequest;
  options: AiCallOptions;
}

// Builds on the AI_PROVIDER=stub client, so journeys and the e2e stack share one behaviour.
export class FakeAiClient implements AiClient {
  readonly provider = "stub";
  readonly model: AiModel = "claude-sonnet-5-5";
  available = true;
  readonly calls: AiCall[] = [];
  private readonly scripted = new Map<AiPromptKind, string[]>();
  private readonly delays = new Map<AiPromptKind, number>();
  private readonly stub = createStubAiClient(this.model, (kind) =>
    this.scripted.get(kind)?.shift(),
  );

  // The next answers for `kind`, in order, as JSON text; the stub's own answer comes after them.
  answerNext(kind: AiPromptKind, ...answers: unknown[]): void {
    const queue = this.scripted.get(kind) ?? [];
    queue.push(...answers.map((answer) => JSON.stringify(answer)));
    this.scripted.set(kind, queue);
  }

  // Every answer for `kind` arrives after `ms`, or fails as an abort when the caller's signal fires.
  delay(kind: AiPromptKind, ms: number): void {
    this.delays.set(kind, ms);
  }

  clearAnswers(): void {
    this.scripted.clear();
    this.delays.clear();
  }

  stream(request: AiRequest, options: AiCallOptions): AiStream {
    this.calls.push({ request, options });
    if (!this.available) {
      throw new AiUnavailableError("unconfigured");
    }
    const stream = this.stub.stream(request, options);
    const ms = this.delays.get(options.kind);
    if (ms === undefined) {
      return stream;
    }
    const answer = stream.finalMessage.bind(stream);
    const signal = options.signal;
    stream.finalMessage = () =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          answer().then(resolve, reject);
        }, ms);
        signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new Anthropic.APIUserAbortError());
        });
      });
    return stream;
  }
}

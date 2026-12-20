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
  private readonly stub = createStubAiClient(this.model, (kind) =>
    this.scripted.get(kind)?.shift(),
  );

  // The next answers for `kind`, in order, as JSON text; the stub's own answer comes after them.
  answerNext(kind: AiPromptKind, ...answers: unknown[]): void {
    const queue = this.scripted.get(kind) ?? [];
    queue.push(...answers.map((answer) => JSON.stringify(answer)));
    this.scripted.set(kind, queue);
  }

  clearAnswers(): void {
    this.scripted.clear();
  }

  stream(request: AiRequest, options: AiCallOptions): AiStream {
    this.calls.push({ request, options });
    if (!this.available) {
      throw new AiUnavailableError("unconfigured");
    }
    return this.stub.stream(request, options);
  }
}

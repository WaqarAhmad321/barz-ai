import type { AiModel } from "../../src/config.js";
import {
  AiUnavailableError,
  type AiCallOptions,
  type AiClient,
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
  private readonly stub = createStubAiClient(this.model);

  stream(request: AiRequest, options: AiCallOptions): AiStream {
    this.calls.push({ request, options });
    if (!this.available) {
      throw new AiUnavailableError("unconfigured");
    }
    return this.stub.stream(request, options);
  }
}

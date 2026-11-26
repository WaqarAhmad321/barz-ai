import type { AiProvider } from "@barz/shared";
import type { AiClient, AiTextRequest, AiTextResult } from "../../src/core/integrations/ai.js";
import type { IntegrationStatus } from "../../src/core/integrations/availability.js";

export class FakeAiClient implements AiClient {
  readonly provider: AiProvider = "stub";
  status: IntegrationStatus = "ok";
  readonly requests: AiTextRequest[] = [];
  private readonly scripted: AiTextResult[] = [];

  respondWith(...results: AiTextResult[]): void {
    this.scripted.push(...results);
  }

  generateText(request: AiTextRequest): Promise<AiTextResult> {
    this.requests.push(request);
    const next = this.scripted.shift();
    if (next === undefined) {
      return Promise.reject(
        new Error("FakeAiClient has no scripted response. Call respondWith() in the test first."),
      );
    }
    return Promise.resolve(next);
  }
}

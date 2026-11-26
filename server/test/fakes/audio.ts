import type { z } from "zod";
import type {
  AudioClient,
  AudioHealth,
  AudioRequestOptions,
} from "../../src/core/integrations/audio-service.js";

export interface AudioCall {
  path: string;
  body: unknown;
  options: AudioRequestOptions;
}

export class FakeAudioClient implements AudioClient {
  healthState: AudioHealth = "ok";
  readonly calls: AudioCall[] = [];
  private readonly scripted = new Map<string, unknown[]>();

  respond(path: string, ...answers: unknown[]): void {
    this.scripted.set(path, [...(this.scripted.get(path) ?? []), ...answers]);
  }

  request<Schema extends z.ZodType>(
    path: string,
    body: unknown,
    schema: Schema,
    options: AudioRequestOptions = {},
  ): Promise<z.output<Schema>> {
    this.calls.push({ path, body, options });
    const answer = this.scripted.get(path)?.shift();
    if (answer === undefined) {
      return Promise.reject(
        new Error(`FakeAudioClient has no answer for ${path}. Call respond() in the test first.`),
      );
    }
    if (answer instanceof Error) {
      return Promise.reject(answer);
    }
    return Promise.resolve(schema.parse(answer));
  }

  health(): Promise<AudioHealth> {
    return Promise.resolve(this.healthState);
  }
}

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

// An answer can depend on the request, for example to write the output files it names.
export type AudioAnswer = (body: unknown) => unknown;

function isAnswer(value: unknown): value is AudioAnswer {
  return typeof value === "function";
}

export class FakeAudioClient implements AudioClient {
  healthState: AudioHealth = "ok";
  readonly calls: AudioCall[] = [];
  private readonly scripted = new Map<string, unknown[]>();

  private readonly standing = new Map<string, unknown>();

  respond(path: string, ...answers: unknown[]): void {
    this.scripted.set(path, [...(this.scripted.get(path) ?? []), ...answers]);
  }

  // The answer for every call once the one-off answers for that path are used up.
  always(path: string, answer: unknown): void {
    this.standing.set(path, answer);
  }

  request<Schema extends z.ZodType>(
    path: string,
    body: unknown,
    schema: Schema,
    options: AudioRequestOptions = {},
  ): Promise<z.output<Schema>> {
    this.calls.push({ path, body, options });
    const scripted = this.scripted.get(path)?.shift() ?? this.standing.get(path);
    const answer = isAnswer(scripted) ? scripted(body) : scripted;
    if (answer === undefined) {
      return Promise.reject(
        new Error(`FakeAudioClient has no answer for ${path}. Call respond() in the test first.`),
      );
    }
    return Promise.resolve(answer).then((resolved) => {
      if (resolved instanceof Error) {
        throw resolved;
      }
      return schema.parse(resolved);
    });
  }

  health(): Promise<AudioHealth> {
    return Promise.resolve(this.healthState);
  }
}

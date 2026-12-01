import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { AppConfig } from "../../config.js";
import type { Clock } from "../clock.js";
import { ServiceUnavailableError } from "../http/errors.js";
import type { Logger } from "../logger.js";

const HEALTH_TIMEOUT_MS = 2_000;
const API_PATH_PREFIX = "/v1/";
const BUSY_STATUS = 503;
const MS_PER_SECOND = 1_000;

export interface AudioRequestOptions {
  // GET calls send no body; everything else is a JSON POST.
  method?: "GET" | "POST";
  timeoutMs?: number;
  requestId?: string;
  jobId?: string;
  // The artist the call is made for: test-only fault injection arms faults per artist.
  userId?: string;
}

export type AudioHealth = "ok" | "fail";

export interface AudioClient {
  request<Schema extends z.ZodType>(
    path: string,
    body: unknown,
    schema: Schema,
    options?: AudioRequestOptions,
  ): Promise<z.output<Schema>>;
  health(): Promise<AudioHealth>;
}

export class AudioUnavailableError extends ServiceUnavailableError {
  constructor(options: { cause?: unknown } = {}) {
    super(
      "audio_service_unavailable",
      "Audio processing is unavailable right now. Try again in a minute.",
      options,
    );
  }
}

export class AudioBusyError extends AudioUnavailableError {
  readonly retryAfterMs: number;

  constructor(retryAfterMs: number) {
    super();
    this.retryAfterMs = retryAfterMs;
  }
}

export class AudioRejectedError extends Error {
  readonly serviceCode: string;
  readonly httpStatus: number | null;

  constructor(serviceCode: string, httpStatus: number | null) {
    super(`The audio service rejected the call with ${serviceCode}.`);
    this.name = "AudioRejectedError";
    this.serviceCode = serviceCode;
    this.httpStatus = httpStatus;
  }
}

async function discardBody(response: Response): Promise<void> {
  if (!response.bodyUsed) {
    await response.body?.cancel();
  }
}

async function problemCodeOf(response: Response): Promise<string | null> {
  const body: unknown = await response.json().catch(() => null);
  if (
    typeof body === "object" &&
    body !== null &&
    "code" in body &&
    typeof body.code === "string"
  ) {
    return body.code;
  }
  return null;
}

function retryAfterMs(header: string | null): number | null {
  if (header === null || !/^\d+$/.test(header)) {
    return null;
  }
  return Number(header) * MS_PER_SECOND;
}

export interface AudioClientDeps {
  audio: AppConfig["audio"];
  clock: Clock;
  logger: Logger;
}

export function createAudioClient({ audio, clock, logger }: AudioClientDeps): AudioClient {
  const baseUrl = new URL(audio.url);

  async function send(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    if (!path.startsWith(API_PATH_PREFIX)) {
      throw new Error(`Audio service paths start with ${API_PATH_PREFIX}; got ${path}.`);
    }
    try {
      return await fetch(new URL(path, baseUrl), {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new AudioUnavailableError({ cause: error });
    }
  }

  return {
    async request(path, body, schema, options = {}) {
      const timeoutMs = options.timeoutMs ?? audio.timeoutMs;
      const get = options.method === "GET";
      const headers: Record<string, string> = {
        ...(get ? {} : { "Content-Type": "application/json" }),
        Accept: "application/json",
        "X-Audio-Token": audio.token,
        "X-Request-Id": options.requestId ?? randomUUID(),
        "X-Deadline-Ms": String(clock.now().getTime() + timeoutMs),
      };
      if (options.jobId !== undefined) {
        headers["X-Job-Id"] = options.jobId;
      }
      const response = await send(
        path,
        get ? { method: "GET", headers } : { method: "POST", headers, body: JSON.stringify(body) },
        timeoutMs,
      );
      if (response.status === BUSY_STATUS) {
        const wait = retryAfterMs(response.headers.get("retry-after"));
        if (wait !== null && (await problemCodeOf(response)) === "busy") {
          throw new AudioBusyError(wait);
        }
      }
      if (response.status >= 500) {
        await discardBody(response);
        throw new AudioUnavailableError();
      }
      if (response.status >= 400) {
        throw new AudioRejectedError(
          (await problemCodeOf(response)) ?? "audio_rejected",
          response.status,
        );
      }
      const parsed = schema.safeParse(await response.json().catch(() => undefined));
      if (!parsed.success) {
        logger.error(
          { path, issues: parsed.error.issues.length },
          "audio service response failed its schema",
        );
        throw new AudioRejectedError("audio_response_invalid", response.status);
      }
      return parsed.data;
    },

    async health() {
      try {
        const response = await send(
          `${API_PATH_PREFIX}health`,
          { headers: { "X-Audio-Token": audio.token, Accept: "application/json" } },
          HEALTH_TIMEOUT_MS,
        );
        await discardBody(response);
        return response.ok ? "ok" : "fail";
      } catch (error) {
        if (error instanceof AudioUnavailableError) {
          return "fail";
        }
        throw error;
      }
    },
  };
}

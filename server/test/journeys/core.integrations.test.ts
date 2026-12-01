import { once } from "node:events";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  AudioBusyError,
  AudioRejectedError,
  AudioUnavailableError,
  createAudioClient,
  type AudioClient,
} from "../../src/core/integrations/audio-service.js";
import { createLogger } from "../../src/core/logger.js";
import { FakeClock } from "../fakes/clock.js";
import { captureLogger } from "../support/fixtures.js";

const TOKEN = "test-only-audio-token-0123456789abcdef";
const PER_CALL_TIMEOUT_MS = 300;

interface Reply {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
  delayMs?: number;
}

const replies = new Map<string, Reply>();
const seenHeaders: IncomingHttpHeaders[] = [];
const seenMethods: string[] = [];
let stub: Server;
let client: AudioClient;
const clock = new FakeClock(new Date("2026-11-26T10:00:00.000Z"));

beforeAll(async () => {
  stub = createServer((req, res) => {
    seenHeaders.push(req.headers);
    seenMethods.push(req.method ?? "");
    const reply = replies.get(req.url ?? "") ?? { status: 404, body: { code: "not_found" } };
    setTimeout(() => {
      res.writeHead(reply.status, { "Content-Type": "application/json", ...reply.headers });
      res.end(reply.body === undefined ? "" : JSON.stringify(reply.body));
    }, reply.delayMs ?? 0);
  });
  stub.listen(0, "127.0.0.1");
  await once(stub, "listening");
  const address = stub.address();
  if (address === null || typeof address === "string") {
    throw new Error("The stub audio service has no port.");
  }
  client = createAudioClient({
    audio: {
      url: `http://127.0.0.1:${address.port}`,
      token: TOKEN,
      timeoutMs: 5_000,
      faultInjection: false,
    },
    clock,
    logger: createLogger("silent"),
  });
});

afterAll(async () => {
  stub.closeAllConnections();
  stub.close();
  await once(stub, "close");
});

const tempo = z.object({ bpm: z.number() });

describe("J-CORE-15 audio-service client", () => {
  it("sends the token, request id, job id and an absolute deadline, and parses with the caller's schema", async () => {
    replies.set("/v1/analysis/tempo", { status: 200, body: { bpm: 92 } });
    const result = await client.request("/v1/analysis/tempo", { input_key: "k" }, tempo, {
      timeoutMs: 1_000,
      requestId: "req-audio-0001",
      jobId: "job-1",
    });
    expect(result).toEqual({ bpm: 92 });
    const headers = seenHeaders.at(-1);
    expect(headers?.["x-audio-token"]).toBe(TOKEN);
    expect(headers?.["x-request-id"]).toBe("req-audio-0001");
    expect(headers?.["x-job-id"]).toBe("job-1");
    expect(headers?.["x-deadline-ms"]).toBe(String(clock.now().getTime() + 1_000));
  });

  it("makes a GET without a body when asked", async () => {
    replies.set("/v1/dsp/version", { status: 200, body: { bpm: 90 } });
    expect(await client.request("/v1/dsp/version", undefined, tempo, { method: "GET" })).toEqual({
      bpm: 90,
    });
    expect(seenMethods.at(-1)).toBe("GET");
    expect(seenHeaders.at(-1)?.["content-type"]).toBeUndefined();
  });

  it("turns 503 busy with Retry-After into AudioBusyError with the wait", async () => {
    replies.set("/v1/busy", {
      status: 503,
      body: { code: "busy" },
      headers: { "Retry-After": "5" },
    });
    const error = await client.request("/v1/busy", {}, tempo).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AudioBusyError);
    expect(error instanceof AudioBusyError ? error.retryAfterMs : null).toBe(5_000);
  });

  it("turns a 5xx, a refused connection and a timeout into AudioUnavailableError", async () => {
    replies.set("/v1/broken", { status: 500, body: { code: "internal_error" } });
    await expect(client.request("/v1/broken", {}, tempo)).rejects.toBeInstanceOf(
      AudioUnavailableError,
    );

    replies.set("/v1/slow", { status: 200, body: { bpm: 1 }, delayMs: PER_CALL_TIMEOUT_MS * 3 });
    await expect(
      client.request("/v1/slow", {}, tempo, { timeoutMs: PER_CALL_TIMEOUT_MS }),
    ).rejects.toBeInstanceOf(AudioUnavailableError);

    const refused = createAudioClient({
      audio: { url: "http://127.0.0.1:9", token: TOKEN, timeoutMs: 1_000, faultInjection: false },
      clock,
      logger: createLogger("silent"),
    });
    await expect(refused.request("/v1/any", {}, tempo)).rejects.toBeInstanceOf(
      AudioUnavailableError,
    );
    expect(await refused.health()).toBe("fail");
  });

  it("turns a 4xx problem into AudioRejectedError with the service's code", async () => {
    replies.set("/v1/unreadable", { status: 422, body: { code: "audio_unreadable" } });
    const error = await client
      .request("/v1/unreadable", {}, tempo)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AudioRejectedError);
    expect(error instanceof AudioRejectedError ? error.serviceCode : null).toBe("audio_unreadable");
  });

  it("rejects a response that fails the schema with audio_response_invalid", async () => {
    replies.set("/v1/odd", { status: 200, body: { bpm: "fast" } });
    const error = await client.request("/v1/odd", {}, tempo).catch((caught: unknown) => caught);
    expect(error instanceof AudioRejectedError ? error.serviceCode : null).toBe(
      "audio_response_invalid",
    );
  });

  it("reports health from GET /v1/health", async () => {
    replies.set("/v1/health", { status: 200, body: { status: "ok" } });
    expect(await client.health()).toBe("ok");
    replies.set("/v1/health", { status: 503, body: { code: "not_ready" } });
    expect(await client.health()).toBe("fail");
  });

  it("never logs the token, also when failures are logged with their causes", async () => {
    const capture = captureLogger();
    const address = stub.address();
    const port = address !== null && typeof address === "object" ? address.port : 0;
    const logged = createAudioClient({
      audio: {
        url: `http://127.0.0.1:${String(port)}`,
        token: TOKEN,
        timeoutMs: 1_000,
        faultInjection: false,
      },
      clock,
      logger: capture.logger,
    });
    const refused = createAudioClient({
      audio: { url: "http://127.0.0.1:9", token: TOKEN, timeoutMs: 1_000, faultInjection: false },
      clock,
      logger: capture.logger,
    });
    replies.set("/v1/odd", { status: 200, body: { bpm: "fast" } });
    replies.set("/v1/broken", { status: 500, body: { code: "internal_error", token: TOKEN } });
    const failures = await Promise.all(
      [
        logged.request("/v1/odd", {}, tempo),
        logged.request("/v1/broken", {}, tempo),
        refused.request("/v1/any", {}, tempo),
      ].map((call) => call.catch((caught: unknown) => caught)),
    );
    for (const err of failures) {
      capture.logger.error({ err }, "audio call failed");
    }

    expect(capture.output()).toContain("/v1/odd");
    expect(capture.output()).toContain("AudioUnavailableError");
    expect(capture.output()).not.toContain(TOKEN);
  });
});

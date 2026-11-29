import Anthropic from "@anthropic-ai/sdk";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { problemDetails } from "@barz/shared";
import { parseConfig, type AppConfig } from "../../src/config.js";
import { AppError } from "../../src/core/http/errors.js";
import { AiUnavailableError, createAiClient, toAiError } from "../../src/core/integrations/ai.js";
import { STUB_TRIGGERS } from "../../src/core/integrations/ai-stub.js";
import {
  AudioRejectedError,
  AudioUnavailableError,
} from "../../src/core/integrations/audio-service.js";
import { createLogger } from "../../src/core/logger.js";
import { APP_ORIGIN, buildTestApp, testEnv, type TestApp, type TestUser } from "../support/app.js";

const TEMPO_PATH = "/v1/analysis/tempo";
const tempo = z.object({ bpm: z.number() });

function aiConfig(overrides: Record<string, string>): AppConfig["ai"] {
  return parseConfig(
    testEnv({
      MONGODB_URI: "mongodb://127.0.0.1:27017/unused",
      STORAGE_DIR: "/nonexistent",
      ...overrides,
    }),
  ).ai;
}

function apiError(status: number, retryAfter?: string): InstanceType<typeof Anthropic.APIError> {
  const headers = new Headers(retryAfter === undefined ? {} : { "retry-after": retryAfter });
  return Anthropic.APIError.generate(
    status,
    { type: "error" },
    `status ${String(status)}`,
    headers,
  );
}

async function caught(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

describe("J-CORE-15 Claude client", () => {
  it("reports itself unavailable without a key and throws ai_unavailable on use", () => {
    const client = createAiClient({
      ai: aiConfig({ AI_PROVIDER: "anthropic" }),
      logger: createLogger("silent"),
    });
    expect(client).toMatchObject({ provider: "anthropic", available: false });
    expect(() =>
      client.stream(
        { max_tokens: 10, messages: [{ role: "user", content: "hi" }] },
        { kind: "chat" },
      ),
    ).toThrow(AiUnavailableError);
  });

  it("answers by prompt kind with AI_PROVIDER=stub and needs no key", async () => {
    const client = createAiClient({
      ai: aiConfig({ AI_PROVIDER: "stub" }),
      logger: createLogger("silent"),
    });
    expect(client).toMatchObject({ provider: "stub", available: true });
    const reply = await client
      .stream(
        { max_tokens: 1_000, messages: [{ role: "user", content: "Raat ki baat" }] },
        { kind: "chat" },
      )
      .finalMessage();
    expect(reply.stop_reason).toBe("end_turn");
    expect(JSON.stringify(reply.content)).toContain("Raat ki baat");
  });

  it("maps timeouts, 429, 529 and 5xx to ai_unavailable and auth errors to internal_error", () => {
    const unavailable = [
      new Anthropic.APIConnectionTimeoutError(),
      new Anthropic.APIConnectionError({ message: "refused" }),
      apiError(429, "7"),
      apiError(529),
      apiError(500),
      apiError(503),
    ].map(toAiError);
    for (const error of unavailable) {
      expect(error).toBeInstanceOf(AiUnavailableError);
      expect(error).toMatchObject({ code: "ai_unavailable", status: 503 });
    }
    expect(unavailable[2]?.headers["Retry-After"]).toBe("7");
    expect(unavailable[3]).toMatchObject({ reason: "overloaded" });

    for (const status of [400, 401, 403, 404]) {
      const mapped = toAiError(apiError(status));
      expect(mapped).not.toBeInstanceOf(AiUnavailableError);
      expect(mapped).toMatchObject({ code: "internal_error", status: 500 });
    }
    const typed = new AppError("ai_budget_exceeded", "Budget used.");
    expect(toAiError(typed)).toBe(typed);
  });
});

describe("J-CORE-15 Claude error inside a started stream", () => {
  let ctx: TestApp;
  let artist: TestUser;

  beforeAll(async () => {
    ctx = await buildTestApp({
      hooks: {
        mountRoutes(router, core) {
          router.post("/test-ai/reply", async (req, res) => {
            const prompt = z.object({ prompt: z.string() }).parse(req.body).prompt;
            const stream = core.ai.stream(
              { max_tokens: 1_000, messages: [{ role: "user", content: prompt }] },
              { kind: "chat" },
            );
            const message = await stream.finalMessage().catch((error: unknown) => {
              throw toAiError(error);
            });
            res.json({ stop_reason: message.stop_reason });
          });
        },
      },
    });
    artist = ctx.createUser();
  });

  afterAll(async () => {
    await ctx.close();
  });

  const reply = (prompt: string) =>
    request(ctx.app)
      .post("/api/v1/test-ai/reply")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", artist.cookie)
      .send({ prompt });

  it("answers 503 ai_unavailable with Retry-After when Claude sends an error event", async () => {
    expect((await reply("Raat ki baat")).body).toEqual({ stop_reason: "end_turn" });

    const response = await reply(`bars ${STUB_TRIGGERS.midStreamOverload}`);
    expect(response.status).toBe(503);
    expect(problemDetails.parse(response.body).code).toBe("ai_unavailable");
    expect(response.headers["retry-after"]).toMatch(/^\d+$/);
  });

  it("maps every unavailable error type an event stream carries", () => {
    const streamError = (
      type: "overloaded_error" | "rate_limit_error" | "api_error" | "timeout_error",
    ) =>
      new Anthropic.APIError(
        undefined,
        { type: "error", error: { type, message: type } },
        undefined,
        new Headers(),
        type,
      );
    expect(toAiError(streamError("overloaded_error"))).toMatchObject({ reason: "overloaded" });
    expect(toAiError(streamError("rate_limit_error"))).toMatchObject({ reason: "rate_limited" });
    expect(toAiError(streamError("api_error"))).toMatchObject({ reason: "server" });
    expect(toAiError(streamError("timeout_error"))).toMatchObject({ reason: "timeout" });
    const invalid = new Anthropic.APIError(
      undefined,
      { type: "error" },
      undefined,
      new Headers(),
      "invalid_request_error",
    );
    expect(toAiError(invalid)).toMatchObject({ code: "internal_error", status: 500 });
  });
});

describe("J-CORE-15 audio fault injection (flag on)", () => {
  let ctx: TestApp;
  let artistA: TestUser;
  let artistB: TestUser;

  beforeAll(async () => {
    ctx = await buildTestApp({ env: { AUDIO_FAULT_INJECTION: "true" } });
    artistA = ctx.createUser();
    artistB = ctx.createUser();
  });

  afterAll(async () => {
    await ctx.close();
  });

  const arm = (user: TestUser | null, body: Record<string, unknown>) => {
    const call = request(ctx.app).post("/api/v1/test/audio-faults").set("Origin", APP_ORIGIN);
    return (user === null ? call : call.set("Cookie", user.cookie)).send(body);
  };
  const audioFor = (user: TestUser) =>
    ctx.core.audio.request(TEMPO_PATH, { input_key: "k" }, tempo, { userId: user.id });

  it("fails the next calls for that artist only, before they reach the service", async () => {
    expect((await arm(artistA, { mode: "unavailable", count: 2 })).status).toBe(204);

    expect(await caught(audioFor(artistA))).toBeInstanceOf(AudioUnavailableError);
    expect(await caught(audioFor(artistA))).toBeInstanceOf(AudioUnavailableError);
    expect(ctx.fakes.audio.calls).toHaveLength(0);

    ctx.fakes.audio.respond(TEMPO_PATH, { bpm: 92 }, { bpm: 93 });
    expect(await audioFor(artistB)).toEqual({ bpm: 92 });
    expect(await audioFor(artistA)).toEqual({ bpm: 93 });
    expect(ctx.fakes.audio.calls).toHaveLength(2);
  });

  it("rejects with audio_unreadable in rejected mode and clears on DELETE", async () => {
    expect((await arm(artistA, { mode: "rejected", count: 3 })).status).toBe(204);
    const rejected = await caught(audioFor(artistA));
    expect(rejected).toBeInstanceOf(AudioRejectedError);
    expect(rejected instanceof AudioRejectedError ? rejected.serviceCode : null).toBe(
      "audio_unreadable",
    );

    const cleared = await request(ctx.app)
      .delete("/api/v1/test/audio-faults")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", artistA.cookie);
    expect(cleared.status).toBe(204);
    ctx.fakes.audio.respond(TEMPO_PATH, { bpm: 94 });
    expect(await audioFor(artistA)).toEqual({ bpm: 94 });
  });

  it("answers 400 for a bad body and 401 when signed out", async () => {
    for (const body of [
      { mode: "slow", count: 1 },
      { mode: "unavailable", count: 0 },
      { mode: "unavailable", count: 11 },
      {},
    ]) {
      const response = await arm(artistA, body);
      expect(response.status).toBe(400);
      expect(problemDetails.parse(response.body).code).toBe("validation_failed");
    }
    const unverified = ctx.createUser({ verified: false });
    expect((await arm(unverified, { mode: "unavailable", count: 1 })).status).toBe(204);
    const anonymous = await arm(null, { mode: "unavailable", count: 1 });
    expect(anonymous.status).toBe(401);
    expect(problemDetails.parse(anonymous.body).code).toBe("unauthenticated");
  });
});

describe("J-CORE-15 audio fault injection (flag off)", () => {
  let ctx: TestApp;

  beforeAll(async () => {
    ctx = await buildTestApp();
  });

  afterAll(async () => {
    await ctx.close();
  });

  it("has no /test/audio-faults route", async () => {
    const artist = ctx.createUser();
    for (const method of ["post", "delete"] as const) {
      const response = await request(ctx.app)
        [method]("/api/v1/test/audio-faults")
        .set("Origin", APP_ORIGIN)
        .set("Cookie", artist.cookie)
        .send({ mode: "unavailable", count: 1 });
      expect(response.status).toBe(404);
      expect(problemDetails.parse(response.body).code).toBe("not_found");
    }
  });
});

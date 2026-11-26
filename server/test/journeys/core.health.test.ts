import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { healthStatus, notReadyProblem, problemDetails, readinessStatus } from "@barz/shared";
import { migrateDown, migrateUp } from "../../src/core/db/migrations.js";
import { APP_ORIGIN, buildTestApp, type TestApp } from "../support/app.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PROBLEM_CONTENT_TYPE_PATTERN = /^application\/problem\+json/;

let ctx: TestApp;

beforeAll(async () => {
  ctx = await buildTestApp();
});

afterAll(async () => {
  await ctx.close();
});

describe("J-CORE-01 health and readiness", () => {
  it("answers liveness with the version and AI provider, and a generated request id", async () => {
    const response = await request(ctx.app).get("/api/v1/health").expect(200);
    expect(healthStatus.parse(response.body)).toEqual({
      status: "ok",
      version: "dev",
      ai_provider: "stub",
    });
    expect(response.headers["x-request-id"]).toMatch(UUID_PATTERN);
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["referrer-policy"]).toBe("no-referrer");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });

  it("echoes a well-formed request id and replaces a malformed one", async () => {
    const echoed = await request(ctx.app).get("/api/v1/health").set("X-Request-Id", "abc-123-XYZ");
    expect(echoed.headers["x-request-id"]).toBe("abc-123-XYZ");
    for (const malformed of ["short", "has spaces here", "dots.are.out", "x".repeat(65)]) {
      const replaced = await request(ctx.app).get("/api/v1/health").set("X-Request-Id", malformed);
      expect(replaced.headers["x-request-id"]).toMatch(UUID_PATTERN);
    }
  });

  it("is ready when every check passes", async () => {
    const response = await request(ctx.app).get("/api/v1/health/ready").expect(200);
    expect(readinessStatus.parse(response.body)).toEqual({
      status: "ready",
      checks: {
        database: "ok",
        storage: "ok",
        migrations: "ok",
        audio_service: "ok",
        mail: "ok",
        ai: "ok",
      },
    });
  });

  it("is degraded, still 200, when only the audio service is down or mail and AI are unconfigured", async () => {
    ctx.fakes.audio.healthState = "fail";
    const audioDown = await request(ctx.app).get("/api/v1/health/ready").expect(200);
    expect(readinessStatus.parse(audioDown.body)).toMatchObject({
      status: "degraded",
      checks: { audio_service: "fail", database: "ok" },
    });
    ctx.fakes.audio.healthState = "ok";

    ctx.fakes.mailer.status = "unconfigured";
    ctx.fakes.ai.available = false;
    const unconfigured = await request(ctx.app).get("/api/v1/health/ready").expect(200);
    expect(readinessStatus.parse(unconfigured.body)).toMatchObject({
      status: "degraded",
      checks: { mail: "unconfigured", ai: "unconfigured" },
    });
    ctx.fakes.mailer.status = "ok";
    ctx.fakes.ai.available = true;
  });

  it("answers 503 not_ready naming the check while a migration is pending", async () => {
    await migrateDown(ctx.db);
    const response = await request(ctx.app).get("/api/v1/health/ready").expect(503);
    await migrateUp(ctx.db);
    const problem = notReadyProblem.parse(response.body);
    expect(problem).toMatchObject({ code: "not_ready", checks: { migrations: "fail" } });
    expect(problem.detail).toContain("migrations");
  });
});

describe("J-CORE-02 problem responses", () => {
  it("answers an unknown path with 404 not_found carrying the request id", async () => {
    const artist = ctx.createUser();
    for (const [path, cookie] of [
      ["/api/v1/nope", artist.cookie],
      ["/nope", ""],
      ["/api/v2/health", ""],
    ] as const) {
      const response = await request(ctx.app)
        .get(path)
        .set("Cookie", cookie)
        .set("X-Request-Id", "req-404-check")
        .expect(404);
      expect(response.headers["content-type"]).toMatch(PROBLEM_CONTENT_TYPE_PATTERN);
      expect(problemDetails.parse(response.body)).toMatchObject({
        type: "urn:barz:problem:not_found",
        title: "Not Found",
        status: 404,
        code: "not_found",
        request_id: "req-404-check",
      });
    }
  });

  it("answers an anonymous unknown /api/v1 path with 401, so private routes stay unlisted", async () => {
    const response = await request(ctx.app).get("/api/v1/nope").expect(401);
    expect(problemDetails.parse(response.body).code).toBe("unauthenticated");
  });

  it.each(["post", "put", "patch", "delete"] as const)(
    "answers %s on the health routes with 405 and Allow",
    async (method) => {
      for (const path of ["/api/v1/health", "/api/v1/health/ready"]) {
        const response = await request(ctx.app)[method](path).set("Origin", APP_ORIGIN).expect(405);
        expect(response.headers.allow).toBe("GET, HEAD");
        expect(problemDetails.parse(response.body)).toMatchObject({
          type: "urn:barz:problem:method_not_allowed",
          code: "method_not_allowed",
        });
      }
    },
  );

  it("answers malformed JSON with 400 invalid_json", async () => {
    const response = await request(ctx.app)
      .post("/api/v1/health")
      .set("Origin", APP_ORIGIN)
      .set("Content-Type", "application/json")
      .send('{"broken":')
      .expect(400);
    expect(problemDetails.parse(response.body)).toMatchObject({ code: "invalid_json" });
  });

  it("answers a body over 256 KiB with 413 payload_too_large", async () => {
    const response = await request(ctx.app)
      .post("/api/v1/health")
      .set("Origin", APP_ORIGIN)
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ filler: "x".repeat(300 * 1024) }))
      .expect(413);
    expect(problemDetails.parse(response.body)).toMatchObject({ code: "payload_too_large" });
  });

  it.each([
    ["a text/plain body", { "Content-Type": "text/plain" }, "hello"],
    ["merge-patch on a POST", { "Content-Type": "application/merge-patch+json" }, "{}"],
    ["a latin-1 charset", { "Content-Type": "application/json; charset=latin1" }, "{}"],
    ["a gzip encoding", { "Content-Type": "application/json", "Content-Encoding": "gzip" }, "{}"],
  ])("answers %s with 415 unsupported_media_type", async (_label, headers, body) => {
    const response = await request(ctx.app)
      .post("/api/v1/health")
      .set("Origin", APP_ORIGIN)
      .set(headers)
      .send(body)
      .expect(415);
    expect(problemDetails.parse(response.body)).toMatchObject({
      code: "unsupported_media_type",
      status: 415,
    });
  });
});

describe("J-CORE-03 CORS and the Origin check", () => {
  it("allows exactly APP_ORIGIN with credentials and exposes the request id", async () => {
    const response = await request(ctx.app).get("/api/v1/health").set("Origin", APP_ORIGIN);
    expect(response.headers["access-control-allow-origin"]).toBe(APP_ORIGIN);
    expect(response.headers["access-control-allow-credentials"]).toBe("true");
    expect(response.headers["access-control-expose-headers"]).toContain("X-Request-Id");
  });

  it("answers a preflight from APP_ORIGIN and gives a foreign origin no grant", async () => {
    const preflight = await request(ctx.app)
      .options("/api/v1/health")
      .set("Origin", APP_ORIGIN)
      .set("Access-Control-Request-Method", "POST")
      .expect(204);
    expect(preflight.headers["access-control-allow-origin"]).toBe(APP_ORIGIN);
    const foreign = await request(ctx.app)
      .get("/api/v1/health")
      .set("Origin", "https://evil.example")
      .expect(200);
    expect(foreign.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it.each([
    ["a foreign origin", "https://evil.example"],
    ["a sibling port", "http://localhost:5174"],
    ["no origin", undefined],
  ])(
    "rejects a state-changing request from %s with 403 origin_rejected",
    async (_label, origin) => {
      const pending = request(ctx.app).delete("/api/v1/health");
      const response = await (
        origin === undefined ? pending : pending.set("Origin", origin)
      ).expect(403);
      expect(response.headers["content-type"]).toMatch(PROBLEM_CONTENT_TYPE_PATTERN);
      expect(problemDetails.parse(response.body)).toMatchObject({
        type: "urn:barz:problem:origin_rejected",
        title: "Forbidden",
        status: 403,
        code: "origin_rejected",
      });
    },
  );

  it("checks the Origin before reading the body", async () => {
    const response = await request(ctx.app)
      .post("/api/v1/health")
      .set("Content-Type", "application/json")
      .send('{"broken":')
      .expect(403);
    expect(problemDetails.parse(response.body).code).toBe("origin_rejected");
  });
});

describe("shutdown", () => {
  it("answers readiness with 503 not_ready once shutdown begins, while liveness stays 200", async () => {
    ctx.beginShutdown();
    const ready = await request(ctx.app).get("/api/v1/health/ready").expect(503);
    expect(notReadyProblem.parse(ready.body)).toMatchObject({ code: "not_ready", status: 503 });
    await request(ctx.app).get("/api/v1/health").expect(200);
  });
});

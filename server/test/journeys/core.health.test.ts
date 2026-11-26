import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { healthStatus, problemDetails, readinessStatus } from "@barz/shared";
import { APP_ORIGIN, buildTestApp, type TestApp } from "../helpers/app.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PROBLEM_CONTENT_TYPE_PATTERN = /^application\/problem\+json/;

let ctx: TestApp;

beforeAll(async () => {
  ctx = await buildTestApp();
});

afterAll(async () => {
  await ctx.close();
});

describe("GET /api/v1/health", () => {
  it("answers 200 ok to an anonymous caller, with a generated request id", async () => {
    const response = await request(ctx.app).get("/api/v1/health").expect(200);
    expect(healthStatus.parse(response.body)).toEqual({ status: "ok" });
    expect(response.headers["x-request-id"]).toMatch(UUID_PATTERN);
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("echoes a well-formed incoming request id and replaces a malformed one", async () => {
    const echoed = await request(ctx.app).get("/api/v1/health").set("X-Request-Id", "abc.123-XYZ");
    expect(echoed.headers["x-request-id"]).toBe("abc.123-XYZ");

    for (const malformed of ["has spaces", "semi;colon", "x".repeat(129)]) {
      const replaced = await request(ctx.app).get("/api/v1/health").set("X-Request-Id", malformed);
      expect(replaced.headers["x-request-id"]).toMatch(UUID_PATTERN);
    }
  });

  it("answers 405 with Allow for other methods from the app origin", async () => {
    const response = await request(ctx.app)
      .post("/api/v1/health")
      .set("Origin", APP_ORIGIN)
      .expect(405);
    expect(response.headers.allow).toBe("GET, HEAD");
    expect(response.headers["content-type"]).toMatch(PROBLEM_CONTENT_TYPE_PATTERN);
    expect(problemDetails.parse(response.body).code).toBe("method_not_allowed");
  });
});

describe("GET /api/v1/health/ready", () => {
  it("answers 200 when MongoDB answers a ping", async () => {
    const response = await request(ctx.app).get("/api/v1/health/ready").expect(200);
    expect(readinessStatus.parse(response.body)).toEqual({
      status: "ready",
      checks: { mongo: "up" },
    });
  });
});

describe("CORS and the Origin check", () => {
  it("allows the app origin with credentials and exposes the request id", async () => {
    const response = await request(ctx.app).get("/api/v1/health").set("Origin", APP_ORIGIN);
    expect(response.headers["access-control-allow-origin"]).toBe(APP_ORIGIN);
    expect(response.headers["access-control-allow-credentials"]).toBe("true");
    expect(response.headers["access-control-expose-headers"]).toContain("X-Request-Id");
  });

  it("answers a preflight from the app origin", async () => {
    const response = await request(ctx.app)
      .options("/api/v1/health")
      .set("Origin", APP_ORIGIN)
      .set("Access-Control-Request-Method", "POST")
      .expect(204);
    expect(response.headers["access-control-allow-origin"]).toBe(APP_ORIGIN);
  });

  it("gives a foreign origin no CORS grant", async () => {
    const response = await request(ctx.app)
      .get("/api/v1/health")
      .set("Origin", "https://evil.example")
      .expect(200);
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it.each([
    ["a foreign origin", "https://evil.example"],
    ["no origin", undefined],
  ])("rejects a state-changing request from %s with 403", async (_label, origin) => {
    const pending = request(ctx.app).post("/api/v1/health").send({});
    const response = await (origin === undefined ? pending : pending.set("Origin", origin)).expect(
      403,
    );
    expect(response.headers["content-type"]).toMatch(PROBLEM_CONTENT_TYPE_PATTERN);
    expect(problemDetails.parse(response.body)).toMatchObject({
      status: 403,
      title: "Forbidden",
      code: "origin_not_allowed",
    });
  });
});

describe("request bodies", () => {
  it("answers 400 problem+json for malformed JSON", async () => {
    const response = await request(ctx.app)
      .post("/api/v1/health")
      .set("Origin", APP_ORIGIN)
      .set("Content-Type", "application/json")
      .send('{"broken":')
      .expect(400);
    expect(problemDetails.parse(response.body)).toMatchObject({
      status: 400,
      code: "invalid_json",
      detail: "The request body is not valid JSON.",
    });
  });

  it("answers 413 problem+json for a body over the limit", async () => {
    const response = await request(ctx.app)
      .post("/api/v1/health")
      .set("Origin", APP_ORIGIN)
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ filler: "x".repeat(300 * 1024) }))
      .expect(413);
    expect(problemDetails.parse(response.body)).toMatchObject({
      status: 413,
      code: "payload_too_large",
    });
  });
});

describe("unknown routes", () => {
  it.each(["/api/v1/nope", "/nope", "/api/v2/health"])(
    "answers 404 problem+json for %s",
    async (path) => {
      const response = await request(ctx.app).get(path).expect(404);
      expect(response.headers["content-type"]).toMatch(PROBLEM_CONTENT_TYPE_PATTERN);
      expect(problemDetails.parse(response.body)).toMatchObject({
        type: "about:blank",
        title: "Not Found",
        status: 404,
      });
    },
  );
});

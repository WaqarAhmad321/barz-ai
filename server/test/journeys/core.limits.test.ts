import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { problemDetails } from "@barz/shared";
import { RateLimitedError } from "../../src/core/http/errors.js";
import { GENERAL_POLICY } from "../../src/core/rate-limit/rate-limit.middleware.js";
import type { RateLimitPolicy } from "../../src/core/rate-limit/window.js";
import { buildTestApp, type TestApp, type TestUser } from "../support/app.js";

const WINDOW_MS = 60_000;
const ROUTE_POLICY_LIMIT = 2;
const LOGIN_POLICY: RateLimitPolicy = { name: "test_login", limit: 3, window_ms: WINDOW_MS };
const POLICY_A: RateLimitPolicy = {
  name: "test_a",
  limit: ROUTE_POLICY_LIMIT,
  window_ms: WINDOW_MS,
};
const POLICY_B: RateLimitPolicy = {
  name: "test_b",
  limit: ROUTE_POLICY_LIMIT,
  window_ms: WINDOW_MS,
};
const SHARED_KEY = "same-key";

let ctx: TestApp;
let artist: TestUser;

beforeAll(async () => {
  ctx = await buildTestApp({
    hooks: {
      mountRoutes(router, core) {
        router.get(
          "/test-limits/a",
          core.rateLimit(POLICY_A, { key: () => SHARED_KEY }),
          (_req, res) => {
            res.status(204).end();
          },
        );
        router.get(
          "/test-limits/b",
          core.rateLimit(POLICY_B, { key: () => SHARED_KEY }),
          (_req, res) => {
            res.status(204).end();
          },
        );
      },
    },
  });
  artist = ctx.createUser();
});

afterEach(async () => {
  await ctx.db.collection("rate_limits").deleteMany({});
});

afterAll(async () => {
  await ctx.close();
});

const health = () => request(ctx.app).get("/api/v1/health");

async function rejection(promise: Promise<void>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

describe("J-CORE-07 rate limits", () => {
  it("answers 429 with IETF headers past the anonymous limit, then restarts after the window", async () => {
    expect((await health()).status).toBe(200);
    const batch = 50;
    for (let sent = 1; sent < GENERAL_POLICY.anonymous_limit; sent += batch) {
      const size = Math.min(batch, GENERAL_POLICY.anonymous_limit - sent);
      const statuses = await Promise.all(
        Array.from({ length: size }, async () => (await health()).status),
      );
      expect(statuses.every((status) => status === 200)).toBe(true);
    }

    const limited = await health();
    expect(limited.status).toBe(429);
    expect(limited.headers["content-type"]).toContain("application/problem+json");
    expect(problemDetails.parse(limited.body).code).toBe("rate_limited");
    expect(limited.headers["ratelimit-policy"]).toMatch(/^"general"; q=300; w=60; pk=:[\w+/=]+:$/);
    expect(limited.headers.ratelimit).toMatch(/^"general"; r=0; t=\d+$/);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
    expect(Number(limited.headers["retry-after"])).toBeLessThanOrEqual(60);

    const signedIn = await health().set("Cookie", artist.cookie);
    expect(signedIn.status).toBe(200);
    expect(signedIn.headers["ratelimit-policy"]).toMatch(/^"general"; q=600; w=60;/);

    ctx.fakes.clock.advance(WINDOW_MS + 1_000);
    const after = await health();
    expect(after.status).toBe(200);
    expect(after.headers.ratelimit).toMatch(/^"general"; r=299; t=\d+$/);
  });

  it("keeps two policies on the same key in separate counters", async () => {
    for (let hit = 0; hit < ROUTE_POLICY_LIMIT; hit += 1) {
      const response = await request(ctx.app)
        .get("/api/v1/test-limits/a")
        .set("Cookie", artist.cookie);
      expect(response.status).toBe(204);
    }
    const limited = await request(ctx.app)
      .get("/api/v1/test-limits/a")
      .set("Cookie", artist.cookie);
    expect(limited.status).toBe(429);
    expect(limited.headers["ratelimit-policy"]).toContain('"test_a"; q=2; w=60;');
    expect(limited.headers.ratelimit).toMatch(/"test_a"; r=0; t=\d+$/);

    const other = await request(ctx.app).get("/api/v1/test-limits/b").set("Cookie", artist.cookie);
    expect(other.status).toBe(204);
    expect(other.headers.ratelimit).toMatch(/"test_b"; r=1; t=\d+$/);
  });

  it("checks without counting, counts with hit, and starts over after reset", async () => {
    const { limits } = ctx.core;
    const key = "email:3f1c2b";
    await limits.hit(LOGIN_POLICY, key);
    await limits.hit(LOGIN_POLICY, key);
    for (let check = 0; check < 5; check += 1) {
      await limits.check(LOGIN_POLICY, key);
    }
    await limits.hit(LOGIN_POLICY, key);

    const atLimit = await rejection(limits.check(LOGIN_POLICY, key));
    expect(atLimit).toBeInstanceOf(RateLimitedError);
    expect(atLimit instanceof RateLimitedError ? atLimit.code : null).toBe("rate_limited");
    expect(atLimit instanceof RateLimitedError ? atLimit.headers["Retry-After"] : null).toBe("60");
    expect(await rejection(limits.hit(LOGIN_POLICY, key))).toBeInstanceOf(RateLimitedError);
    await limits.check(LOGIN_POLICY, "email:another");

    await limits.reset(LOGIN_POLICY, key);
    await limits.check(LOGIN_POLICY, key);
    await limits.hit(LOGIN_POLICY, key);

    ctx.fakes.clock.advance(WINDOW_MS);
    await limits.hit(LOGIN_POLICY, key);
    await limits.hit(LOGIN_POLICY, key);
    await limits.hit(LOGIN_POLICY, key);
    expect(await rejection(limits.hit(LOGIN_POLICY, key))).toBeInstanceOf(RateLimitedError);
  });
});

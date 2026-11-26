import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { healthStatus, notReadyProblem } from "@barz/shared";
import { buildTestApp, type TestApp } from "../support/app.js";

let ctx: TestApp;

beforeAll(async () => {
  ctx = await buildTestApp();
  await ctx.db.close();
});

afterAll(async () => {
  await ctx.close();
});

describe("health with MongoDB unreachable", () => {
  it("keeps liveness at 200", async () => {
    const response = await request(ctx.app).get("/api/v1/health").expect(200);
    expect(healthStatus.parse(response.body).status).toBe("ok");
  });

  it("lets requests through the general limiter without counting them", async () => {
    for (let sent = 0; sent < 3; sent += 1) {
      const response = await request(ctx.app).get("/api/v1/health");
      expect(response.status).toBe(200);
      expect(response.headers.ratelimit).toBeUndefined();
    }
  });

  it("answers readiness with 503 not_ready naming the database and no internal detail", async () => {
    const response = await request(ctx.app).get("/api/v1/health/ready").expect(503);
    expect(response.headers["content-type"]).toMatch(/^application\/problem\+json/);
    const problem = notReadyProblem.parse(response.body);
    expect(problem).toMatchObject({
      status: 503,
      title: "Service Unavailable",
      code: "not_ready",
      checks: { database: "fail", storage: "ok" },
    });
    expect(problem.detail).toContain("database");
    expect(JSON.stringify(response.body)).not.toContain("ready state");
  });
});

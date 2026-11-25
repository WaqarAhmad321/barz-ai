import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { healthStatus, problemDetails } from "@barz/shared";
import { disconnectDatabase } from "../../src/core/db.js";
import { buildTestApp, type TestApp } from "../helpers/app.js";

let ctx: TestApp;

beforeAll(async () => {
  ctx = await buildTestApp();
  await disconnectDatabase(ctx.db);
});

afterAll(async () => {
  await ctx.close();
});

describe("health with MongoDB unreachable", () => {
  it("keeps liveness at 200", async () => {
    const response = await request(ctx.app).get("/api/v1/health").expect(200);
    expect(healthStatus.parse(response.body)).toEqual({ status: "ok" });
  });

  it("answers readiness with 503 problem+json and no internal detail", async () => {
    const response = await request(ctx.app).get("/api/v1/health/ready").expect(503);
    expect(response.headers["content-type"]).toMatch(/^application\/problem\+json/);
    const problem = problemDetails.parse(response.body);
    expect(problem).toMatchObject({
      status: 503,
      title: "Service Unavailable",
      code: "dependency_unavailable",
      detail: "The database is not reachable. Try again shortly.",
    });
    expect(JSON.stringify(response.body)).not.toContain("ready state");
  });
});

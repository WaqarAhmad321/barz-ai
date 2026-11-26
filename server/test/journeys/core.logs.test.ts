import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { APP_ORIGIN, buildTestApp, type TestApp, type TestUser } from "../support/app.js";
import { captureLogger, type CapturedLogger } from "../support/fixtures.js";

const EMAIL = "raat.ka.raja@barz.test";
const PASSWORD = "night-studio-bars-42";
const TOKEN = "Zq4lV7sTn0mWc3pX9rB1yK6eH2dJ8aF5";
const LYRIC = "dil-ki-baat-secret-verse";

const requestLine = z.object({
  req: z.object({ id: z.string(), method: z.string(), path: z.string() }),
  res: z.object({ status_code: z.number() }),
  responseTime: z.number(),
  user_id: z.string().nullable(),
  ip: z.string().nullable(),
});

let ctx: TestApp;
let capture: CapturedLogger;
let artist: TestUser;

beforeAll(async () => {
  capture = captureLogger();
  ctx = await buildTestApp({
    logger: capture.logger,
    hooks: {
      mountRoutes(router) {
        router.post("/test-echo", (_req, res) => {
          res.status(204).end();
        });
      },
    },
  });
  artist = ctx.createUser();
});

afterAll(async () => {
  await ctx.close();
});

function lineFor(requestId: string): z.infer<typeof requestLine> {
  const lines = capture
    .output()
    .split("\n")
    .filter((line) => line.includes(requestId));
  expect(lines).toHaveLength(1);
  return requestLine.parse(JSON.parse(lines[0] ?? "null"));
}

describe("J-CORE-12 logs", () => {
  it("logs one line per request without the cookie, password, token, email or query", async () => {
    const response = await request(ctx.app)
      .post(`/api/v1/test-echo?bars=${LYRIC}`)
      .set("Origin", APP_ORIGIN)
      .set("Cookie", artist.cookie)
      .set("X-Request-Id", "journey-log-0001")
      .send({ email: EMAIL, password: PASSWORD, token: TOKEN, profile: { password: PASSWORD } });

    expect(response.status).toBe(204);
    expect(response.headers["x-request-id"]).toBe("journey-log-0001");
    expect(lineFor("journey-log-0001")).toMatchObject({
      req: { id: "journey-log-0001", method: "POST", path: "/api/v1/test-echo" },
      res: { status_code: 204 },
      user_id: artist.id,
      ip: "127.0.0.0/24",
    });
    const output = capture.output();
    for (const secret of [artist.cookie.split("=")[1] ?? "", PASSWORD, TOKEN, EMAIL, LYRIC]) {
      expect(secret).not.toBe("");
      expect(output).not.toContain(secret);
    }
  });

  it("replaces an unsafe request id with a fresh one and echoes it", async () => {
    const response = await request(ctx.app)
      .post("/api/v1/test-echo")
      .set("Origin", APP_ORIGIN)
      .set("X-Request-Id", "bad id with spaces")
      .send({ email: EMAIL, password: PASSWORD });

    expect(response.status).toBe(401);
    const echoed = z.uuid().parse(response.headers["x-request-id"]);
    expect(z.object({ request_id: z.string() }).parse(response.body).request_id).toBe(echoed);
    expect(lineFor(echoed)).toMatchObject({
      req: { id: echoed, path: "/api/v1/test-echo" },
      res: { status_code: 401 },
      user_id: null,
    });
    expect(capture.output()).not.toContain("bad id with spaces");
    expect(capture.output()).not.toContain(PASSWORD);
  });
});

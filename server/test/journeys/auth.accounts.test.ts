import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { authModels } from "../../src/modules/auth/auth.model.js";
import { indexesMissingFromDatabase } from "../support/indexes.js";
import {
  errorsOf,
  fieldOf,
  buildAuthTestApp,
  clearsCookie,
  expectProblem,
  latestToken,
  mailsTo,
  NEW_PASSWORD,
  PASSWORD,
  setCookieLines,
  signUpAndSignIn,
  type AuthTestApp,
  omitKeys,
  toApiResponse,
  type ApiResponse,
} from "./auth.harness.js";

const MINUTE = 60_000;
let ctx: AuthTestApp;

beforeEach(async () => {
  ctx = await buildAuthTestApp();
});

afterEach(async () => {
  await ctx.close();
});

// RateLimit counts down on every request, whichever path it takes.
const UNCOMPARED_HEADERS = ["x-request-id", "date", "ratelimit"];

function comparable(response: ApiResponse) {
  return {
    status: response.status,
    headers: omitKeys(response.headers, UNCOMPARED_HEADERS),
    body: response.body,
  };
}

describe("J-AUTH-01 sign up and verify", () => {
  it("answers alike for new and registered emails, verifies once, and never 5xx", async () => {
    expect(await indexesMissingFromDatabase(ctx.db)).toEqual([]);
    const browser = ctx.agent();
    const first = await browser.post("/auth/accounts", {
      email: "Rapper@Example.com",
      password: PASSWORD,
    });
    expect(first.status).toBe(202);
    expect(first.body).toEqual({ status: "check_email" });
    expect(setCookieLines(first)).toEqual([]);

    const again = await browser.post("/auth/accounts", {
      email: "rapper@example.COM",
      password: PASSWORD,
    });
    expect(comparable(again)).toEqual(comparable(first));
    await ctx.core.jobs.runUntilIdle();
    expect(mailsTo(ctx, "Rapper@Example.com", "account_exists")).toHaveLength(1);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await browser.post("/auth/accounts", { email: "rapper@example.com", password: PASSWORD });
    }
    await ctx.core.jobs.runUntilIdle();
    expect(mailsTo(ctx, "Rapper@Example.com", "account_exists")).toHaveLength(3);

    const signIn = await browser.post("/auth/sessions", {
      email: "rapper@example.com",
      password: PASSWORD,
    });
    expect(signIn.status).toBe(201);
    expect(signIn.body).toMatchObject({ email: "Rapper@Example.com", email_verified: false });
    const token = await latestToken(ctx, "Rapper@Example.com", "verify_email");
    expect((await browser.post("/auth/email-verifications", { token })).body).toEqual({
      email_verified: true,
    });
    expect((await browser.get("/me")).body).toMatchObject({ email_verified: true });
    expectProblem(await browser.post("/auth/email-verifications", { token }), 400, "token_invalid");
    expectProblem(
      await browser.post("/auth/email-verifications", { token: "short" }),
      400,
      "token_invalid",
    );
    expectProblem(await browser.post("/auth/email-verifications", {}), 400, "validation_failed");
  });

  it("handles two parallel sign-ups for one new email as one account", async () => {
    const [a, b] = await Promise.all([
      ctx.agent().post("/auth/accounts", { email: "twin@example.com", password: PASSWORD }),
      ctx.agent().post("/auth/accounts", { email: "TWIN@example.com", password: PASSWORD }),
    ]);
    expect([a.status, b.status]).toEqual([202, 202]);
    expect(
      await ctx.db.collection("users").countDocuments({ email_normalized: "twin@example.com" }),
    ).toBe(1);
  });

  it("refuses weak passwords and limits sign-ups per IP", async () => {
    const browser = ctx.agent("198.51.100.7");
    const short = await browser.post("/auth/accounts", {
      email: "a@example.com",
      password: "short",
    });
    expectProblem(short, 400, "validation_failed");
    expect(errorsOf(short).password).toBeDefined();
    const common = await browser.post("/auth/accounts", {
      email: "a@example.com",
      password: "1234567890",
    });
    expect(errorsOf(common).password).toBeDefined();
    const sameAsEmail = await browser.post("/auth/accounts", {
      email: "longername@example.com",
      password: "longername",
    });
    expect(errorsOf(sameAsEmail).password).toBeDefined();
    for (let attempt = 3; attempt < 20; attempt += 1) {
      await browser.post("/auth/accounts", {
        email: `n${String(attempt)}@example.com`,
        password: PASSWORD,
      });
    }
    expectProblem(
      await browser.post("/auth/accounts", { email: "z@example.com", password: PASSWORD }),
      429,
      "rate_limited",
    );
  });
});

describe("J-AUTH-02 sign in and out", () => {
  it("gives identical failures, stores no raw token, and signs out idempotently", async () => {
    await ctx.agent().post("/auth/accounts", { email: "mc@example.com", password: PASSWORD });
    const wrong = await ctx
      .agent()
      .post("/auth/sessions", { email: "mc@example.com", password: "wrong-password-1" });
    const unknown = await ctx
      .agent()
      .post("/auth/sessions", { email: "nobody@example.com", password: "wrong-password-1" });
    expectProblem(wrong, 401, "invalid_credentials");
    expect(omitKeys(wrong.body, ["request_id"])).toEqual(omitKeys(unknown.body, ["request_id"]));

    const browser = ctx.agent();
    const signIn = await browser.post("/auth/sessions", {
      email: "mc@example.com",
      password: PASSWORD,
    });
    expect(signIn.status).toBe(201);
    expect(signIn.headers.location).toMatch(/^\/api\/v1\/auth\/sessions\/[0-9a-f]{24}$/);
    expect((await browser.get("/me")).body).toEqual(signIn.body);
    const raw = browser.token ?? "";
    const stored = await ctx.db.collection("sessions").find().toArray();
    expect(JSON.stringify(stored)).not.toContain(raw);
    expect(stored[0]?.token_hash).toBe(createHash("sha256").update(raw).digest("hex"));

    const signOut = await browser.delete("/auth/sessions/current");
    expect(signOut.status).toBe(204);
    expect(clearsCookie(signOut)).toBe(true);
    browser.token = raw;
    expectProblem(await browser.get("/me"), 401, "unauthenticated");
    browser.token = null;
    expect((await browser.delete("/auth/sessions/current")).status).toBe(204);
    expectProblem(
      await browser.post("/auth/sessions", { email: "mc@example.com" }),
      400,
      "validation_failed",
    );
  });
});

describe("J-AUTH-05 password reset", () => {
  it("resets with a one-time link, ends sessions and verifies the email", async () => {
    const device = await signUpAndSignIn(ctx, "reset@example.com");
    const anonymous = ctx.agent("192.0.2.50");
    const known = await anonymous.post("/auth/password-reset-requests", {
      email: "reset@example.com",
    });
    const unknown = await anonymous.post("/auth/password-reset-requests", {
      email: "ghost@example.com",
    });
    expect(known.status).toBe(202);
    expect(unknown.body).toEqual(known.body);
    const token = await latestToken(ctx, "reset@example.com", "reset_password");
    expect(mailsTo(ctx, "ghost@example.com", "reset_password")).toHaveLength(0);

    const weak = await anonymous.post("/auth/password-resets", {
      token,
      new_password: "password123",
    });
    expectProblem(weak, 400, "validation_failed");
    expect(
      (await anonymous.post("/auth/password-resets", { token, new_password: NEW_PASSWORD })).status,
    ).toBe(204);
    expectProblem(await device.get("/me"), 401, "unauthenticated");
    expectProblem(
      await anonymous.post("/auth/sessions", { email: "reset@example.com", password: PASSWORD }),
      401,
      "invalid_credentials",
    );
    const signIn = await anonymous.post("/auth/sessions", {
      email: "reset@example.com",
      password: NEW_PASSWORD,
    });
    expect(signIn.body).toMatchObject({ email_verified: true });
    expectProblem(
      await anonymous.post("/auth/password-resets", { token, new_password: NEW_PASSWORD }),
      400,
      "token_invalid",
    );
    await ctx.core.jobs.runUntilIdle();
    expect(mailsTo(ctx, "reset@example.com", "password_changed")).toHaveLength(1);

    await anonymous.post("/auth/password-reset-requests", { email: "reset@example.com" });
    const late = await latestToken(ctx, "reset@example.com", "reset_password");
    ctx.fakes.clock.advance(31 * MINUTE);
    expectProblem(
      await anonymous.post("/auth/password-resets", {
        token: late,
        new_password: "another-good-one-9",
      }),
      400,
      "token_invalid",
    );
  });

  it("limits requests to three per email per hour", async () => {
    const anonymous = ctx.agent();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(
        (await anonymous.post("/auth/password-reset-requests", { email: "x@example.com" })).status,
      ).toBe(202);
    }
    expectProblem(
      await anonymous.post("/auth/password-reset-requests", { email: "X@example.com" }),
      429,
      "rate_limited",
    );
  });
});

describe("J-AUTH-07 resend verification", () => {
  it("cools down, retires older links and refuses verified or anonymous callers", async () => {
    const browser = await signUpAndSignIn(ctx, "resend@example.com");
    const firstToken = await latestToken(ctx, "resend@example.com", "verify_email");
    const resent = await browser.post("/auth/verification-emails");
    expect(resent.status).toBe(202);
    expect(fieldOf(resent, "resend_available_at")).toBe(
      new Date(ctx.fakes.clock.now().getTime() + MINUTE).toISOString(),
    );
    const tooSoon = await browser.post("/auth/verification-emails");
    expectProblem(tooSoon, 429, "rate_limited");
    expect(Number(tooSoon.headers["retry-after"])).toBeGreaterThan(0);
    ctx.fakes.clock.advance(61_000);
    expect((await browser.post("/auth/verification-emails")).status).toBe(202);
    const newest = await latestToken(ctx, "resend@example.com", "verify_email");
    expectProblem(
      await browser.post("/auth/email-verifications", { token: firstToken }),
      400,
      "token_invalid",
    );
    expect((await browser.post("/auth/email-verifications", { token: newest })).status).toBe(200);
    expectProblem(await browser.post("/auth/verification-emails"), 409, "email_already_verified");
    expectProblem(await ctx.agent().post("/auth/verification-emails"), 401, "unauthenticated");
  });
});

describe("J-AUTH-11 origin and cookie", () => {
  it("refuses a sign-in without Origin and sets a hardened cookie", async () => {
    await ctx.agent().post("/auth/accounts", { email: "cookie@example.com", password: PASSWORD });
    const { default: request } = await import("supertest");
    const noOrigin = toApiResponse(
      await request(ctx.app)
        .post("/api/v1/auth/sessions")
        .send({ email: "cookie@example.com", password: PASSWORD }),
    );
    expectProblem(noOrigin, 403, "origin_rejected");
    const signIn = await ctx
      .agent()
      .post("/auth/sessions", { email: "cookie@example.com", password: PASSWORD });
    const [line] = setCookieLines(signIn);
    expect(line).toMatch(/^barz_session=[A-Za-z0-9_-]{43};/);
    expect(line).toContain("HttpOnly");
    expect(line).toContain("SameSite=Lax");
    expect(line).toContain("Path=/");
    expect(line).not.toContain("Domain=");
    expect(line).not.toContain("Secure");
  });

  it("uses the __Host- name and Secure on an https origin", async () => {
    const secure = await buildAuthTestApp({ APP_ORIGIN: "https://studio.barz.test" });
    try {
      const { default: request } = await import("supertest");
      const send = (path: string, body: object) =>
        request(secure.app)
          .post(`/api/v1${path}`)
          .set("Origin", "https://studio.barz.test")
          .send(body);
      await send("/auth/accounts", { email: "tls@example.com", password: PASSWORD });
      const [line] = setCookieLines(
        toApiResponse(
          await send("/auth/sessions", { email: "tls@example.com", password: PASSWORD }),
        ),
      );
      expect(line).toMatch(/^__Host-barz_session=/);
      expect(line).toContain("Secure");
    } finally {
      await secure.close();
    }
  });
});

describe("J-AUTH-12 operator injection", () => {
  it("refuses operator objects as fields with a 400", async () => {
    const browser = ctx.agent();
    expectProblem(
      await browser.post("/auth/sessions", { email: { $ne: null }, password: "x" }),
      400,
      "validation_failed",
    );
    expectProblem(
      await browser.post("/auth/password-reset-requests", { email: { $gt: "" } }),
      400,
      "validation_failed",
    );
    expectProblem(
      await browser.post("/auth/email-verifications", { token: { $ne: "" } }),
      400,
      "validation_failed",
    );
    await ctx.agent().post("/auth/accounts", { email: "real@example.com", password: PASSWORD });
    const { users } = authModels(ctx.db);
    await expect(users.findOne({ email_normalized: { $ne: null } }).lean()).rejects.toThrow(
      /Cast to string failed/,
    );
  });
});

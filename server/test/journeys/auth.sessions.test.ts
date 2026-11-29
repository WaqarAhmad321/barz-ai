import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  errorsOf,
  sessionsOf,
  buildAuthTestApp,
  clearsCookie,
  expectProblem,
  mailsTo,
  NEW_PASSWORD,
  PASSWORD,
  signUpAndSignIn,
  type AuthTestApp,
  firstSessionId,
} from "./auth.harness.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
let ctx: AuthTestApp;

beforeEach(async () => {
  ctx = await buildAuthTestApp();
});

afterEach(async () => {
  await ctx.close();
});

describe("J-AUTH-03 sign-in limits", () => {
  it("locks one email on one IP after 10 failures until the window ends", async () => {
    await ctx.agent().post("/auth/accounts", { email: "target@example.com", password: PASSWORD });
    const attacker = ctx.agent("198.51.100.20");
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expectProblem(
        await attacker.post("/auth/sessions", {
          email: "target@example.com",
          password: "not-it-at-all",
        }),
        401,
        "invalid_credentials",
      );
    }
    expectProblem(
      await attacker.post("/auth/sessions", { email: "target@example.com", password: PASSWORD }),
      429,
      "rate_limited",
    );
    expect(
      (
        await ctx
          .agent("198.51.100.99")
          .post("/auth/sessions", { email: "target@example.com", password: PASSWORD })
      ).status,
    ).toBe(201);
    ctx.fakes.clock.advance(15 * MINUTE + 1000);
    expect(
      (await attacker.post("/auth/sessions", { email: "target@example.com", password: PASSWORD }))
        .status,
    ).toBe(201);
  });

  it("limits one IP across many emails at the 51st failure and never counts successes", async () => {
    await ctx.agent().post("/auth/accounts", { email: "steady@example.com", password: PASSWORD });
    const lab = ctx.agent("198.51.100.30");
    for (let attempt = 0; attempt < 12; attempt += 1) {
      expect(
        (await lab.post("/auth/sessions", { email: "steady@example.com", password: PASSWORD }))
          .status,
      ).toBe(201);
    }
    for (let attempt = 0; attempt < 50; attempt += 1) {
      await lab.post("/auth/sessions", {
        email: `guess${String(attempt)}@example.com`,
        password: "not-it-at-all",
      });
    }
    expectProblem(
      await lab.post("/auth/sessions", { email: "steady@example.com", password: PASSWORD }),
      429,
      "rate_limited",
    );
  });
});

describe("J-AUTH-04 sessions", () => {
  it("lists, revokes and ends every session, scoped to the owner", async () => {
    const a = await signUpAndSignIn(ctx, "two@example.com", ctx.agent("203.0.113.1"));
    const b = ctx.agent("203.0.113.2");
    b.userAgent =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
    ctx.fakes.clock.advance(MINUTE);
    const bSignIn = await b.post("/auth/sessions", {
      email: "two@example.com",
      password: PASSWORD,
    });
    const bId = String(bSignIn.headers.location).split("/").at(-1) ?? "";
    ctx.fakes.clock.advance(2 * 60 * MINUTE);
    await a.get("/me");

    const listed = await a.get("/auth/sessions");
    expect(listed.status).toBe(200);
    expect(sessionsOf(listed).next_cursor).toBeNull();
    expect(
      sessionsOf(listed).items.map((item: { current: boolean; device_label: string }) => [
        item.current,
        item.device_label,
      ]),
    ).toEqual([
      [true, "Chrome on Linux"],
      [false, "Safari on iOS"],
    ]);
    const firstPage = await a.get("/auth/sessions?limit=1");
    expect(sessionsOf(firstPage).items).toHaveLength(1);
    const secondPage = await a.get(
      `/auth/sessions?limit=1&cursor=${String(sessionsOf(firstPage).next_cursor)}`,
    );
    expect(firstSessionId(secondPage)).toBe(bId);
    expectProblem(await a.get("/auth/sessions?cursor=bm9wZQ"), 400, "validation_failed");
    expectProblem(await a.get("/auth/sessions?limit=101"), 400, "validation_failed");

    const c = await signUpAndSignIn(ctx, "other@example.com", ctx.agent("203.0.113.3"));
    const aId = firstSessionId(listed);
    expectProblem(await c.delete(`/auth/sessions/${aId}`), 404, "not_found");
    expectProblem(await c.delete("/auth/sessions/not-an-id"), 404, "not_found");

    expect((await a.delete(`/auth/sessions/${bId}`)).status).toBe(204);
    expectProblem(await b.get("/me"), 401, "unauthenticated");
    expectProblem(await a.delete(`/auth/sessions/${bId}`), 404, "not_found");
    const everywhere = await a.delete("/auth/sessions");
    expect(everywhere.status).toBe(204);
    expect(clearsCookie(everywhere)).toBe(true);
    expectProblem(await a.get("/me"), 401, "unauthenticated");
    expectProblem(await ctx.agent().get("/auth/sessions"), 401, "unauthenticated");
    expectProblem(await ctx.agent().delete("/auth/sessions"), 401, "unauthenticated");
    expect((await c.get("/me")).status).toBe(200);
  });

  it("revoking the current session clears its cookie, and 21 sign-ins keep 20", async () => {
    const a = await signUpAndSignIn(ctx, "many@example.com");
    const current = firstSessionId(await a.get("/auth/sessions"));
    const revoked = await a.delete(`/auth/sessions/${current}`);
    expect(clearsCookie(revoked)).toBe(true);
    for (let attempt = 0; attempt < 21; attempt += 1) {
      await ctx
        .agent(`203.0.113.${String(100 + attempt)}`)
        .post("/auth/sessions", { email: "many@example.com", password: PASSWORD });
    }
    expect(await ctx.db.collection("sessions").countDocuments()).toBe(20);
  });
});

describe("J-AUTH-06 change password", () => {
  it("re-checks the password, rotates this session and ends the others", async () => {
    const a = await signUpAndSignIn(ctx, "change@example.com", ctx.agent("203.0.113.40"));
    const b = await signUpAndSignIn(ctx, "change@example.com", ctx.agent("203.0.113.41"));
    const wrong = await a.put("/me/password", {
      current_password: "nope-nope-nope",
      new_password: NEW_PASSWORD,
    });
    expectProblem(wrong, 400, "password_incorrect");
    expect(errorsOf(wrong).current_password).toBeDefined();
    const same = await a.put("/me/password", {
      current_password: PASSWORD,
      new_password: PASSWORD,
    });
    expectProblem(same, 400, "validation_failed");
    expect(errorsOf(same).new_password).toBeDefined();
    const common = await a.put("/me/password", {
      current_password: PASSWORD,
      new_password: "qwertyuiop",
    });
    expect(errorsOf(common).new_password).toBeDefined();

    const oldToken = a.token;
    const changed = await a.put("/me/password", {
      current_password: PASSWORD,
      new_password: NEW_PASSWORD,
    });
    expect(changed.status).toBe(204);
    expect(a.token).not.toBe(oldToken);
    expect((await a.get("/me")).status).toBe(200);
    a.token = oldToken;
    expectProblem(await a.get("/me"), 401, "unauthenticated");
    expectProblem(await b.get("/me"), 401, "unauthenticated");
    await ctx.core.jobs.runUntilIdle();
    expect(mailsTo(ctx, "change@example.com", "password_changed")).toHaveLength(1);

    const c = await signUpAndSignIn(ctx, "limit@example.com");
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expectProblem(
        await c.put("/me/password", {
          current_password: "wrong-wrong-1",
          new_password: NEW_PASSWORD,
        }),
        400,
        "password_incorrect",
      );
    }
    expectProblem(
      await c.put("/me/password", { current_password: PASSWORD, new_password: NEW_PASSWORD }),
      429,
      "rate_limited",
    );
    expectProblem(
      await ctx
        .agent()
        .put("/me/password", { current_password: PASSWORD, new_password: NEW_PASSWORD }),
      401,
      "unauthenticated",
    );
  });
});

describe("J-AUTH-10 session lifetime", () => {
  it("expires after 30 idle days", async () => {
    const a = await signUpAndSignIn(ctx, "idle@example.com");
    ctx.fakes.clock.advance(31 * DAY);
    const expired = await a.get("/me");
    expectProblem(expired, 401, "unauthenticated");
    expect(clearsCookie(expired)).toBe(true);
  });

  it("ends 90 days after sign-in even with daily use, writing at most once an hour", async () => {
    const a = await signUpAndSignIn(ctx, "daily@example.com");
    const sessions = ctx.db.collection("sessions");
    const before = await sessions.findOne();
    ctx.fakes.clock.advance(10 * MINUTE);
    await a.get("/me");
    await a.get("/me");
    expect((await sessions.findOne())?.last_used_at).toEqual(before?.last_used_at);
    for (let day = 1; day < 90; day += 1) {
      ctx.fakes.clock.advance(DAY);
      expect((await a.get("/me")).status).toBe(200);
    }
    ctx.fakes.clock.advance(DAY);
    expectProblem(await a.get("/me"), 401, "unauthenticated");
  });
});

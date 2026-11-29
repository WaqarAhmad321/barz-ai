import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Types } from "mongoose";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { readinessStatus } from "@barz/shared";
import { createMailer } from "../../src/core/email/mailer.js";
import { createLogger } from "../../src/core/logger.js";
import { buildTestApp, type TestApp } from "../support/app.js";

const TO = "raat.ka.raja@barz.test";
const VERIFY_URL = "http://localhost:5173/verify-email#token=Zq4lV7sTn0mWc3pX9rB1yK6e";
const VERIFY_DATA = { verify_url: VERIFY_URL, expires_in_hours: 24 };
const SEND_EMAIL_MAX_ATTEMPTS = 6;
const FIRST_BACKOFF_MS = 15_000;
const LONGEST_BACKOFF_MS = 11 * 60 * 1_000;

async function stored(ctx: TestApp, id: string) {
  return ctx.db.collection("jobs").findOne({ _id: new Types.ObjectId(id) });
}

async function runEveryAttempt(ctx: TestApp): Promise<void> {
  for (let attempt = 0; attempt < SEND_EMAIL_MAX_ATTEMPTS; attempt += 1) {
    await ctx.core.jobs.runUntilIdle();
    ctx.fakes.clock.advance(LONGEST_BACKOFF_MS);
  }
}

describe("J-CORE-08 email through the send_email job", () => {
  let ctx: TestApp;
  const ownerId = new Types.ObjectId().toHexString();

  beforeAll(async () => {
    ctx = await buildTestApp({ hooks: { random: () => 0.5 } });
  });

  afterEach(async () => {
    ctx.fakes.mailer.failWith = null;
    ctx.fakes.mailer.sent.length = 0;
    await ctx.db.collection("jobs").deleteMany({});
  });

  afterAll(async () => {
    await ctx.close();
  });

  it("sends the message and deletes the job, so no live link stays in the database", async () => {
    const job = await ctx.core.email.queueEmail("verify_email", TO, VERIFY_DATA, ownerId);
    expect(job.status).toBe("queued");
    expect(ctx.fakes.mailer.sent).toEqual([]);

    await ctx.core.jobs.runUntilIdle();

    expect(ctx.fakes.mailer.sent).toEqual([
      { template: "verify_email", to: TO, data: VERIFY_DATA },
    ]);
    expect(await stored(ctx, job.id)).toBeNull();
  });

  it("retries a failing send with backoff, then fails with only the template kept", async () => {
    ctx.fakes.mailer.failWith = Object.assign(new Error("421 try later"), { code: "EENVELOPE" });
    const queuedAt = ctx.fakes.clock.now().getTime();
    const job = await ctx.core.email.queueEmail("verify_email", TO, VERIFY_DATA, ownerId);

    await ctx.core.jobs.runUntilIdle();
    const retried = await stored(ctx, job.id);
    expect(retried).toMatchObject({
      status: "queued",
      attempts: 1,
      error: { code: "handler_failed" },
    });
    expect(retried?.run_at).toEqual(new Date(queuedAt + FIRST_BACKOFF_MS));

    await runEveryAttempt(ctx);
    const failed = await stored(ctx, job.id);
    expect(failed).toMatchObject({
      status: "failed",
      attempts: SEND_EMAIL_MAX_ATTEMPTS,
      payload: { template: "verify_email" },
      error: { code: "handler_failed" },
    });
    expect(JSON.stringify(failed)).not.toContain(TO);
    expect(JSON.stringify(failed)).not.toContain("token=");
    expect(ctx.fakes.mailer.sent).toEqual([]);
  });

  it("refuses template data that fails the template's schema before enqueueing", async () => {
    await expect(
      ctx.core.email.queueEmail(
        "verify_email",
        TO,
        { verify_url: "javascript:alert(1)", expires_in_hours: 24 },
        ownerId,
      ),
    ).rejects.toThrow();
    expect(await ctx.db.collection("jobs").countDocuments()).toBe(0);
  });
});

describe("J-CORE-08 email with SMTP unconfigured", () => {
  let ctx: TestApp;

  beforeAll(async () => {
    ctx = await buildTestApp({
      env: { MAIL_TRANSPORT: "smtp" },
      mailer: (config, clock) =>
        createMailer({ mail: config.mail, clock, logger: createLogger("silent") }),
    });
  });

  afterAll(async () => {
    await ctx.close();
  });

  it("reports mail unconfigured, still queues, and fails the job with mail_unavailable", async () => {
    const ready = await request(ctx.app).get("/api/v1/health/ready");
    expect(ready.status).toBe(200);
    expect(readinessStatus.parse(ready.body)).toMatchObject({
      status: "degraded",
      checks: { mail: "unconfigured" },
    });

    const job = await ctx.core.email.queueEmail("account_deleted", TO, {}, null);
    expect(job.status).toBe("queued");
    await runEveryAttempt(ctx);
    expect(await stored(ctx, job.id)).toMatchObject({
      status: "failed",
      attempts: SEND_EMAIL_MAX_ATTEMPTS,
      error: { code: "mail_unavailable" },
      payload: { template: "account_deleted" },
    });
  });
});

describe("J-CORE-08 email through the file transport", () => {
  let ctx: TestApp;

  beforeAll(async () => {
    ctx = await buildTestApp({
      env: { MAIL_TRANSPORT: "file" },
      mailer: (config, clock) =>
        createMailer({ mail: config.mail, clock, logger: createLogger("silent") }),
    });
  });

  afterAll(async () => {
    await ctx.close();
  });

  it("writes an .eml and a matching .json the browser journeys read links from", async () => {
    const job = await ctx.core.email.queueEmail("verify_email", TO, VERIFY_DATA, null);
    await ctx.core.jobs.runUntilIdle();
    expect(await stored(ctx, job.id)).toBeNull();

    const files = (await readdir(ctx.config.mail.dir)).sort();
    expect(files).toHaveLength(2);
    const base = files[0]?.replace(/\.eml$/, "") ?? "";
    expect(base).toMatch(/^2026-11-26T10-00-00\.000Z-verify_email-[0-9a-f]{12}$/);
    expect(files).toEqual([`${base}.eml`, `${base}.json`]);

    const message: unknown = JSON.parse(
      await readFile(join(ctx.config.mail.dir, `${base}.json`), "utf8"),
    );
    expect(message).toMatchObject({ template: "verify_email", to: TO, data: VERIFY_DATA });
    expect(message).toHaveProperty("subject");
    const eml = await readFile(join(ctx.config.mail.dir, `${base}.eml`), "utf8");
    expect(eml).toContain(`To: ${TO}`);
    expect(eml).toContain("From: BARZ AI <no-reply@barz.test>");
  });
});

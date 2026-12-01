import { access } from "node:fs/promises";
import { join } from "node:path";
import { Types } from "mongoose";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { AudioUnavailableError } from "../../src/core/integrations/audio-service.js";
import { mixModule } from "../../src/modules/mix/index.js";
import {
  accountOf,
  errorsOf,
  profileOf,
  buildAuthTestApp,
  clearsCookie,
  expectProblem,
  mailsTo,
  PASSWORD,
  signUpAndSignIn,
  verifiedArtist,
  type AuthTestApp,
} from "./auth.harness.js";

const MINUTE = 60_000;
let ctx: AuthTestApp;

beforeEach(async () => {
  ctx = await buildAuthTestApp();
});

afterEach(async () => {
  await ctx.close();
});

async function avatarPng(): Promise<Buffer> {
  return sharp({ create: { width: 256, height: 256, channels: 3, background: "#d4ff3a" } })
    .png()
    .toBuffer();
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

describe("J-AUTH-08 verified studio", () => {
  it("closes the studio to unverified emails and opens it after verifying", async () => {
    const browser = await signUpAndSignIn(ctx, "fresh@example.com");
    const someId = "65f1c0ffee0123456789abcd";
    for (const path of [
      "/me/profile",
      "/songs",
      "/dashboard",
      "/beats",
      `/jobs/${someId}`,
      `/files/${someId}`,
    ]) {
      expectProblem(await browser.get(path), 403, "email_not_verified");
    }
    expect((await browser.get("/me")).status).toBe(200);
    expect((await browser.get("/auth/sessions")).status).toBe(200);
    expect((await browser.post("/auth/verification-emails")).status).toBe(202);
    ctx.fakes.clock.advance(MINUTE + 1000);
    const verified = await verifiedArtist(ctx, "fresh@example.com", browser);
    expect((await verified.get("/me/profile")).status).toBe(200);
    expectProblem(await verified.get(`/jobs/${someId}`), 404, "not_found");
    expectProblem(await ctx.agent().get("/me/profile"), 401, "unauthenticated");
  });
});

describe("J-AUTH-09 delete account", () => {
  it("schedules, waits for running jobs, deletes everything of A only, and frees the email", async () => {
    let releaseJob: () => void = () => undefined;
    const running = new Promise<void>((resolve) => {
      releaseJob = resolve;
    });
    // A render of A's is held at the fake audio service until the test releases it.
    ctx.fakes.audio.respond("/v1/dsp/chain", async () => {
      await running;
      return new AudioUnavailableError();
    });
    const a = await verifiedArtist(ctx, "leaving@example.com", ctx.agent("203.0.113.60"));
    const b = await verifiedArtist(ctx, "staying@example.com", ctx.agent("203.0.113.61"));
    for (const artist of [a, b]) {
      expect(
        (await artist.patch("/me/profile", { artist_name: "MC", genres: ["drill"] })).status,
      ).toBe(200);
      expect(
        (await artist.upload("/me/avatar", await avatarPng(), "me.png", "image/png")).status,
      ).toBe(200);
    }
    const aId = accountOf(await a.get("/me")).id;
    const bId = accountOf(await b.get("/me")).id;
    const filesOf = (owner: string) =>
      ctx.db
        .collection("files")
        .find({ owner_id: new Types.ObjectId(owner) })
        .toArray();
    const aFiles = await filesOf(aId);
    const bFiles = await filesOf(bId);
    expect(aFiles).toHaveLength(1);

    const wrong = await a.post("/me/deletion", { password: "not-my-password" });
    expectProblem(wrong, 400, "password_incorrect");
    expect(errorsOf(wrong).password).toBeDefined();
    expectProblem(await a.post("/me/deletion", {}), 400, "validation_failed");
    expectProblem(
      await ctx.agent().post("/me/deletion", { password: PASSWORD }),
      401,
      "unauthenticated",
    );
    const scheduled = await a.post("/me/deletion", { password: PASSWORD });
    expect(scheduled.status).toBe(202);
    expect(scheduled.body).toEqual({ status: "scheduled" });
    expect(clearsCookie(scheduled)).toBe(true);
    expectProblem(await a.get("/me"), 401, "unauthenticated");
    expectProblem(
      await ctx
        .agent()
        .post("/auth/sessions", { email: "leaving@example.com", password: PASSWORD }),
      401,
      "invalid_credentials",
    );
    await ctx.core.jobs.runUntilIdle();
    const mailsBefore = ctx.fakes.mailer.sent.length;
    expect(
      (
        await ctx
          .agent()
          .post("/auth/accounts", { email: "leaving@example.com", password: PASSWORD })
      ).status,
    ).toBe(202);
    await ctx.core.jobs.runUntilIdle();
    expect(ctx.fakes.mailer.sent.length).toBe(mailsBefore);

    const now = ctx.fakes.clock.now();
    const held = await mixModule(ctx.core).renderRepo.insert(aId, {
      song_id: new Types.ObjectId().toHexString(),
      mix_id: new Types.ObjectId().toHexString(),
      kind: "stem",
      track_id: null,
      take_id: null,
      variant: "processed",
      range: null,
      solo: [],
      format: "flac24",
      settings_hash: "held",
      dsp_version: "test",
      plan: { plan: {}, plan_hash: "held" },
      mix_snapshot: null,
      inputs: { take_file_id: String(aFiles[0]?._id) },
      output_keys: {
        audio: ctx.core.storage.newKey("render", "flac"),
        listen: null,
        peaks: ctx.core.storage.newKey("render", "json"),
        mp3: null,
      },
      last_used_at: now,
      expires_at: null,
      created_at: now,
      updated_at: now,
    });
    await ctx.core.jobs.enqueue("render_chain", { render_id: held.id }, aId);
    ctx.core.jobs.start();
    await expect.poll(() => ctx.core.jobs.countRunningForUser(aId)).toBe(1);
    const deletionRunAt = async () => {
      const job = await ctx.db.collection("jobs").findOne({ type: "delete_account" });
      return z.date().parse(job?.run_at).getTime();
    };
    const scheduledAt = await deletionRunAt();
    ctx.fakes.clock.advance(15 * MINUTE + 1000);
    await expect.poll(deletionRunAt, { timeout: 10_000 }).toBeGreaterThan(scheduledAt);
    expect(
      await ctx.db.collection("users").countDocuments({ email_normalized: "leaving@example.com" }),
    ).toBe(1);
    releaseJob();
    await ctx.core.jobs.stop(5_000);
    ctx.fakes.clock.advance(MINUTE);
    await ctx.core.jobs.runUntilIdle();

    expect(
      await ctx.db.collection("users").countDocuments({ email_normalized: "leaving@example.com" }),
    ).toBe(0);
    expect(await ctx.db.collection("profiles").countDocuments()).toBe(1);
    expect(await filesOf(aId)).toHaveLength(0);
    expect(await exists(join(ctx.storageDir, String(aFiles[0]?.storage_key)))).toBe(false);
    expect(await filesOf(bId)).toHaveLength(1);
    expect(await exists(join(ctx.storageDir, String(bFiles[0]?.storage_key)))).toBe(true);
    expect(mailsTo(ctx, "leaving@example.com", "account_deleted")).toHaveLength(1);
    expect(profileOf(await b.get("/me/profile")).artist_name).toBe("MC");

    expect(
      (
        await ctx
          .agent()
          .post("/auth/accounts", { email: "leaving@example.com", password: PASSWORD })
      ).status,
    ).toBe(202);
    await ctx.core.jobs.runUntilIdle();
    expect(mailsTo(ctx, "leaving@example.com", "verify_email")).toHaveLength(2);
  });
});

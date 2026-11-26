import { setTimeout as sleep } from "node:timers/promises";
import { Schema, Types } from "mongoose";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { job as jobContract, problemDetails, type JobType } from "@barz/shared";
import { registerSendEmail } from "../../src/core/email/email.service.js";
import type { Mailer } from "../../src/core/email/mailer.js";
import { AppError } from "../../src/core/http/errors.js";
import { AudioBusyError } from "../../src/core/integrations/audio-service.js";
import { JobDeferred, PermanentJobError } from "../../src/core/jobs/errors.js";
import { createJobsRepository, type JobsRepository } from "../../src/core/jobs/jobs.repository.js";
import { createJobQueue, type JobContext, type JobQueue } from "../../src/core/jobs/queue.js";
import { createLogger } from "../../src/core/logger.js";
import { buildTestApp, type TestApp, type TestUser } from "../support/app.js";

let ctx: TestApp;
let owner: TestUser;
let other: TestUser;
const queues: JobQueue[] = [];

const payloadSchema = z.strictObject({ song_id: z.string() });
const SONG = { song_id: "65f1c0ffee0123456789abcd" };

beforeAll(async () => {
  ctx = await buildTestApp();
  owner = ctx.createUser();
  other = ctx.createUser();
});

afterEach(async () => {
  await Promise.all(queues.splice(0).map((queue) => queue.stop(0)));
  await ctx.db.collection("jobs").deleteMany({});
});

afterAll(async () => {
  await ctx.close();
});

interface QueueOptions {
  heartbeatMs?: number;
  concurrency?: number;
  pollIntervalMs?: number;
  repository?: JobsRepository;
}

function newQueue(options: QueueOptions = {}): JobQueue {
  const queue = createJobQueue({
    repository: options.repository ?? createJobsRepository(ctx.db),
    clock: ctx.fakes.clock,
    logger: createLogger("silent"),
    concurrency: options.concurrency ?? 4,
    pollIntervalMs: options.pollIntervalMs ?? 20,
    random: () => 0.5,
    timings: { heartbeatMs: options.heartbeatMs ?? 20_000 },
  });
  queues.push(queue);
  return queue;
}

interface Latch {
  started: Promise<void>;
  release(): void;
  wait(): Promise<void>;
}

function latch(): Latch & {
  handler: (payload: unknown, jobCtx: JobContext) => Promise<undefined>;
} {
  let release: () => void = () => undefined;
  let markStarted: () => void = () => undefined;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const wait = async () => {
    markStarted();
    await gate;
  };
  return {
    started,
    release: () => {
      release();
    },
    wait,
    handler: async () => {
      await wait();
      return undefined;
    },
  };
}

function register(
  queue: JobQueue,
  type: JobType,
  handler: (
    payload: z.output<typeof payloadSchema>,
    jobCtx: JobContext,
  ) => Promise<Record<string, unknown> | undefined>,
  options: Partial<{
    max_attempts: number;
    timeout_ms: number;
    concurrency: number;
    group: number;
  }> = {},
): void {
  queue.register(type, {
    payload_schema: payloadSchema,
    handler,
    concurrency: options.concurrency ?? 2,
    timeout_ms: options.timeout_ms ?? 60_000,
    max_attempts: options.max_attempts ?? 3,
    ...(options.group === undefined
      ? {}
      : { concurrency_group: { name: "render", limit: options.group } }),
  });
}

async function stored(id: string) {
  return ctx.db.collection("jobs").findOne({ _id: new Types.ObjectId(id) });
}

function poll(user: TestUser, id: string) {
  return request(ctx.app).get(`/api/v1/jobs/${id}`).set("Cookie", user.cookie);
}

async function waitFor(check: () => Promise<boolean>, timeoutMs = 3_000): Promise<void> {
  await expect.poll(check, { timeout: timeoutMs, interval: 20 }).toBe(true);
}

describe("J-CORE-05 job status and retries", () => {
  it("shows the owner a queued job, then its result, never the payload", async () => {
    const queue = newQueue();
    register(queue, "purge_song", (payload) =>
      Promise.resolve({ purged_song_id: payload.song_id }),
    );
    const ref = await queue.enqueue("purge_song", SONG, owner.id);

    const queued = await poll(owner, ref.id).expect(200).expect("Cache-Control", "no-store");
    expect(jobContract.parse(queued.body)).toMatchObject({ status: "queued", attempts: 0 });
    expect(queued.body).not.toHaveProperty("payload");

    await queue.runUntilIdle();
    const done = jobContract.parse((await poll(owner, ref.id).expect(200)).body);
    expect(done).toMatchObject({
      status: "succeeded",
      progress: 100,
      attempts: 1,
      result: { purged_song_id: SONG.song_id },
    });
    expect(done.finished_at).not.toBeNull();
    const expireAt: unknown = (await stored(ref.id))?.expire_at;
    expect(expireAt).toEqual(new Date(ctx.fakes.clock.now().getTime() + 7 * 86_400_000));
  });

  it("retries with 15 s then 30 s backoff, then fails with the last code", async () => {
    const queue = newQueue();
    register(queue, "purge_song", () =>
      Promise.reject(new AppError("ai_unavailable", "The AI is down.")),
    );
    const ref = await queue.enqueue("purge_song", SONG, owner.id);
    const start = ctx.fakes.clock.now().getTime();

    await queue.runUntilIdle();
    let job = await stored(ref.id);
    expect(job).toMatchObject({ status: "queued", attempts: 1, error: { code: "ai_unavailable" } });
    expect(job?.run_at).toEqual(new Date(start + 15_000));

    ctx.fakes.clock.advance(15_000);
    await queue.runUntilIdle();
    job = await stored(ref.id);
    expect(job?.run_at).toEqual(new Date(start + 15_000 + 30_000));

    ctx.fakes.clock.advance(30_000);
    await queue.runUntilIdle();
    const failed = jobContract.parse((await poll(owner, ref.id).expect(200)).body);
    expect(failed).toMatchObject({
      status: "failed",
      attempts: 3,
      max_attempts: 3,
      error: { code: "ai_unavailable", message: "The AI is down." },
    });
  });

  it("fails a permanent error at once, defers without an attempt, and aborts a timeout", async () => {
    const queue = newQueue();
    register(queue, "purge_song", () =>
      Promise.reject(new PermanentJobError("render_failed", "The render failed.")),
    );
    register(queue, "analyze_take", () => Promise.reject(new JobDeferred(5_000)));
    register(queue, "analyze_beat", () => Promise.reject(new AudioBusyError(8_000)));
    register(
      queue,
      "ingest_audio",
      (_payload, jobCtx) =>
        new Promise((_resolve, reject) => {
          jobCtx.signal.addEventListener("abort", () => {
            reject(new Error("stopped"));
          });
        }),
      { timeout_ms: 50 },
    );
    const permanent = await queue.enqueue("purge_song", SONG, owner.id);
    const deferred = await queue.enqueue("analyze_take", SONG, owner.id);
    const busy = await queue.enqueue("analyze_beat", SONG, owner.id);
    const slow = await queue.enqueue("ingest_audio", SONG, owner.id);
    const now = ctx.fakes.clock.now().getTime();
    await queue.runUntilIdle();

    expect(await stored(permanent.id)).toMatchObject({
      status: "failed",
      attempts: 1,
      error: { code: "render_failed", message: "The render failed." },
    });
    expect(await stored(deferred.id)).toMatchObject({
      status: "queued",
      attempts: 0,
      run_at: new Date(now + 5_000),
    });
    expect(await stored(busy.id)).toMatchObject({
      status: "queued",
      attempts: 0,
      run_at: new Date(now + 8_000),
    });
    expect(await stored(slow.id)).toMatchObject({
      status: "queued",
      attempts: 1,
      error: { code: "job_timeout" },
    });
  });

  it("fails a job whose payload no longer matches its schema with payload_invalid", async () => {
    const queue = newQueue();
    register(queue, "purge_song", () => Promise.resolve(undefined));
    const now = ctx.fakes.clock.now();
    const { insertedId } = await ctx.db.collection("jobs").insertOne({
      type: "purge_song",
      owner_id: new Types.ObjectId(owner.id),
      payload: { song: 42 },
      status: "queued",
      attempts: 0,
      max_attempts: 3,
      run_at: now,
      cancel_requested: false,
      progress: 0,
      created_at: now,
      updated_at: now,
    });
    await queue.runUntilIdle();
    expect(await stored(insertedId.toHexString())).toMatchObject({
      status: "failed",
      attempts: 1,
      error: { code: "payload_invalid" },
    });
  });

  it("leaves no job when the caller's transaction aborts, and a claimable one when it commits", async () => {
    const queue = newQueue();
    register(queue, "purge_song", () => Promise.resolve(undefined));
    await expect(
      ctx.core.withTransaction(async (session) => {
        await queue.enqueue("purge_song", SONG, owner.id, { session });
        throw new Error("the record write failed");
      }),
    ).rejects.toThrow("the record write failed");
    expect(await ctx.db.collection("jobs").countDocuments()).toBe(0);

    const ref = await ctx.core.withTransaction((session) =>
      queue.enqueue("purge_song", SONG, owner.id, { session }),
    );
    await queue.runUntilIdle();
    expect(await stored(ref.id)).toMatchObject({ status: "succeeded" });
  });

  it("refuses payloads that break the contract as programming errors", async () => {
    const queue = newQueue();
    register(queue, "purge_song", () => Promise.resolve(undefined));
    await expect(queue.enqueue("purge_song", { song_id: 1 }, owner.id)).rejects.toThrow("schema");
    await expect(
      queue.enqueue("purge_song", { song_id: "x".repeat(17 * 1024) }, owner.id),
    ).rejects.toThrow("bytes");
    await expect(
      queue.enqueue("purge_song", { ...SONG, owner_id: owner.id }, owner.id),
    ).rejects.toThrow("owner_id");
    await expect(queue.enqueue("render_mix", SONG, owner.id)).rejects.toThrow("No handler");
  });

  it("answers 404 to another artist, for a system job and a malformed id, 401 without a session", async () => {
    const queue = newQueue();
    register(queue, "purge_song", () => Promise.resolve(undefined));
    const mine = await queue.enqueue("purge_song", SONG, owner.id);
    const system = await queue.enqueue("purge_song", SONG, null);
    for (const [user, id] of [
      [other, mine.id],
      [owner, system.id],
      [owner, "xyz"],
    ] as const) {
      const response = await poll(user, id).expect(404);
      expect(problemDetails.parse(response.body).code).toBe("not_found");
    }
    await request(ctx.app).get(`/api/v1/jobs/${mine.id}`).expect(401);
  });
});

describe("J-CORE-06 leases, limits, schedules and concurrency", () => {
  it("requeues an expired lease and ignores the stale worker's completion", async () => {
    const stale = newQueue();
    const gate = latch();
    stale.register("purge_song", {
      payload_schema: payloadSchema,
      handler: gate.handler,
      concurrency: 1,
      timeout_ms: 60_000,
      max_attempts: 3,
    });
    const ref = await stale.enqueue("purge_song", SONG, owner.id);
    const running = stale.runUntilIdle();
    await gate.started;

    ctx.fakes.clock.advance(61_000);
    const sweeper = newQueue();
    expect(await sweeper.recoverExpiredLeases()).toBe(1);
    expect(await stored(ref.id)).toMatchObject({
      status: "queued",
      attempts: 1,
      lease_token: null,
      error: { code: "lease_expired" },
    });

    gate.release();
    await running;
    expect(await stored(ref.id)).toMatchObject({
      status: "queued",
      error: { code: "lease_expired" },
    });
  });

  it("fails an expired lease that has used its attempts", async () => {
    const queue = newQueue();
    const gate = latch();
    queue.register("purge_song", {
      payload_schema: payloadSchema,
      handler: gate.handler,
      concurrency: 1,
      timeout_ms: 60_000,
      max_attempts: 1,
    });
    const ref = await queue.enqueue("purge_song", SONG, owner.id);
    const running = queue.runUntilIdle();
    await gate.started;
    ctx.fakes.clock.advance(61_000);
    expect(await newQueue().recoverExpiredLeases()).toBe(1);
    expect(await stored(ref.id)).toMatchObject({
      status: "failed",
      error: { code: "lease_expired" },
    });
    gate.release();
    await running;
  });

  it("scrubs a send_email payload when its lease expires on the last attempt", async () => {
    const queue = newQueue();
    const gate = latch();
    const hungMailer: Mailer = {
      status: "ok",
      verify: () => Promise.resolve(),
      send: () => gate.wait(),
    };
    registerSendEmail(queue, hungMailer);
    const verifyUrl = "http://localhost:5173/verify-email#token=Zq4lV7sTn0mWc3pX9rB1yK6e";
    const ref = await queue.enqueue(
      "send_email",
      {
        template: "verify_email",
        to: "raat.ka.raja@barz.test",
        data: { verify_url: verifyUrl, expires_in_hours: 24 },
      },
      owner.id,
    );
    const running = queue.runUntilIdle();
    await gate.started;
    await ctx.db
      .collection("jobs")
      .updateOne({ _id: new Types.ObjectId(ref.id) }, { $set: { max_attempts: 1 } });

    ctx.fakes.clock.advance(61_000);
    expect(await queue.recoverExpiredLeases()).toBe(1);
    const failed = await stored(ref.id);
    expect(failed).toMatchObject({ status: "failed", error: { code: "lease_expired" } });
    expect(failed?.payload).toEqual({ template: "verify_email" });
    gate.release();
    await running;
  });

  it("leaves a lease alone when its worker renews it during the sweep", async () => {
    const worker = newQueue();
    const gate = latch();
    register(worker, "purge_song", gate.handler);
    const ref = await worker.enqueue("purge_song", SONG, owner.id);
    const running = worker.runUntilIdle();
    await gate.started;
    ctx.fakes.clock.advance(61_000);

    const base = createJobsRepository(ctx.db);
    const renewingRepository: JobsRepository = {
      ...base,
      async findExpiredLeases(now, limit) {
        const expired = await base.findExpiredLeases(now, limit);
        for (const lease of expired) {
          await base.heartbeat(lease, now, new Date(now.getTime() + 60_000));
        }
        return expired;
      },
    };
    expect(await newQueue({ repository: renewingRepository }).recoverExpiredLeases()).toBe(0);
    const leaseToken: unknown = (await stored(ref.id))?.lease_token;
    expect(await stored(ref.id)).toMatchObject({ status: "running", attempts: 1 });
    expect(typeof leaseToken).toBe("string");

    gate.release();
    await running;
    expect(await stored(ref.id)).toMatchObject({ status: "succeeded" });
  });

  it("keeps a long job claimed while its heartbeats renew the lease", async () => {
    const queue = newQueue({ heartbeatMs: 30 });
    const gate = latch();
    queue.register("purge_song", {
      payload_schema: payloadSchema,
      handler: gate.handler,
      concurrency: 1,
      timeout_ms: 60_000,
      max_attempts: 3,
    });
    const ref = await queue.enqueue("purge_song", SONG, owner.id);
    const running = queue.runUntilIdle();
    await gate.started;
    ctx.fakes.clock.advance(45_000);
    const renewedAt = ctx.fakes.clock.now().getTime() + 60_000;
    await waitFor(async () => {
      const lockedUntil: unknown = (await stored(ref.id))?.locked_until;
      return lockedUntil instanceof Date && lockedUntil.getTime() === renewedAt;
    });
    ctx.fakes.clock.advance(45_000);
    expect(await newQueue().recoverExpiredLeases()).toBe(0);
    gate.release();
    await running;
    expect(await stored(ref.id)).toMatchObject({ status: "succeeded" });
  });

  it("returns the active job for a dedupe key and caps an artist at 10 active jobs per type", async () => {
    const queue = newQueue();
    register(queue, "purge_song", () => Promise.resolve(undefined));
    const first = await queue.enqueue("purge_song", SONG, owner.id, { dedupe_key: "purge_song:1" });
    const again = await queue.enqueue("purge_song", SONG, owner.id, { dedupe_key: "purge_song:1" });
    expect(again.id).toBe(first.id);
    const racing = await Promise.all(
      [1, 2, 3].map(() =>
        queue.enqueue("purge_song", SONG, owner.id, { dedupe_key: "purge_song:2" }),
      ),
    );
    expect(new Set(racing.map((ref) => ref.id)).size).toBe(1);

    register(queue, "analyze_take", () => Promise.resolve(undefined));
    for (let index = 0; index < 10; index += 1) {
      await queue.enqueue("analyze_take", SONG, owner.id);
    }
    const refusal = await queue
      .enqueue("analyze_take", SONG, owner.id)
      .catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(AppError);
    expect(refusal).toMatchObject({ code: "job_limit_reached", status: 429 });
    await expect(queue.enqueue("analyze_take", SONG, other.id)).resolves.toMatchObject({
      status: "queued",
    });
    await expect(queue.enqueue("analyze_take", SONG, null)).resolves.toMatchObject({
      status: "queued",
    });

    for (let index = 2; index < 12; index += 1) {
      await queue.enqueue("purge_song", SONG, owner.id);
    }
    expect(
      await ctx.db.collection("jobs").countDocuments({ type: "purge_song", status: "queued" }),
    ).toBe(12);
  });

  it("keeps one queued scheduled job across instances and queues the next an interval after it ran", async () => {
    const first = newQueue();
    const second = newQueue();
    for (const queue of [first, second]) {
      queue.register("render_sweep", {
        payload_schema: z.strictObject({}),
        handler: () => Promise.resolve(undefined),
        concurrency: 1,
        timeout_ms: 60_000,
        max_attempts: 3,
      });
    }
    await Promise.all([
      first.schedule("render_sweep", { every_ms: 3_600_000 }),
      second.schedule("render_sweep", { every_ms: 3_600_000 }),
    ]);
    expect(await ctx.db.collection("jobs").countDocuments({ type: "render_sweep" })).toBe(1);

    const startedAt = ctx.fakes.clock.now().getTime();
    await first.runUntilIdle();
    const next = await ctx.db
      .collection("jobs")
      .findOne({ type: "render_sweep", status: "queued" });
    expect(next).toMatchObject({ owner_id: null, dedupe_key: "schedule:render_sweep" });
    expect(next?.run_at).toEqual(new Date(startedAt + 3_600_000));
    expect(await ctx.db.collection("jobs").countDocuments({ type: "render_sweep" })).toBe(2);
  });

  it("runs two of three due jobs in a group capped at 2, one at a time for concurrency 1", async () => {
    const queue = newQueue();
    const gates = [latch(), latch(), latch()];
    const types: JobType[] = ["render_chain", "render_mix", "render_master"];
    types.forEach((type, index) => {
      const gate = gates[index];
      if (gate !== undefined) {
        register(queue, type, gate.handler, { group: 2 });
      }
    });
    const single = [latch(), latch()];
    let singleCalls = 0;
    register(
      queue,
      "mix_feedback",
      (payload, jobCtx) =>
        single[singleCalls++]?.handler(payload, jobCtx) ?? Promise.resolve(undefined),
      { concurrency: 1 },
    );
    for (const type of types) {
      await queue.enqueue(type, SONG, owner.id);
    }
    await queue.enqueue("mix_feedback", SONG, owner.id);
    await queue.enqueue("mix_feedback", SONG, owner.id);

    const running = (type?: JobType) =>
      ctx.db
        .collection("jobs")
        .countDocuments({ status: "running", ...(type === undefined ? {} : { type }) });
    queue.start();
    await waitFor(async () => (await running()) === 3);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await running()).toBe(3);
    expect(await running("mix_feedback")).toBe(1);

    const startedRenders = await ctx.db
      .collection("jobs")
      .find({ status: "running", type: { $in: types } })
      .toArray();
    const firstRunning = types.findIndex((type) => startedRenders.some((job) => job.type === type));
    gates[firstRunning]?.release();
    await waitFor(
      async () =>
        (await ctx.db
          .collection("jobs")
          .countDocuments({ type: { $in: types }, status: "queued" })) === 0,
    );
    single[0]?.release();
    await waitFor(
      async () =>
        (await ctx.db
          .collection("jobs")
          .countDocuments({ type: "mix_feedback", status: "succeeded" })) === 1,
    );
    await waitFor(async () => (await running("mix_feedback")) === 1);
    for (const gate of [...gates, ...single]) {
      gate.release();
    }
    await waitFor(async () => (await running()) === 0);
  });

  it("cancels an artist's queued jobs at once and running ones at the next heartbeat", async () => {
    const queue = newQueue({ heartbeatMs: 30 });
    const gate = latch();
    queue.register("purge_song", {
      payload_schema: payloadSchema,
      handler: (_payload, jobCtx) =>
        new Promise((resolve) => {
          void gate.handler(undefined, jobCtx);
          jobCtx.signal.addEventListener("abort", () => {
            resolve(undefined);
          });
        }),
      concurrency: 1,
      timeout_ms: 60_000,
      max_attempts: 3,
    });
    const runningJob = await queue.enqueue("purge_song", SONG, owner.id);
    const running = queue.runUntilIdle();
    await gate.started;
    const queuedJob = await queue.enqueue("purge_song", SONG, owner.id);
    const othersJob = await queue.enqueue("purge_song", SONG, other.id, {
      run_at: new Date(ctx.fakes.clock.now().getTime() + 60_000),
    });

    await queue.cancelAllForUser(owner.id);
    expect(await stored(queuedJob.id)).toMatchObject({
      status: "cancelled",
      error: { code: "cancelled" },
    });
    await running;
    expect(await stored(runningJob.id)).toMatchObject({ status: "cancelled" });
    expect(await stored(othersJob.id)).toMatchObject({ status: "queued" });
    expect(await queue.countRunningForUser(owner.id)).toBe(0);
    await queue.deleteAllForUser(owner.id);
    expect(
      await ctx.db.collection("jobs").countDocuments({ owner_id: new Types.ObjectId(owner.id) }),
    ).toBe(0);
  });

  it("hands a running job back with its attempt refunded when the worker stops", async () => {
    const queue = newQueue();
    queue.register("purge_song", {
      payload_schema: payloadSchema,
      handler: (_payload, jobCtx) =>
        new Promise((_resolve, reject) => {
          jobCtx.signal.addEventListener("abort", () => {
            reject(new Error("stopped"));
          });
        }),
      concurrency: 1,
      timeout_ms: 60_000,
      max_attempts: 3,
    });
    const ref = await queue.enqueue("purge_song", SONG, owner.id);
    queue.start();
    await waitFor(async () => (await stored(ref.id))?.status === "running");
    await queue.stop(50);
    expect(await stored(ref.id)).toMatchObject({
      status: "queued",
      attempts: 0,
      lease_token: null,
    });
  });
});

describe("J-CORE-06 stopping during a claim", () => {
  it("hands back a job claimed after stop began, with its attempt refunded", async () => {
    const base = createJobsRepository(ctx.db);
    const claimGate = latch();
    const gatedClaims: Promise<unknown>[] = [];
    const slowClaims: JobsRepository = {
      ...base,
      async claim(input) {
        if (gatedClaims.length > 0) {
          return base.claim(input);
        }
        const claimed = claimGate.wait().then(() => base.claim(input));
        gatedClaims.push(claimed);
        return claimed;
      },
    };
    const queue = newQueue({ repository: slowClaims });
    let handlerStarted = false;
    register(queue, "purge_song", (_payload, jobCtx) => {
      handlerStarted = true;
      return new Promise((_resolve, reject) => {
        jobCtx.signal.addEventListener("abort", () => {
          reject(new Error("stopped"));
        });
      });
    });
    const ref = await queue.enqueue("purge_song", SONG, owner.id);
    queue.start();
    await claimGate.started;

    const stopped = queue.stop(50);
    claimGate.release();
    await stopped;
    await Promise.all(gatedClaims);
    await sleep(50);

    expect(handlerStarted).toBe(false);
    expect(queue.runningCount()).toBe(0);
    expect(await stored(ref.id)).toMatchObject({
      status: "queued",
      attempts: 0,
      lease_token: null,
    });
  });
});

describe("J-CORE-06 the worker outside the caller's transaction", () => {
  it("keeps polling after an enqueue inside a transaction and commits handler writes on their own", async () => {
    const repository = createJobsRepository(ctx.db);
    let markIdle: () => void = () => undefined;
    const idle = new Promise<void>((resolve) => {
      markIdle = resolve;
    });
    const queue = newQueue({
      pollIntervalMs: 250,
      repository: {
        ...repository,
        async claim(input) {
          const claimed = await repository.claim(input);
          if (claimed === null) {
            markIdle();
          }
          return claimed;
        },
      },
    });
    const probes = ctx.db.model(
      "JobWriteProbe",
      new Schema({ job_id: String }),
      "job_write_probes",
    );
    const committedOnTheirOwn: boolean[] = [];
    register(queue, "purge_song", async (_payload, jobCtx) => {
      await probes.create({ job_id: jobCtx.job_id });
      const seen = await ctx.db.collection("job_write_probes").findOne({ job_id: jobCtx.job_id });
      committedOnTheirOwn.push(seen !== null);
      return undefined;
    });
    queue.start();
    await idle;

    const first = await ctx.core.withTransaction(async (session) => {
      const ref = await queue.enqueue("purge_song", SONG, owner.id, { session });
      await sleep(50);
      return ref;
    });
    await waitFor(async () => (await stored(first.id))?.status === "succeeded");

    const now = ctx.fakes.clock.now();
    const second = await repository.insert(
      {
        type: "purge_song",
        owner_id: owner.id,
        payload: SONG,
        max_attempts: 3,
        run_at: now,
        dedupe_key: null,
      },
      now,
    );
    await waitFor(async () => (await stored(second.id))?.status === "succeeded");
    expect(committedOnTheirOwn).toEqual([true, true]);
  });
});

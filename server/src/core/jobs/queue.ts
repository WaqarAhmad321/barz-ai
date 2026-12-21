import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import type { ClientSession } from "mongoose";
import type { z } from "zod";
import { JOB_TYPES, type Job, type JobRef, type JobType } from "@barz/shared";
import type { Clock } from "../clock.js";
import { AppError } from "../http/errors.js";
import { AudioBusyError, AudioRejectedError } from "../integrations/audio-service.js";
import type { Logger } from "../logger.js";
import { toJobDto } from "./jobs.dto.js";
import { JobDeferred, PermanentJobError, RetryableJobError } from "./errors.js";
import {
  isDuplicateKeyError,
  type ExpiredLease,
  type JobError,
  type JobPayload,
  type JobRecord,
  type JobsRepository,
  type Lease,
} from "./jobs.repository.js";
import {
  FAILED_RETENTION_MS,
  HEARTBEAT_MS,
  LEASE_MS,
  MAX_DEFERRAL_MS,
  PROGRESS_WRITE_INTERVAL_MS,
  SUCCEEDED_RETENTION_MS,
  SWEEP_INTERVAL_MS,
  backoffMs,
  nextDailyRun,
  nextScheduledRun,
  type JobSchedule,
} from "./timing.js";

export const PAYLOAD_MAX_BYTES = 16 * 1024;
export const RESULT_MAX_BYTES = 16 * 1024;
export const ACTIVE_JOBS_PER_USER_PER_TYPE = 10;
// Clean-up work is never capped, so deleting a song or an account never answers 429; events are
// not capped either, so a burst of finished imports never loses its messages.
const UNCAPPED_JOB_TYPES: ReadonlySet<JobType> = new Set([
  "send_integration_event",
  "purge_song",
  "delete_account",
  "cleanup_storage",
  "render_sweep",
]);
const SWEEP_BATCH = 100;
const RUN_UNTIL_IDLE_MAX_JOBS = 1_000;

export interface JobContext {
  job_id: string;
  owner_id: string | null;
  attempt: number;
  signal: AbortSignal;
  progress(percent: number): Promise<void>;
  logger: Logger;
}

export type JobResult = JobPayload | undefined;

export interface ConcurrencyGroup {
  name: string;
  limit: number;
}

export interface JobDefinition<Schema extends z.ZodType<JobPayload>> {
  payload_schema: Schema;
  handler: (payload: z.output<Schema>, ctx: JobContext) => Promise<JobResult>;
  concurrency: number;
  concurrency_group?: ConcurrencyGroup;
  timeout_ms: number;
  max_attempts: number;
  delete_on_success?: boolean;
  redact_payload_on_failure?: (payload: JobPayload) => JobPayload;
}

interface RegisteredJob {
  concurrency: number;
  group: ConcurrencyGroup | null;
  timeout_ms: number;
  max_attempts: number;
  delete_on_success: boolean;
  redact: ((payload: JobPayload) => JobPayload) | null;
  validate(payload: unknown): boolean;
  run(payload: unknown, ctx: JobContext): Promise<JobResult>;
}

export interface EnqueueOptions {
  dedupe_key?: string;
  run_at?: Date;
  session?: ClientSession;
}

export interface JobQueueTimings {
  leaseMs: number;
  heartbeatMs: number;
  sweepIntervalMs: number;
}

export interface JobQueueDeps {
  repository: JobsRepository;
  clock: Clock;
  logger: Logger;
  concurrency: number;
  pollIntervalMs: number;
  timings?: Partial<JobQueueTimings>;
  random?: () => number;
}

export interface JobQueue {
  register<Schema extends z.ZodType<JobPayload>>(
    type: JobType,
    definition: JobDefinition<Schema>,
  ): void;
  enqueue(
    type: JobType,
    payload: JobPayload,
    ownerId: string | null,
    options?: EnqueueOptions,
  ): Promise<JobRef>;
  schedule(type: JobType, schedule: JobSchedule): Promise<void>;
  getJobForOwner(ownerId: string, jobId: string): Promise<Job | null>;
  cancelAllForUser(userId: string): Promise<void>;
  countRunningForUser(userId: string): Promise<number>;
  deleteAllForUser(userId: string): Promise<void>;
  typesWithoutHandler(): JobType[];
  recoverExpiredLeases(): Promise<number>;
  runUntilIdle(): Promise<void>;
  start(): void;
  stop(graceMs: number): Promise<void>;
  runningCount(): number;
}

type AbortReason = "timeout" | "cancelled" | "shutdown" | "lease_lost";

class JobAbort extends Error {
  readonly reason: AbortReason;

  constructor(reason: AbortReason) {
    super(`Job aborted: ${reason}.`);
    this.name = "JobAbort";
    this.reason = reason;
  }
}

type Outcome =
  | { kind: "succeeded"; result: JobPayload | null }
  | { kind: "failed"; error: JobError }
  | { kind: "retry"; error: JobError }
  | { kind: "deferred"; delayMs: number }
  | { kind: "cancelled" }
  | { kind: "released" }
  | { kind: "abandoned" };

interface RunningJob {
  type: JobType;
  group: string | null;
  controller: AbortController;
  done: Promise<void>;
}

const MESSAGES = {
  payload_invalid: "This task's input was not valid, so it was not run.",
  handler_failed: "Something went wrong with this task. It will be retried.",
  job_timeout: "This task took too long.",
  lease_expired: "The worker running this task stopped.",
  deferred_too_long: "This task waited too long to start and was stopped.",
  cancelled: "This task was cancelled.",
  audio_rejected: "The audio could not be processed.",
} as const;

function byteLength(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

function isPlainObject(value: unknown): value is JobPayload {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function abortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error("The job was aborted.");
}

function rejectOnAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    if (signal.aborted) {
      reject(abortError(signal));
      return;
    }
    signal.addEventListener(
      "abort",
      () => {
        reject(abortError(signal));
      },
      { once: true },
    );
  });
}

export function createJobQueue(deps: JobQueueDeps): JobQueue {
  const { repository, clock, logger } = deps;
  const timings: JobQueueTimings = {
    leaseMs: deps.timings?.leaseMs ?? LEASE_MS,
    heartbeatMs: deps.timings?.heartbeatMs ?? HEARTBEAT_MS,
    sweepIntervalMs: deps.timings?.sweepIntervalMs ?? SWEEP_INTERVAL_MS,
  };
  const random = deps.random ?? Math.random;
  // Mongoose keeps a caller's transaction session in AsyncLocalStorage, and timers and promises
  // inherit the context they start in. Every timer and handler runs in the context the queue was
  // built in, so an enqueue inside a transaction never binds the worker to that session.
  const detached = AsyncLocalStorage.snapshot();
  const workerId = `${hostname()}:${String(process.pid)}:${randomUUID().slice(0, 8)}`;
  const registry = new Map<JobType, RegisteredJob>();
  const groups = new Map<string, number>();
  const schedules = new Map<JobType, JobSchedule>();
  const running = new Map<string, RunningJob>();
  const worker = {
    started: false,
    stopping: false,
    inFlightPoll: null as Promise<void> | null,
    pollAgain: false,
    pollTimer: null as NodeJS.Timeout | null,
    sweepTimer: null as NodeJS.Timeout | null,
  };

  function logFailure(message: string) {
    return (error: unknown) => {
      logger.error({ err: error }, message);
    };
  }

  function countRunning(predicate: (job: RunningJob) => boolean): number {
    let count = 0;
    for (const job of running.values()) {
      if (predicate(job)) {
        count += 1;
      }
    }
    return count;
  }

  function typesWithCapacity(): JobType[] {
    if (running.size >= deps.concurrency) {
      return [];
    }
    const types: JobType[] = [];
    for (const [type, definition] of registry) {
      const group = definition.group;
      if (countRunning((job) => job.type === type) >= definition.concurrency) {
        continue;
      }
      if (group !== null && countRunning((job) => job.group === group.name) >= group.limit) {
        continue;
      }
      types.push(type);
    }
    return types;
  }

  async function claim(types: readonly JobType[]): Promise<JobRecord | null> {
    if (types.length === 0) {
      return null;
    }
    const now = clock.now();
    return repository.claim({
      types,
      now,
      locked_until: new Date(now.getTime() + timings.leaseMs),
      lease_token: randomUUID(),
      worker_id: workerId,
    });
  }

  function failurePayload(type: JobType, payload: JobPayload): JobPayload | null {
    const redact = registry.get(type)?.redact ?? null;
    return redact === null ? null : redact(payload);
  }

  function classify(error: unknown, signal: AbortSignal, jobLogger: Logger): Outcome {
    if (signal.aborted && signal.reason instanceof JobAbort) {
      switch (signal.reason.reason) {
        case "timeout":
          return { kind: "retry", error: { code: "job_timeout", message: MESSAGES.job_timeout } };
        case "cancelled":
          return { kind: "cancelled" };
        case "shutdown":
          return { kind: "released" };
        case "lease_lost":
          return { kind: "abandoned" };
      }
    }
    if (error instanceof JobDeferred) {
      return { kind: "deferred", delayMs: error.delayMs };
    }
    if (error instanceof AudioBusyError) {
      return { kind: "deferred", delayMs: error.retryAfterMs };
    }
    if (error instanceof PermanentJobError) {
      return { kind: "failed", error: { code: error.code, message: error.message } };
    }
    if (error instanceof AudioRejectedError) {
      jobLogger.warn({ err: error, service_code: error.serviceCode }, "audio service rejected");
      return {
        kind: "failed",
        error: { code: error.serviceCode, message: MESSAGES.audio_rejected },
      };
    }
    if (error instanceof RetryableJobError || error instanceof AppError) {
      jobLogger.warn({ err: error }, "job attempt failed");
      return { kind: "retry", error: { code: error.code, message: error.message } };
    }
    jobLogger.error({ err: error }, "job handler failed");
    return { kind: "retry", error: { code: "handler_failed", message: MESSAGES.handler_failed } };
  }

  async function enqueueNextScheduled(job: JobRecord): Promise<void> {
    const schedule = schedules.get(job.type);
    if (schedule === undefined) {
      return;
    }
    const startedAt = job.started_at ?? clock.now();
    await enqueue(job.type, {}, null, {
      dedupe_key: `schedule:${job.type}`,
      run_at: nextScheduledRun(schedule, startedAt),
    });
  }

  async function settle(
    job: JobRecord,
    definition: RegisteredJob,
    lease: Lease,
    outcome: Outcome,
    jobLogger: Logger,
  ): Promise<void> {
    const now = clock.now();
    const failedUntil = new Date(now.getTime() + FAILED_RETENTION_MS);
    const redacted = failurePayload(job.type, job.payload);
    let finished = false;
    let written = false;
    switch (outcome.kind) {
      case "succeeded":
        written = definition.delete_on_success
          ? await repository.deleteRunning(lease)
          : await repository.succeed(
              lease,
              now,
              outcome.result,
              new Date(now.getTime() + SUCCEEDED_RETENTION_MS),
            );
        finished = true;
        break;
      case "failed":
        written = await repository.finish(
          lease,
          now,
          "failed",
          outcome.error,
          failedUntil,
          redacted,
        );
        finished = true;
        break;
      case "cancelled":
        written = await repository.finish(
          lease,
          now,
          "cancelled",
          { code: "cancelled", message: MESSAGES.cancelled },
          failedUntil,
          redacted,
        );
        finished = true;
        break;
      case "retry":
        if (job.attempts >= job.max_attempts) {
          written = await repository.finish(
            lease,
            now,
            "failed",
            outcome.error,
            failedUntil,
            redacted,
          );
          finished = true;
        } else {
          const runAt = new Date(now.getTime() + backoffMs(job.attempts, random));
          written = await repository.requeue(lease, now, runAt, outcome.error, false);
        }
        break;
      case "deferred": {
        const runAt = new Date(now.getTime() + outcome.delayMs);
        if (runAt.getTime() - job.created_at.getTime() > MAX_DEFERRAL_MS) {
          written = await repository.finish(
            lease,
            now,
            "failed",
            { code: "deferred_too_long", message: MESSAGES.deferred_too_long },
            failedUntil,
            redacted,
          );
          finished = true;
        } else {
          written = await repository.requeue(lease, now, runAt, job.error, true);
        }
        break;
      }
      case "released":
        written = await repository.requeue(lease, now, now, job.error, true);
        break;
      case "abandoned":
        jobLogger.warn("job lease lost; another worker owns it now");
        return;
    }
    if (!written) {
      jobLogger.info({ outcome: outcome.kind }, "job completion ignored: the lease moved on");
      return;
    }
    jobLogger.info({ outcome: outcome.kind, attempt: job.attempts }, "job attempt ended");
    if (finished) {
      await enqueueNextScheduled(job);
    }
  }

  async function execute(
    job: JobRecord,
    definition: RegisteredJob,
    lease: Lease,
    controller: AbortController,
  ): Promise<void> {
    const jobLogger = logger.child({ job_id: job.id, job_type: job.type });
    let lastProgressAt = Number.NEGATIVE_INFINITY;
    const ctx: JobContext = {
      job_id: job.id,
      owner_id: job.owner_id,
      attempt: job.attempts,
      signal: controller.signal,
      logger: jobLogger,
      async progress(percent) {
        const at = performance.now();
        if (at - lastProgressAt < PROGRESS_WRITE_INTERVAL_MS) {
          return;
        }
        lastProgressAt = at;
        const value = Math.min(100, Math.max(0, Math.round(percent)));
        await repository.setProgress(lease, value, clock.now());
      },
    };

    const beat = async () => {
      const now = clock.now();
      const state = await repository.heartbeat(
        lease,
        now,
        new Date(now.getTime() + timings.leaseMs),
      );
      if (state === null) {
        controller.abort(new JobAbort("lease_lost"));
      } else if (state.cancel_requested) {
        controller.abort(new JobAbort("cancelled"));
      }
    };
    const heartbeat = setInterval(() => {
      beat().then(
        () => undefined,
        (error: unknown) => {
          jobLogger.warn({ err: error }, "job heartbeat failed");
          controller.abort(new JobAbort("lease_lost"));
        },
      );
    }, timings.heartbeatMs);
    const timeout = setTimeout(() => {
      controller.abort(new JobAbort("timeout"));
    }, definition.timeout_ms);

    let outcome: Outcome;
    try {
      if (!definition.validate(job.payload)) {
        outcome = {
          kind: "failed",
          error: { code: "payload_invalid", message: MESSAGES.payload_invalid },
        };
      } else {
        const work = definition.run(job.payload, ctx);
        work.catch(() => undefined);
        const result = await Promise.race([work, rejectOnAbort(controller.signal)]);
        if (controller.signal.aborted) {
          throw abortError(controller.signal);
        }
        if (
          result !== undefined &&
          (!isPlainObject(result) || byteLength(result) > RESULT_MAX_BYTES)
        ) {
          throw new PermanentJobError("handler_failed", MESSAGES.handler_failed);
        }
        outcome = { kind: "succeeded", result: result ?? null };
      }
    } catch (error) {
      outcome = classify(error, controller.signal, jobLogger);
    } finally {
      clearInterval(heartbeat);
      clearTimeout(timeout);
    }
    await settle(job, definition, lease, outcome, jobLogger);
  }

  function startJob(job: JobRecord): RunningJob | null {
    const definition = registry.get(job.type);
    if (definition === undefined || job.lease_token === null) {
      return null;
    }
    const lease = { id: job.id, lease_token: job.lease_token };
    const controller = new AbortController();
    const entry: RunningJob = {
      type: job.type,
      group: definition.group?.name ?? null,
      controller,
      done: Promise.resolve(),
    };
    running.set(job.id, entry);
    entry.done = detached(() =>
      execute(job, definition, lease, controller)
        .catch(logFailure("settling a job failed"))
        .finally(() => {
          running.delete(job.id);
          kick();
        }),
    );
    return entry;
  }

  // A claim that lands after stop() began goes straight back, attempt refunded, unstarted.
  async function startClaimed(job: JobRecord): Promise<void> {
    if (!worker.stopping) {
      startJob(job);
      return;
    }
    if (job.lease_token !== null) {
      const now = clock.now();
      const lease = { id: job.id, lease_token: job.lease_token };
      await repository.requeue(lease, now, now, job.error, true);
    }
  }

  async function fillSlots(): Promise<void> {
    while (!worker.stopping) {
      const job = await claim(typesWithCapacity());
      if (job === null) {
        return;
      }
      await startClaimed(job);
    }
  }

  function schedulePoll(delayMs: number): void {
    if (!worker.started || worker.stopping) {
      return;
    }
    if (worker.pollTimer !== null) {
      clearTimeout(worker.pollTimer);
    }
    worker.pollTimer = setTimeout(() => {
      worker.pollTimer = null;
      poll();
    }, delayMs);
  }

  function poll(): void {
    if (worker.inFlightPoll !== null) {
      worker.pollAgain = true;
      return;
    }
    worker.inFlightPoll = fillSlots()
      .catch(logFailure("claiming jobs failed"))
      .finally(() => {
        worker.inFlightPoll = null;
        if (worker.pollAgain) {
          worker.pollAgain = false;
          schedulePoll(0);
        } else {
          schedulePoll(deps.pollIntervalMs);
        }
      })
      .catch(logFailure("scheduling the next poll failed"));
  }

  function kick(): void {
    if (worker.started && !worker.stopping) {
      detached(schedulePoll, 0);
    }
  }

  async function enqueue(
    type: JobType,
    payload: JobPayload,
    ownerId: string | null,
    options: EnqueueOptions = {},
  ): Promise<JobRef> {
    const definition = registry.get(type);
    if (definition === undefined) {
      throw new Error(`No handler is registered for the ${type} job type.`);
    }
    if (!isPlainObject(payload) || "owner_id" in payload) {
      throw new Error(`A ${type} payload is a plain object without owner_id.`);
    }
    if (byteLength(payload) > PAYLOAD_MAX_BYTES) {
      throw new Error(`A ${type} payload is over ${String(PAYLOAD_MAX_BYTES)} bytes.`);
    }
    if (!definition.validate(payload)) {
      throw new Error(`The ${type} payload failed its schema.`);
    }
    const { session } = options;
    const dedupeKey = options.dedupe_key ?? null;
    if (dedupeKey !== null) {
      const existing = await repository.findActiveByDedupeKey(dedupeKey, session);
      if (existing !== null) {
        return { id: existing.id, status: existing.status };
      }
    }
    if (ownerId !== null && !UNCAPPED_JOB_TYPES.has(type)) {
      const active = await repository.countActiveForOwner(ownerId, type, session);
      if (active >= ACTIVE_JOBS_PER_USER_PER_TYPE) {
        throw new AppError(
          "job_limit_reached",
          "You already have 10 of these tasks waiting or running. Wait for one to finish, then try again.",
        );
      }
    }
    const now = clock.now();
    try {
      const created = await repository.insert(
        {
          type,
          owner_id: ownerId,
          payload,
          max_attempts: definition.max_attempts,
          run_at: options.run_at ?? now,
          dedupe_key: dedupeKey,
        },
        now,
        session,
      );
      kick();
      return { id: created.id, status: created.status };
    } catch (error) {
      if (dedupeKey === null || session !== undefined || !isDuplicateKeyError(error)) {
        throw error;
      }
      const winner = await repository.findActiveByDedupeKey(dedupeKey);
      if (winner === null) {
        throw error;
      }
      return { id: winner.id, status: winner.status };
    }
  }

  async function recoverExpiredLease(lease: ExpiredLease, now: Date): Promise<boolean> {
    const error = { code: "lease_expired", message: MESSAGES.lease_expired };
    if (lease.attempts < lease.max_attempts) {
      const runAt = new Date(now.getTime() + backoffMs(lease.attempts, random));
      return repository.requeueExpiredLease(lease, now, runAt, error);
    }
    const failed = await repository.failExpiredLease(
      lease,
      now,
      error,
      new Date(now.getTime() + FAILED_RETENTION_MS),
      failurePayload(lease.type, lease.payload),
    );
    if (failed) {
      const job = await repository.findById(lease.id);
      if (job !== null) {
        await enqueueNextScheduled(job);
      }
    }
    return failed;
  }

  async function recoverExpiredLeases(): Promise<number> {
    const now = clock.now();
    const expired = await repository.findExpiredLeases(now, SWEEP_BATCH);
    let recovered = 0;
    for (const lease of expired) {
      if (await recoverExpiredLease(lease, now)) {
        running.get(lease.id)?.controller.abort(new JobAbort("lease_lost"));
        recovered += 1;
      }
    }
    if (recovered > 0) {
      logger.warn({ recovered }, "requeued jobs whose worker stopped");
    }
    return recovered;
  }

  return {
    register(type, definition) {
      if (registry.has(type)) {
        throw new Error(`The ${type} job type is already registered.`);
      }
      const group = definition.concurrency_group ?? null;
      if (group !== null) {
        const known = groups.get(group.name);
        if (known !== undefined && known !== group.limit) {
          throw new Error(`Concurrency group ${group.name} has two different limits.`);
        }
        groups.set(group.name, group.limit);
      }
      const schema = definition.payload_schema;
      registry.set(type, {
        concurrency: definition.concurrency,
        group,
        timeout_ms: definition.timeout_ms,
        max_attempts: definition.max_attempts,
        delete_on_success: definition.delete_on_success ?? false,
        redact: definition.redact_payload_on_failure ?? null,
        validate: (payload) => schema.safeParse(payload).success,
        run: (payload, ctx) => definition.handler(schema.parse(payload), ctx),
      });
    },

    enqueue,

    async schedule(type, schedule) {
      schedules.set(type, schedule);
      const now = clock.now();
      const runAt =
        "every_ms" in schedule ? now : nextDailyRun(now, schedule.daily_at, schedule.time_zone);
      await enqueue(type, {}, null, { dedupe_key: `schedule:${type}`, run_at: runAt });
    },

    async getJobForOwner(ownerId, jobId) {
      const job = await repository.findForOwner(ownerId, jobId);
      return job === null ? null : toJobDto(job);
    },

    async cancelAllForUser(userId) {
      const now = clock.now();
      await repository.cancelQueuedForOwner(
        userId,
        now,
        { code: "cancelled", message: MESSAGES.cancelled },
        new Date(now.getTime() + FAILED_RETENTION_MS),
      );
      await repository.requestCancelRunningForOwner(userId, now);
    },

    countRunningForUser(userId) {
      return repository.countRunningForOwner(userId);
    },

    deleteAllForUser(userId) {
      return repository.deleteAllForOwner(userId);
    },

    typesWithoutHandler() {
      return JOB_TYPES.filter((type) => !registry.has(type));
    },

    recoverExpiredLeases,

    async runUntilIdle() {
      for (let runs = 0; runs < RUN_UNTIL_IDLE_MAX_JOBS; runs += 1) {
        const job = await claim([...registry.keys()]);
        if (job === null) {
          return;
        }
        await startJob(job)?.done;
      }
      throw new Error(`runUntilIdle ran ${String(RUN_UNTIL_IDLE_MAX_JOBS)} jobs without settling.`);
    },

    start() {
      if (worker.started) {
        return;
      }
      worker.started = true;
      detached(() => {
        worker.sweepTimer = setInterval(() => {
          recoverExpiredLeases().catch(logFailure("the stuck-job sweep failed"));
        }, timings.sweepIntervalMs);
        schedulePoll(0);
      });
    },

    async stop(graceMs) {
      worker.stopping = true;
      if (worker.pollTimer !== null) {
        clearTimeout(worker.pollTimer);
      }
      if (worker.sweepTimer !== null) {
        clearInterval(worker.sweepTimer);
      }
      if (worker.inFlightPoll !== null) {
        await worker.inFlightPoll;
      }
      const all = () => Promise.allSettled([...running.values()].map((job) => job.done));
      const grace = new AbortController();
      await Promise.race([
        all(),
        sleep(graceMs, undefined, { signal: grace.signal }).catch(() => undefined),
      ]);
      grace.abort();
      for (const job of running.values()) {
        job.controller.abort(new JobAbort("shutdown"));
      }
      await all();
    },

    runningCount() {
      return running.size;
    },
  };
}

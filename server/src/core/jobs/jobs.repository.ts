import mongoose, { Types, type ClientSession, type Connection } from "mongoose";
import type { JobStatus, JobType } from "@barz/shared";
import { toObjectIdOrNull, toOwnerObjectId } from "../db/ids.js";
import { jobModel } from "./job.model.js";

export type JobPayload = Record<string, unknown>;

export interface JobError {
  code: string;
  message: string;
}

export interface JobRecord {
  id: string;
  type: JobType;
  owner_id: string | null;
  payload: JobPayload;
  status: JobStatus;
  attempts: number;
  max_attempts: number;
  run_at: Date;
  lease_token: string | null;
  cancel_requested: boolean;
  progress: number;
  result: JobPayload | null;
  error: JobError | null;
  dedupe_key: string | null;
  started_at: Date | null;
  finished_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface JobRow {
  _id: Types.ObjectId;
  type: JobType;
  owner_id: Types.ObjectId | null;
  payload: unknown;
  status: JobStatus;
  attempts: number;
  max_attempts: number;
  run_at: Date;
  lease_token: string | null;
  cancel_requested: boolean;
  progress: number;
  result: unknown;
  error: JobError | null;
  dedupe_key?: string;
  started_at: Date | null;
  finished_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

function isPlainObject(value: unknown): value is JobPayload {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toRecord(row: JobRow): JobRecord {
  return {
    id: row._id.toHexString(),
    type: row.type,
    owner_id: row.owner_id === null ? null : row.owner_id.toHexString(),
    payload: isPlainObject(row.payload) ? row.payload : {},
    status: row.status,
    attempts: row.attempts,
    max_attempts: row.max_attempts,
    run_at: row.run_at,
    lease_token: row.lease_token,
    cancel_requested: row.cancel_requested,
    progress: row.progress,
    result: isPlainObject(row.result) ? row.result : null,
    error: row.error,
    dedupe_key: row.dedupe_key ?? null,
    started_at: row.started_at,
    finished_at: row.finished_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

const ACTIVE_STATUSES: readonly JobStatus[] = ["queued", "running"];
const DUPLICATE_KEY = 11000;

export function isDuplicateKeyError(error: unknown): boolean {
  return error instanceof mongoose.mongo.MongoServerError && error.code === DUPLICATE_KEY;
}

export interface NewJob {
  type: JobType;
  owner_id: string | null;
  payload: JobPayload;
  max_attempts: number;
  run_at: Date;
  dedupe_key: string | null;
}

export interface ClaimInput {
  types: readonly JobType[];
  now: Date;
  locked_until: Date;
  lease_token: string;
  worker_id: string;
}

export interface Lease {
  id: string;
  lease_token: string;
}

export interface ExpiredLease extends Lease {
  type: JobType;
  payload: JobPayload;
  attempts: number;
  max_attempts: number;
  started_at: Date | null;
}

export interface JobStats {
  active_by_type: Record<string, number>;
  oldest_queued_at: Date | null;
  failed_since: number;
}

export interface JobsRepository {
  insert(job: NewJob, now: Date, session?: ClientSession): Promise<JobRecord>;
  findActiveByDedupeKey(key: string, session?: ClientSession): Promise<JobRecord | null>;
  countActiveForOwner(ownerId: string, type: JobType, session?: ClientSession): Promise<number>;
  claim(input: ClaimInput): Promise<JobRecord | null>;
  heartbeat(
    lease: Lease,
    now: Date,
    lockedUntil: Date,
  ): Promise<{ cancel_requested: boolean } | null>;
  setProgress(lease: Lease, progress: number, now: Date): Promise<void>;
  succeed(lease: Lease, now: Date, result: JobPayload | null, expireAt: Date): Promise<boolean>;
  deleteRunning(lease: Lease): Promise<boolean>;
  finish(
    lease: Lease,
    now: Date,
    status: "failed" | "cancelled",
    error: JobError,
    expireAt: Date,
    payload: JobPayload | null,
  ): Promise<boolean>;
  requeue(
    lease: Lease,
    now: Date,
    runAt: Date,
    error: JobError | null,
    refundAttempt: boolean,
  ): Promise<boolean>;
  findExpiredLeases(now: Date, limit: number): Promise<ExpiredLease[]>;
  failExpiredLease(
    lease: Lease,
    now: Date,
    error: JobError,
    expireAt: Date,
    payload: JobPayload | null,
  ): Promise<boolean>;
  requeueExpiredLease(lease: Lease, now: Date, runAt: Date, error: JobError): Promise<boolean>;
  findForOwner(ownerId: string, jobId: string): Promise<JobRecord | null>;
  findById(jobId: string): Promise<JobRecord | null>;
  cancelQueuedForOwner(ownerId: string, now: Date, error: JobError, expireAt: Date): Promise<void>;
  requestCancelRunningForOwner(ownerId: string, now: Date): Promise<void>;
  countRunningForOwner(ownerId: string): Promise<number>;
  deleteAllForOwner(ownerId: string): Promise<void>;
  stats(failedSince: Date): Promise<JobStats>;
}

export function createJobsRepository(db: Connection): JobsRepository {
  const Job = jobModel(db);
  const leaseFilter = (lease: Lease) => ({
    _id: new Types.ObjectId(lease.id),
    lease_token: lease.lease_token,
    status: "running" as const,
  });
  // The sweep writes only while the lease is still expired, so a heartbeat landing between its
  // read and its write keeps the job with the worker that renewed it.
  const expiredLeaseFilter = (lease: Lease, now: Date) => ({
    ...leaseFilter(lease),
    locked_until: mongoose.trusted({ $lt: now }),
  });
  const released = { locked_until: null, lease_token: null, worker_id: null };

  async function finishWhere(
    filter: ReturnType<typeof leaseFilter>,
    now: Date,
    status: "failed" | "cancelled",
    error: JobError,
    expireAt: Date,
    payload: JobPayload | null,
  ): Promise<boolean> {
    const outcome = await Job.updateOne(filter, {
      $set: {
        status,
        error,
        finished_at: now,
        expire_at: expireAt,
        updated_at: now,
        ...(payload === null ? {} : { payload }),
        ...released,
      },
      $unset: { dedupe_key: 1 },
    });
    return outcome.modifiedCount === 1;
  }

  async function requeueWhere(
    filter: ReturnType<typeof leaseFilter>,
    now: Date,
    runAt: Date,
    error: JobError | null,
    attemptDelta: 0 | -1,
  ): Promise<boolean> {
    const outcome = await Job.updateOne(filter, {
      $set: { status: "queued", run_at: runAt, error, updated_at: now, ...released },
      ...(attemptDelta === 0 ? {} : { $inc: { attempts: attemptDelta } }),
    });
    return outcome.modifiedCount === 1;
  }

  return {
    async insert(job, now, session) {
      const created = await new Job({
        type: job.type,
        owner_id: job.owner_id === null ? null : toOwnerObjectId(job.owner_id),
        payload: job.payload,
        status: "queued",
        attempts: 0,
        max_attempts: job.max_attempts,
        run_at: job.run_at,
        ...(job.dedupe_key === null ? {} : { dedupe_key: job.dedupe_key }),
        created_at: now,
        updated_at: now,
      }).save(session === undefined ? {} : { session });
      return toRecord(created.toObject<JobRow>());
    },

    async findActiveByDedupeKey(key, session) {
      const row = await Job.findOne(
        { dedupe_key: key },
        null,
        session === undefined ? {} : { session },
      ).lean<JobRow>();
      return row === null ? null : toRecord(row);
    },

    countActiveForOwner(ownerId, type, session) {
      return Job.countDocuments(
        {
          owner_id: toOwnerObjectId(ownerId),
          type,
          status: mongoose.trusted({ $in: ACTIVE_STATUSES }),
        },
        session === undefined ? {} : { session },
      );
    },

    async claim(input) {
      const row = await Job.findOneAndUpdate(
        {
          status: "queued",
          type: mongoose.trusted({ $in: input.types }),
          run_at: mongoose.trusted({ $lte: input.now }),
        },
        {
          $set: {
            status: "running",
            lease_token: input.lease_token,
            worker_id: input.worker_id,
            locked_until: input.locked_until,
            started_at: input.now,
            updated_at: input.now,
          },
          $inc: { attempts: 1 },
        },
        { sort: { run_at: 1 }, returnDocument: "after" },
      ).lean<JobRow>();
      return row === null ? null : toRecord(row);
    },

    async heartbeat(lease, now, lockedUntil) {
      const row = await Job.findOneAndUpdate(
        leaseFilter(lease),
        { $set: { locked_until: lockedUntil, updated_at: now } },
        { returnDocument: "after", projection: { cancel_requested: 1 } },
      ).lean<{ cancel_requested: boolean }>();
      return row === null ? null : { cancel_requested: row.cancel_requested };
    },

    async setProgress(lease, progress, now) {
      await Job.updateOne(leaseFilter(lease), { $set: { progress, updated_at: now } });
    },

    async succeed(lease, now, result, expireAt) {
      const outcome = await Job.updateOne(leaseFilter(lease), {
        $set: {
          status: "succeeded",
          progress: 100,
          result,
          error: null,
          finished_at: now,
          expire_at: expireAt,
          updated_at: now,
          ...released,
        },
        $unset: { dedupe_key: 1 },
      });
      return outcome.modifiedCount === 1;
    },

    async deleteRunning(lease) {
      const outcome = await Job.deleteOne(leaseFilter(lease));
      return outcome.deletedCount === 1;
    },

    finish(lease, now, status, error, expireAt, payload) {
      return finishWhere(leaseFilter(lease), now, status, error, expireAt, payload);
    },

    requeue(lease, now, runAt, error, refundAttempt) {
      return requeueWhere(leaseFilter(lease), now, runAt, error, refundAttempt ? -1 : 0);
    },

    failExpiredLease(lease, now, error, expireAt, payload) {
      return finishWhere(expiredLeaseFilter(lease, now), now, "failed", error, expireAt, payload);
    },

    requeueExpiredLease(lease, now, runAt, error) {
      return requeueWhere(expiredLeaseFilter(lease, now), now, runAt, error, 0);
    },

    async findExpiredLeases(now, limit) {
      const rows = await Job.find(
        { status: "running", locked_until: mongoose.trusted({ $lt: now }) },
        { type: 1, payload: 1, lease_token: 1, attempts: 1, max_attempts: 1, started_at: 1 },
      )
        .limit(limit)
        .lean<
          Pick<
            JobRow,
            "_id" | "type" | "payload" | "lease_token" | "attempts" | "max_attempts" | "started_at"
          >[]
        >();
      return rows.flatMap((row) =>
        row.lease_token === null
          ? []
          : [
              {
                id: row._id.toHexString(),
                lease_token: row.lease_token,
                type: row.type,
                payload: isPlainObject(row.payload) ? row.payload : {},
                attempts: row.attempts,
                max_attempts: row.max_attempts,
                started_at: row.started_at,
              },
            ],
      );
    },

    async findForOwner(ownerId, jobId) {
      const id = toObjectIdOrNull(jobId);
      if (id === null) {
        return null;
      }
      const row = await Job.findOne({ _id: id, owner_id: toOwnerObjectId(ownerId) }).lean<JobRow>();
      return row === null ? null : toRecord(row);
    },

    async findById(jobId) {
      const id = toObjectIdOrNull(jobId);
      if (id === null) {
        return null;
      }
      const row = await Job.findById(id).lean<JobRow>();
      return row === null ? null : toRecord(row);
    },

    async cancelQueuedForOwner(ownerId, now, error, expireAt) {
      await Job.updateMany(
        { owner_id: toOwnerObjectId(ownerId), status: "queued" },
        {
          $set: {
            status: "cancelled",
            error,
            finished_at: now,
            expire_at: expireAt,
            updated_at: now,
          },
          $unset: { dedupe_key: 1 },
        },
      );
    },

    async requestCancelRunningForOwner(ownerId, now) {
      await Job.updateMany(
        { owner_id: toOwnerObjectId(ownerId), status: "running" },
        { $set: { cancel_requested: true, updated_at: now } },
      );
    },

    countRunningForOwner(ownerId) {
      return Job.countDocuments({ owner_id: toOwnerObjectId(ownerId), status: "running" });
    },

    async deleteAllForOwner(ownerId) {
      await Job.deleteMany({ owner_id: toOwnerObjectId(ownerId) });
    },

    async stats(failedSince) {
      const active = await Job.aggregate<{ _id: string; count: number }>([
        { $match: { status: { $in: ACTIVE_STATUSES } } },
        { $group: { _id: "$type", count: { $sum: 1 } } },
      ]);
      const oldest = await Job.findOne({ status: "queued" }, { run_at: 1 })
        .sort({ run_at: 1 })
        .lean<{ run_at: Date }>();
      const failed = await Job.countDocuments({
        status: "failed",
        finished_at: mongoose.trusted({ $gte: failedSince }),
      });
      return {
        active_by_type: Object.fromEntries(active.map((row) => [row._id, row.count])),
        oldest_queued_at: oldest?.run_at ?? null,
        failed_since: failed,
      };
    },
  };
}

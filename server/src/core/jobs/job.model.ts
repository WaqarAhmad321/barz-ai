/* eslint-disable @typescript-eslint/no-unsafe-class-instance-assignment -- Mongoose types schema path options as a class, and object literals are how its schemas are written. */
import { Schema, type Connection } from "mongoose";
import {
  JOB_ERROR_CODE_MAX_LENGTH,
  JOB_ERROR_MESSAGE_MAX_LENGTH,
  JOB_STATUSES,
  JOB_TYPES,
} from "@barz/shared";

export const DEDUPE_KEY_MAX_LENGTH = 200;

const jobErrorSchema = new Schema(
  {
    code: { type: String, required: true, maxlength: JOB_ERROR_CODE_MAX_LENGTH },
    message: { type: String, required: true, maxlength: JOB_ERROR_MESSAGE_MAX_LENGTH },
  },
  { _id: false, strict: "throw" },
);

const jobSchema = new Schema(
  {
    type: { type: String, enum: JOB_TYPES, required: true },
    owner_id: { type: Schema.Types.ObjectId, default: null },
    payload: { type: Schema.Types.Mixed, required: true },
    status: { type: String, enum: JOB_STATUSES, required: true },
    attempts: { type: Number, required: true, min: 0 },
    max_attempts: { type: Number, required: true, min: 1 },
    run_at: { type: Date, required: true },
    locked_until: { type: Date, default: null },
    lease_token: { type: String, default: null },
    worker_id: { type: String, default: null },
    cancel_requested: { type: Boolean, default: false },
    progress: { type: Number, default: 0, min: 0, max: 100 },
    result: { type: Schema.Types.Mixed, default: null },
    error: { type: jobErrorSchema, default: null },
    dedupe_key: { type: String, maxlength: DEDUPE_KEY_MAX_LENGTH },
    started_at: { type: Date, default: null },
    finished_at: { type: Date, default: null },
    expire_at: { type: Date, default: null },
    created_at: { type: Date, required: true },
    updated_at: { type: Date, required: true },
  },
  { collection: "jobs", versionKey: false, strict: "throw", autoIndex: false, minimize: false },
);
jobSchema.index({ status: 1, type: 1, run_at: 1 });
jobSchema.index({ status: 1, locked_until: 1 });
jobSchema.index({ owner_id: 1, type: 1, status: 1 });
jobSchema.index(
  { dedupe_key: 1 },
  { unique: true, partialFilterExpression: { dedupe_key: { $type: "string" } } },
);
jobSchema.index({ expire_at: 1 }, { expireAfterSeconds: 0 });

function compile(db: Connection) {
  return db.model("Job", jobSchema);
}
export type JobModel = ReturnType<typeof compile>;

const models = new WeakMap<Connection, JobModel>();

export function jobModel(db: Connection): JobModel {
  let model = models.get(db);
  if (model === undefined) {
    model = compile(db);
    models.set(db, model);
  }
  return model;
}

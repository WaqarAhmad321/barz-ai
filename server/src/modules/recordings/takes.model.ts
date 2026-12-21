import { Schema, type Connection } from "mongoose";
import {
  INGEST_FAILURE_CODES,
  LATENCY_SOURCES,
  TAKE_NAME_MAX,
  TAKE_ROLES,
  TAKE_SOURCES,
  TAKE_STATUSES,
  TIMING_HINTS,
} from "@barz/shared";

const timingSchema = new Schema(
  {
    beat_anchor_ms: { type: Number, required: true, min: -60_000, max: 600_000 },
    latency_ms: { type: Number, required: true, min: 0, max: 1000 },
    latency_source: { type: String, enum: LATENCY_SOURCES, required: true },
    nudge_ms: { type: Number, default: 0, min: -2000, max: 2000 },
    start_measure: { type: Number, default: null, min: 1 },
  },
  { _id: false, strict: "throw" },
);

export const takeSchema = new Schema(
  {
    owner_id: { type: Schema.Types.ObjectId, required: true },
    song_id: { type: Schema.Types.ObjectId, required: true },
    beat_id: { type: Schema.Types.ObjectId, default: null },
    lyric_version_id: { type: Schema.Types.ObjectId, default: null },
    lyric_scope: { type: Schema.Types.Mixed, default: null },
    source: { type: String, enum: TAKE_SOURCES, required: true },
    timing_hint: { type: String, enum: [...TIMING_HINTS, null], default: null },
    take_number: { type: Number, required: true, min: 1 },
    name: { type: String, required: true, minlength: 1, maxlength: TAKE_NAME_MAX },
    notes: { type: String, default: "", maxlength: 1000 },
    role: { type: String, enum: TAKE_ROLES, required: true },
    is_best: { type: Boolean, default: false },
    status: { type: String, enum: TAKE_STATUSES, required: true },
    failure_code: { type: String, enum: [...INGEST_FAILURE_CODES, null], default: null },
    analysis_status: {
      type: String,
      enum: ["pending", "running", "ready", "failed"],
      default: "pending",
    },
    files: {
      original_id: { type: Schema.Types.ObjectId, required: true },
      processing_id: { type: Schema.Types.ObjectId, default: null },
      sync_id: { type: Schema.Types.ObjectId, default: null },
      stream_id: { type: Schema.Types.ObjectId, default: null },
      peaks_id: { type: Schema.Types.ObjectId, default: null },
    },
    duration_ms: { type: Number, default: null, min: 0 },
    original: { type: Schema.Types.Mixed, default: null },
    timing: { type: timingSchema, required: true },
    capture: { type: Schema.Types.Mixed, default: null },
    idempotency_key: { type: String, default: null, maxlength: 64 },
    cleaned_from: { type: Schema.Types.ObjectId, default: null },
    created_at: { type: Date, required: true },
    updated_at: { type: Date, required: true },
  },
  { collection: "takes", versionKey: false, strict: "throw", autoIndex: false, minimize: false },
);
takeSchema.index({ owner_id: 1, song_id: 1, created_at: -1, _id: -1 });
takeSchema.index({ owner_id: 1, created_at: -1, _id: -1 });
takeSchema.index({ owner_id: 1, song_id: 1, role: 1, created_at: -1, _id: -1 });
takeSchema.index({ song_id: 1, take_number: 1 }, { unique: true });
takeSchema.index(
  { owner_id: 1, song_id: 1, role: 1 },
  { unique: true, partialFilterExpression: { is_best: true } },
);
takeSchema.index({ owner_id: 1, beat_id: 1 });
takeSchema.index(
  { owner_id: 1, idempotency_key: 1 },
  { unique: true, partialFilterExpression: { idempotency_key: { $type: "string" } } },
);

function compile(db: Connection) {
  return db.model("Take", takeSchema);
}
export type TakeModel = ReturnType<typeof compile>;

const models = new WeakMap<Connection, TakeModel>();

export function takeModel(db: Connection): TakeModel {
  let model = models.get(db);
  if (model === undefined) {
    model = compile(db);
    models.set(db, model);
  }
  return model;
}

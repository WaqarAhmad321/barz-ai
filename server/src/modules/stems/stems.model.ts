import { Schema, type Connection } from "mongoose";
import {
  FLOW_TEMPO_SOURCES,
  STEM_SOURCE_KINDS,
  STEM_SPLIT_FAILURE_CODES,
  STEM_SPLIT_STATUSES,
  STEM_SPLIT_TITLE_MAX,
} from "@barz/shared";

const stemFileSchema = new Schema(
  {
    file_id: { type: Schema.Types.ObjectId, required: true },
    peaks_file_id: { type: Schema.Types.ObjectId, required: true },
    duration_ms: { type: Number, required: true, min: 0 },
  },
  { _id: false, strict: "throw" },
);

const stemSetSchema = new Schema(
  {
    vocals: { type: stemFileSchema, required: true },
    drums: { type: stemFileSchema, required: true },
    bass: { type: stemFileSchema, required: true },
    other: { type: stemFileSchema, required: true },
  },
  { _id: false, strict: "throw" },
);

const flowSchema = new Schema(
  {
    status: { type: String, enum: ["ready", "failed"], required: true },
    tempo_source: { type: String, enum: [...FLOW_TEMPO_SOURCES, null], default: null },
    bpm: { type: Number, default: null, min: 0 },
    syllable_count: { type: Number, default: null, min: 0 },
    syllables_per_beat: { type: Number, default: null, min: 0 },
    pocket_ms: { type: Number, default: null },
    tightness_ms: { type: Number, default: null, min: 0 },
  },
  { _id: false, strict: "throw" },
);

const sourceSchema = new Schema(
  {
    kind: { type: String, enum: STEM_SOURCE_KINDS, required: true },
    file_id: { type: Schema.Types.ObjectId, required: true },
    take_id: { type: Schema.Types.ObjectId, default: null },
    song_id: { type: Schema.Types.ObjectId, default: null },
  },
  { _id: false, strict: "throw" },
);

export const stemSplitSchema = new Schema(
  {
    owner_id: { type: Schema.Types.ObjectId, required: true },
    title: { type: String, required: true, minlength: 1, maxlength: STEM_SPLIT_TITLE_MAX * 2 },
    status: { type: String, enum: STEM_SPLIT_STATUSES, required: true },
    failure_code: { type: String, enum: [...STEM_SPLIT_FAILURE_CODES, null], default: null },
    source: { type: sourceSchema, required: true },
    duration_ms: { type: Number, default: null, min: 0 },
    stems: { type: stemSetSchema, default: null },
    flow: { type: flowSchema, default: null },
    beat_id: { type: Schema.Types.ObjectId, default: null },
    cleaned_take_id: { type: Schema.Types.ObjectId, default: null },
    job_id: { type: Schema.Types.ObjectId, default: null },
    created_at: { type: Date, required: true },
    updated_at: { type: Date, required: true },
  },
  {
    collection: "stem_splits",
    versionKey: false,
    strict: "throw",
    autoIndex: false,
    minimize: false,
  },
);
stemSplitSchema.index({ owner_id: 1, created_at: -1, _id: -1 });
stemSplitSchema.index({ owner_id: 1, status: 1 });
stemSplitSchema.index({ owner_id: 1, "source.song_id": 1 });

function compile(db: Connection) {
  return db.model("StemSplit", stemSplitSchema);
}
export type StemSplitModel = ReturnType<typeof compile>;

const models = new WeakMap<Connection, StemSplitModel>();

export function stemSplitModel(db: Connection): StemSplitModel {
  let model = models.get(db);
  if (model === undefined) {
    model = compile(db);
    models.set(db, model);
  }
  return model;
}

import { Schema, type Connection } from "mongoose";
import {
  BEAT_IMPORT_SOURCES,
  BEAT_STATUSES,
  BEAT_TITLE_MAX,
  CUSTOM_TAGS_MAX,
  GENRE_IDS,
  INGEST_FAILURE_CODES,
  SONG_MOODS,
} from "@barz/shared";

const CASE_INSENSITIVE = { locale: "en", strength: 2 } as const;
const BPM = { type: Number, default: null, min: 40, max: 240 } as const;

const keySchema = new Schema(
  {
    pitch_class: { type: Number, required: true, min: 0, max: 11 },
    mode: { type: String, enum: ["major", "minor"], required: true },
    confidence: { type: Number, min: 0, max: 1 },
  },
  { _id: false, strict: "throw" },
);

export const beatSchema = new Schema(
  {
    owner_id: { type: Schema.Types.ObjectId, required: true },
    title: { type: String, required: true, minlength: 1, maxlength: BEAT_TITLE_MAX },
    producer: { type: String, default: null, maxlength: 120 },
    license_note: { type: String, default: null, maxlength: 500 },
    notes: { type: String, default: null, maxlength: 2000 },
    status: { type: String, enum: BEAT_STATUSES, required: true },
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
    content_sha256: { type: String, required: true, match: /^[0-9a-f]{64}$/ },
    duration_ms: { type: Number, default: null, min: 0 },
    original: { type: Schema.Types.Mixed, default: null },
    bpm_detected: BPM,
    bpm_confidence: { type: Number, default: null, min: 0, max: 1 },
    bpm_confirmed: BPM,
    bpm: BPM,
    key_detected: { type: keySchema, default: null },
    key_confirmed: { type: keySchema, default: null },
    key: { type: keySchema, default: null },
    downbeat_shift: { type: Number, default: 0, min: 0, max: 3 },
    grid_revision: { type: Number, default: 0, min: 0 },
    energy_mean: { type: Number, default: null, min: 0, max: 1 },
    moods: { type: [String], enum: SONG_MOODS, default: [] },
    genres: { type: [String], enum: GENRE_IDS, default: [] },
    custom_tags: {
      type: [String],
      default: [],
      validate: (tags: string[]) => tags.length <= CUSTOM_TAGS_MAX,
    },
    import_source: { type: String, enum: BEAT_IMPORT_SOURCES, default: "upload" },
    // Set while an imported beat still owes the artist a WhatsApp message; cleared once sent.
    import_notify: { type: String, enum: ["whatsapp", null], default: null },
    archived_at: { type: Date, default: null },
    last_used_at: { type: Date, default: null },
    created_at: { type: Date, required: true },
    updated_at: { type: Date, required: true },
  },
  { collection: "beats", versionKey: false, strict: "throw", autoIndex: false, minimize: false },
);
beatSchema.index({ owner_id: 1, archived_at: 1, created_at: -1, _id: -1 });
beatSchema.index({ owner_id: 1, bpm: 1, _id: 1 });
beatSchema.index({ owner_id: 1, title: 1, _id: 1 }, { collation: CASE_INSENSITIVE });
beatSchema.index({ owner_id: 1, duration_ms: 1, _id: 1 });
beatSchema.index({ owner_id: 1, last_used_at: -1, _id: -1 });
beatSchema.index({ owner_id: 1, moods: 1 });
beatSchema.index({ owner_id: 1, genres: 1 });
beatSchema.index({ owner_id: 1, custom_tags: 1 });
beatSchema.index({ owner_id: 1, content_sha256: 1 }, { unique: true });

function compile(db: Connection) {
  return db.model("Beat", beatSchema);
}
export type BeatModel = ReturnType<typeof compile>;

const models = new WeakMap<Connection, BeatModel>();

export function beatModel(db: Connection): BeatModel {
  let model = models.get(db);
  if (model === undefined) {
    model = compile(db);
    models.set(db, model);
  }
  return model;
}

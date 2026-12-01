import { Schema, type Connection } from "mongoose";
import {
  LANGUAGE_BALANCES,
  NEXT_STEPS,
  SONG_LANGUAGES,
  SONG_MOODS,
  SONG_STATUSES,
  SONG_TITLE_MAX,
  STATUS_SOURCES,
  VERSION_NAME_MAX,
  VERSION_REASONS,
} from "@barz/shared";

// The draft is parsed by the shared Zod contract before every write, so it is stored as given.
const draftField = { type: Schema.Types.Mixed, required: true } as const;

const statsSchema = new Schema(
  {
    section_count: { type: Number, required: true },
    bar_count: { type: Number, required: true },
    word_count: { type: Number, required: true },
  },
  { _id: false, strict: "throw" },
);

const briefSchema = new Schema(
  {
    theme: { type: String, default: null },
    moods: { type: [{ type: String, enum: SONG_MOODS }], default: [] },
    tone: { type: String, default: null },
    story: { type: String, default: null },
    notes: { type: String, default: null },
    bpm_min: { type: Number, default: null },
    bpm_max: { type: Number, default: null },
    language_mix: {
      languages: { type: [{ type: String, enum: SONG_LANGUAGES }], required: true },
      balance: { type: String, enum: LANGUAGE_BALANCES, required: true },
    },
  },
  { _id: false, strict: "throw" },
);

const statusChangeSchema = new Schema(
  {
    id: { type: Schema.Types.ObjectId, required: true },
    from: { type: String, enum: SONG_STATUSES, default: null },
    to: { type: String, enum: SONG_STATUSES, required: true },
    source: { type: String, enum: STATUS_SOURCES, required: true },
    at: { type: Date, required: true },
  },
  { _id: false, strict: "throw" },
);

// Only owner_id is required: a purged song stays as a tombstone of owner and deletion times.
const songSchema = new Schema(
  {
    owner_id: { type: Schema.Types.ObjectId, required: true },
    title: { type: String, maxlength: SONG_TITLE_MAX },
    brief: briefSchema,
    status: { type: String, enum: SONG_STATUSES },
    status_source: { type: String, enum: STATUS_SOURCES },
    status_history: { type: [statusChangeSchema], default: undefined },
    draft: { type: Schema.Types.Mixed },
    draft_revision: { type: Number },
    draft_stats: statsSchema,
    draft_updated_at: { type: Date, default: null },
    search_text: { type: String },
    milestones: {
      has_main_take: { type: Boolean },
      has_mix: { type: Boolean },
      has_master: { type: Boolean },
    },
    progress: { type: Number },
    next_step: { type: String, enum: [...NEXT_STEPS, null] },
    beat_id: { type: Schema.Types.ObjectId, default: null },
    version_seq: { type: Number },
    archived_at: { type: Date, default: null },
    deleted_at: { type: Date, default: null },
    expire_at: { type: Date, default: null },
    activity_at: { type: Date },
    created_at: { type: Date },
    updated_at: { type: Date },
  },
  { collection: "songs", versionKey: false, strict: "throw", autoIndex: false, minimize: false },
);

const versionSchema = new Schema(
  {
    owner_id: { type: Schema.Types.ObjectId, required: true },
    song_id: { type: Schema.Types.ObjectId, required: true },
    number: { type: Number, required: true },
    name: { type: String, default: null, maxlength: VERSION_NAME_MAX },
    reason: { type: String, enum: VERSION_REASONS, required: true },
    context: { type: Schema.Types.Mixed, default: null },
    pinned_by_take: { type: Boolean, default: false },
    draft: draftField,
    draft_revision: { type: Number, required: true },
    stats: { type: statsSchema, required: true },
    content_hash: { type: String, required: true },
    created_at: { type: Date, required: true },
  },
  { collection: "song_versions", versionKey: false, strict: "throw", autoIndex: false },
);

songSchema.index({ owner_id: 1, archived_at: 1, activity_at: -1, _id: -1 });
songSchema.index({ owner_id: 1, archived_at: 1, status: 1, activity_at: -1, _id: -1 });
songSchema.index({ owner_id: 1, archived_at: 1, created_at: -1, _id: -1 });
songSchema.index(
  { owner_id: 1, archived_at: 1, title: 1, _id: 1 },
  { collation: { locale: "en", strength: 2 } },
);
songSchema.index({ owner_id: 1, archived_at: 1, progress: -1, _id: -1 });
songSchema.index(
  { owner_id: 1, beat_id: 1 },
  { partialFilterExpression: { beat_id: { $type: "objectId" } } },
);
songSchema.index({ expire_at: 1 }, { expireAfterSeconds: 0 });

versionSchema.index({ song_id: 1, number: 1 }, { unique: true });
versionSchema.index({ owner_id: 1, song_id: 1, number: -1 });
versionSchema.index({ owner_id: 1, song_id: 1, created_at: -1, _id: -1 });
versionSchema.index({ owner_id: 1, song_id: 1, name: 1, pinned_by_take: 1, number: -1 });

function compile(db: Connection) {
  return {
    songs: db.model("Song", songSchema),
    versions: db.model("SongVersion", versionSchema),
  };
}
export type SongModels = ReturnType<typeof compile>;

const models = new WeakMap<Connection, SongModels>();

export function songModels(db: Connection): SongModels {
  let compiled = models.get(db);
  if (compiled === undefined) {
    compiled = compile(db);
    models.set(db, compiled);
  }
  return compiled;
}

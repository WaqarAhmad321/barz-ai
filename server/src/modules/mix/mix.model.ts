import { Schema, type Connection } from "mongoose";
import {
  MIX_STYLES,
  PRESET_IDS,
  RENDER_FORMATS,
  RENDER_KINDS,
  RENDER_STAGES,
  RENDER_STATUSES,
  RENDER_VARIANTS,
  REORDERABLE_STAGES,
  USER_PRESET_NAME_MAX,
} from "@barz/shared";

// Settings are checked by the mix contracts, and plans by the audio service, before they are
// stored, so nested settings and plans are kept as given.
const parsed = { type: Schema.Types.Mixed, default: null } as const;
// Names are bounded in code points by the contract; one code point is at most two UTF-16 units.
const NAME_MAX_CODE_UNITS = USER_PRESET_NAME_MAX * 2;

const trackSchema = new Schema(
  {
    take_id: { type: Schema.Types.ObjectId, required: true },
    role: { type: String, enum: ["main", "double", "adlib"], required: true },
    preset: { type: String, enum: [...PRESET_IDS, null], default: null },
    macros: { type: Schema.Types.Mixed, default: {} },
    overrides: { type: Schema.Types.Mixed, default: {} },
    bypass: { type: Schema.Types.Mixed, default: {} },
    stage_order: parsed,
    gain_trim_db: { type: Number, default: 0 },
    auto_level: { type: Boolean, default: true },
    pan: { type: Number, default: 0 },
    mute: { type: Boolean, default: false },
    nudge_ms: { type: Number, default: 0 },
    clip: parsed,
    sends: { type: Schema.Types.Mixed, default: { reverb_db: null, delay_db: null } },
    // The analysis the auto engineer last ran on, kept so edits never pick up a newer one.
    auto: { type: Schema.Types.Mixed, required: true },
    auto_gain_db: { type: Number, default: null },
    auto_gain_stem_hash: { type: String, default: null },
    // What /v1/dsp/plan returned for the settings above.
    resolved: { type: Schema.Types.Mixed, required: true },
  },
  { _id: true, minimize: false },
);

export const mixSchema = new Schema(
  {
    owner_id: { type: Schema.Types.ObjectId, required: true },
    song_id: { type: Schema.Types.ObjectId, required: true },
    revision: { type: Number, required: true, min: 0 },
    style: { type: String, enum: MIX_STYLES, required: true },
    beat: { type: Schema.Types.Mixed, required: true },
    tracks: { type: [trackSchema], default: [] },
    buses: { type: Schema.Types.Mixed, required: true },
    master: { type: Schema.Types.Mixed, required: true },
    feedback: { type: Schema.Types.Mixed, required: true },
    staging: parsed,
    created_at: { type: Date, required: true },
    updated_at: { type: Date, required: true },
  },
  { collection: "mixes", versionKey: false, strict: "throw", autoIndex: false, minimize: false },
);
mixSchema.index({ owner_id: 1, song_id: 1 }, { unique: true });
mixSchema.index({ owner_id: 1, "tracks.take_id": 1 });

export const renderSchema = new Schema(
  {
    owner_id: { type: Schema.Types.ObjectId, required: true },
    song_id: { type: Schema.Types.ObjectId, required: true },
    mix_id: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, enum: RENDER_KINDS, required: true },
    track_id: { type: Schema.Types.ObjectId, default: null },
    take_id: { type: Schema.Types.ObjectId, default: null },
    variant: { type: String, enum: RENDER_VARIANTS, required: true },
    range: parsed,
    solo: { type: [String], default: [] },
    format: { type: String, enum: RENDER_FORMATS, required: true },
    settings_hash: { type: String, required: true },
    dsp_version: { type: String, required: true },
    plan: { type: Schema.Types.Mixed, required: true },
    mix_snapshot: parsed,
    inputs: { type: Schema.Types.Mixed, required: true },
    status: { type: String, enum: RENDER_STATUSES, required: true },
    progress: { type: Number, default: 0, min: 0, max: 100 },
    stage: { type: String, enum: [...RENDER_STAGES, null], default: null },
    stems_done: { type: Number, default: null },
    stems_total: { type: Number, default: null },
    // Storage keys reserved for this render's outputs when it is created.
    output_keys: { type: Schema.Types.Mixed, required: true },
    job_id: { type: Schema.Types.ObjectId, default: null },
    attempts: { type: Number, default: 0 },
    error: parsed,
    files: { type: Schema.Types.Mixed, default: { audio: null, listen: null, peaks: null } },
    sample_rate: { type: Number, default: null },
    channels: { type: Number, default: null },
    duration_ms: { type: Number, default: null },
    playback_gain_db: { type: Number, default: null },
    measurements: parsed,
    input_measurements: parsed,
    stage_report: parsed,
    master_result: parsed,
    track_gains: parsed,
    staging: parsed,
    beat_id: { type: Schema.Types.ObjectId, default: null },
    in_history: { type: Boolean, default: false },
    finished_at: { type: Date, default: null },
    keep: { type: Boolean, default: false },
    last_used_at: { type: Date, required: true },
    expires_at: { type: Date, default: null },
    created_at: { type: Date, required: true },
    updated_at: { type: Date, required: true },
  },
  { collection: "renders", versionKey: false, strict: "throw", autoIndex: false, minimize: false },
);
renderSchema.index({ owner_id: 1, settings_hash: 1 }, { unique: true });
renderSchema.index({ owner_id: 1, song_id: 1, kind: 1, created_at: -1, _id: -1 });
renderSchema.index(
  { owner_id: 1, song_id: 1, finished_at: -1, _id: -1 },
  { partialFilterExpression: { in_history: true } },
);
renderSchema.index(
  { owner_id: 1, finished_at: -1, _id: -1 },
  { partialFilterExpression: { in_history: true } },
);
renderSchema.index({ owner_id: 1, beat_id: 1 }, { partialFilterExpression: { in_history: true } });
renderSchema.index(
  { expires_at: 1 },
  { partialFilterExpression: { expires_at: { $type: "date" } } },
);
renderSchema.index({ owner_id: 1, last_used_at: 1 });
renderSchema.index({ owner_id: 1, take_id: 1 });

export const userPresetSchema = new Schema(
  {
    owner_id: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, minlength: 1, maxlength: NAME_MAX_CODE_UNITS },
    preset: { type: String, enum: [...PRESET_IDS, null], default: null },
    macros: { type: Schema.Types.Mixed, default: {} },
    overrides: { type: Schema.Types.Mixed, default: {} },
    stage_order: { type: [{ type: String, enum: REORDERABLE_STAGES }], required: true },
    created_at: { type: Date, required: true },
  },
  {
    collection: "mix_user_presets",
    versionKey: false,
    strict: "throw",
    autoIndex: false,
    minimize: false,
  },
);
userPresetSchema.index({ owner_id: 1, created_at: -1, _id: -1 });

function compile(db: Connection) {
  return {
    mixes: db.model("Mix", mixSchema),
    renders: db.model("Render", renderSchema),
    userPresets: db.model("UserPreset", userPresetSchema),
  };
}
export type MixModels = ReturnType<typeof compile>;

const models = new WeakMap<Connection, MixModels>();

export function mixModels(db: Connection): MixModels {
  let compiled = models.get(db);
  if (compiled === undefined) {
    compiled = compile(db);
    models.set(db, compiled);
  }
  return compiled;
}

import { Schema, type Connection } from "mongoose";
import { ANALYSIS_RUN_STATUSES } from "@barz/shared";

// Results are checked by the audio-contract mirrors and the shared contracts before they are
// stored, so they are kept as given.
const parsed = { type: Schema.Types.Mixed, default: null } as const;

export const analysisSchema = new Schema(
  {
    owner_id: { type: Schema.Types.ObjectId, required: true },
    subject: {
      kind: { type: String, enum: ["beat", "take"], required: true },
      id: { type: Schema.Types.ObjectId, required: true },
    },
    song_id: { type: Schema.Types.ObjectId, default: null },
    status: { type: String, enum: ANALYSIS_RUN_STATUSES, required: true },
    job_id: { type: Schema.Types.ObjectId, default: null },
    progress: parsed,
    rerun_requested: { type: Boolean, default: false },
    requested_stages: { type: [String], enum: ["signal", "align", "delivery"], default: [] },
    beat_wait_count: { type: Number, default: 0, min: 0, max: 20 },
    // Signal and alignment outputs kept so a nudge or grid change can re-time without re-running them.
    stage_data: parsed,
    // The AI feedback on this result: status, job and the saved result.
    feedback: parsed,
    analyzer_version: { type: String, default: null },
    params_hash: { type: String, default: null },
    inputs: { type: Schema.Types.Mixed, required: true },
    beat: parsed,
    take: parsed,
    duration_ms: { type: Number, default: null },
    data_file_id: { type: Schema.Types.ObjectId, default: null },
    error: parsed,
    started_at: { type: Date, default: null },
    completed_at: { type: Date, default: null },
    created_at: { type: Date, required: true },
    updated_at: { type: Date, required: true },
  },
  { collection: "analyses", versionKey: false, strict: "throw", autoIndex: false, minimize: false },
);
analysisSchema.index({ owner_id: 1, "subject.kind": 1, "subject.id": 1, created_at: -1 });
analysisSchema.index({ owner_id: 1, song_id: 1 });
analysisSchema.index({ job_id: 1 });

function compile(db: Connection) {
  return db.model("Analysis", analysisSchema);
}
export type AnalysisModel = ReturnType<typeof compile>;

const models = new WeakMap<Connection, AnalysisModel>();

export function analysisModel(db: Connection): AnalysisModel {
  let model = models.get(db);
  if (model === undefined) {
    model = compile(db);
    models.set(db, model);
  }
  return model;
}

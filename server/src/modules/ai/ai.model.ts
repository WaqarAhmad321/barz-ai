import { Schema, type Connection } from "mongoose";
import {
  MESSAGE_ROLES,
  MESSAGE_STATUSES,
  SUGGESTION_KINDS,
  SUGGESTION_SOURCES,
  SUGGESTION_STATUSES,
} from "@barz/shared";

// Summaries and superseded replies stay server-side, so the stored vocabularies are wider than the API's.
export const STORED_ROLES = [...MESSAGE_ROLES, "summary"] as const;
export const STORED_STATUSES = [...MESSAGE_STATUSES, "superseded"] as const;

// Directions, reports, targets and checks are parsed by the shared contracts and the output
// schemas before they are stored, so they are kept as given.
const parsed = { type: Schema.Types.Mixed, default: null } as const;

const usageSchema = new Schema(
  {
    input: { type: Number, default: 0 },
    output: { type: Number, default: 0 },
    cache_read: { type: Number, default: 0 },
    cache_write: { type: Number, default: 0 },
  },
  { _id: false, strict: "throw" },
);

export const chatMessageSchema = new Schema(
  {
    owner_id: { type: Schema.Types.ObjectId, required: true },
    song_id: { type: Schema.Types.ObjectId, required: true },
    role: { type: String, enum: STORED_ROLES, required: true },
    text: { type: String, default: "", maxlength: 16_000 },
    status: { type: String, enum: STORED_STATUSES, required: true },
    excluded: { type: Boolean, default: false },
    reply_to: { type: Schema.Types.ObjectId, default: null },
    selection: parsed,
    suggestion_ids: { type: [Schema.Types.ObjectId], default: [] },
    model: { type: String, default: null },
    error_code: { type: String, default: null },
    summary_text: { type: String, default: null, maxlength: 2_500 },
    decisions: { type: [String], default: undefined },
    rejected: { type: [String], default: undefined },
    open_threads: { type: [String], default: undefined },
    covers_until_id: { type: Schema.Types.ObjectId, default: null },
    prompt_version: { type: String, default: null },
    usage: { type: usageSchema, default: null },
    cost_micro_usd: { type: Number, default: 0 },
    heartbeat_at: { type: Date, default: null },
    stop_requested_at: { type: Date, default: null },
    created_at: { type: Date, required: true },
    updated_at: { type: Date, required: true },
  },
  { collection: "chat_messages", versionKey: false, strict: "throw", autoIndex: false },
);
chatMessageSchema.index({ owner_id: 1, song_id: 1, _id: -1 });
chatMessageSchema.index({ owner_id: 1, song_id: 1, role: 1, _id: -1 });
chatMessageSchema.index(
  { song_id: 1 },
  { unique: true, partialFilterExpression: { status: "streaming" } },
);

export const suggestionSchema = new Schema(
  {
    owner_id: { type: Schema.Types.ObjectId, required: true },
    song_id: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, enum: SUGGESTION_KINDS, required: true },
    source: { type: String, enum: SUGGESTION_SOURCES, required: true },
    chat_message_id: { type: Schema.Types.ObjectId, default: null },
    parent_id: { type: Schema.Types.ObjectId, default: null },
    target: { type: Schema.Types.Mixed, required: true },
    original: { type: Schema.Types.Mixed, required: true },
    base_revision: { type: Number, required: true },
    options: parsed,
    directions: { type: [Schema.Types.Mixed], default: [] },
    report: parsed,
    status: { type: String, enum: SUGGESTION_STATUSES, required: true },
    chosen_direction: { type: Number, default: null },
    final_lines: { type: [String], default: undefined },
    reject_reason: { type: String, default: null },
    applied_revision: { type: Number, default: null },
    decided_at: { type: Date, default: null },
    model: { type: String, required: true },
    engine_version: { type: String, required: true },
    repair_rounds: { type: Number, default: 0 },
    writer_loop: { type: Schema.Types.Mixed, default: null },
    usage: { type: usageSchema, default: null },
    cost_micro_usd: { type: Number, default: 0 },
    created_at: { type: Date, required: true },
    updated_at: { type: Date, required: true },
  },
  // minimize off: an empty target ({}, a new section at the end) must be stored, not dropped.
  {
    collection: "suggestions",
    versionKey: false,
    strict: "throw",
    autoIndex: false,
    minimize: false,
  },
);
suggestionSchema.index({ owner_id: 1, song_id: 1, _id: -1 });
suggestionSchema.index({ owner_id: 1, song_id: 1, status: 1, _id: -1 });
suggestionSchema.index(
  { owner_id: 1, song_id: 1, decided_at: -1, _id: -1 },
  { partialFilterExpression: { decided_at: { $type: "date" } } },
);
suggestionSchema.index({ owner_id: 1, status: 1, decided_at: -1, _id: -1 });

const reservationSchema = new Schema(
  {
    id: { type: String, required: true },
    micro_usd: { type: Number, required: true },
    expires_at: { type: Date, required: true },
  },
  { _id: false, strict: "throw" },
);

export const aiUsageSchema = new Schema(
  {
    scope: { type: String, enum: ["user", "global"], required: true },
    owner_id: { type: Schema.Types.ObjectId, default: null },
    period: { type: String, enum: ["day", "month"], required: true },
    period_start: { type: Date, required: true },
    requests: { type: Number, default: 0 },
    cost_micro_usd: { type: Number, default: 0 },
    reservations: { type: [reservationSchema], default: [] },
    by_kind: { type: Schema.Types.Mixed, default: {} },
    expires_at: { type: Date, default: null },
  },
  { collection: "ai_usage", versionKey: false, strict: "throw", autoIndex: false, minimize: false },
);
aiUsageSchema.index({ scope: 1, owner_id: 1, period: 1, period_start: 1 }, { unique: true });
aiUsageSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

function compile(db: Connection) {
  return {
    messages: db.model("ChatMessage", chatMessageSchema),
    suggestions: db.model("Suggestion", suggestionSchema),
    usage: db.model("AiUsage", aiUsageSchema),
  };
}
export type AiModels = ReturnType<typeof compile>;

const models = new WeakMap<Connection, AiModels>();

export function aiModels(db: Connection): AiModels {
  let compiled = models.get(db);
  if (compiled === undefined) {
    compiled = compile(db);
    models.set(db, compiled);
  }
  return compiled;
}

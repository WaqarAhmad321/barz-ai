import { Schema, type Connection } from "mongoose";
import { POCKET_BARS_MAX } from "@barz/shared";

const DAY_SECONDS = 24 * 60 * 60;
const MODEL_OPTIONS = { versionKey: false, strict: "throw", autoIndex: false } as const;
const PHONE = { type: String, required: true, maxlength: 16 } as const;

export const linkSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, required: true },
    phone: PHONE,
    linked_at: { type: Date, required: true },
    created_at: { type: Date, required: true },
    updated_at: { type: Date, required: true },
  },
  { collection: "whatsapp_links", ...MODEL_OPTIONS },
);
linkSchema.index({ user_id: 1 }, { unique: true });
linkSchema.index({ phone: 1 }, { unique: true });

export const linkCodeSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, required: true },
    code_hash: { type: String, required: true, maxlength: 64 },
    expires_at: { type: Date, required: true },
    created_at: { type: Date, required: true },
    updated_at: { type: Date, required: true },
  },
  { collection: "whatsapp_link_codes", ...MODEL_OPTIONS },
);
linkCodeSchema.index({ user_id: 1 }, { unique: true });
linkCodeSchema.index({ code_hash: 1 }, { unique: true });
linkCodeSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

export const leadSchema = new Schema(
  {
    phone: PHONE,
    first_message_at: { type: Date, required: true },
    last_message_at: { type: Date, required: true },
    last_greeted_at: { type: Date, default: null },
    message_count: { type: Number, required: true, min: 0 },
    created_at: { type: Date, required: true },
    updated_at: { type: Date, required: true },
  },
  { collection: "whatsapp_leads", ...MODEL_OPTIONS },
);
leadSchema.index({ phone: 1 }, { unique: true });

export const conversationSchema = new Schema(
  {
    phone: PHONE,
    kind: { type: String, enum: ["pick_song"], required: true },
    payload: {
      intent: { type: String, required: true },
      bars: {
        type: [String],
        default: [],
        validate: (bars: string[]) => bars.length <= POCKET_BARS_MAX,
      },
      song_ids: { type: [Schema.Types.ObjectId], default: [] },
    },
    expires_at: { type: Date, required: true },
    created_at: { type: Date, required: true },
    updated_at: { type: Date, required: true },
  },
  { collection: "whatsapp_conversations", ...MODEL_OPTIONS },
);
conversationSchema.index({ phone: 1 }, { unique: true });
conversationSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

export const processedMessageSchema = new Schema(
  {
    message_id: { type: String, required: true, maxlength: 200 },
    created_at: { type: Date, required: true },
  },
  { collection: "whatsapp_processed_messages", ...MODEL_OPTIONS },
);
processedMessageSchema.index({ message_id: 1 }, { unique: true });
processedMessageSchema.index({ created_at: 1 }, { expireAfterSeconds: DAY_SECONDS });

function compile(db: Connection) {
  return {
    links: db.model("WhatsappLink", linkSchema),
    codes: db.model("WhatsappLinkCode", linkCodeSchema),
    leads: db.model("WhatsappLead", leadSchema),
    conversations: db.model("WhatsappConversation", conversationSchema),
    processed: db.model("WhatsappProcessedMessage", processedMessageSchema),
  };
}
export type WhatsappModels = ReturnType<typeof compile>;

const models = new WeakMap<Connection, WhatsappModels>();

export function whatsappModels(db: Connection): WhatsappModels {
  let compiled = models.get(db);
  if (compiled === undefined) {
    compiled = compile(db);
    models.set(db, compiled);
  }
  return compiled;
}

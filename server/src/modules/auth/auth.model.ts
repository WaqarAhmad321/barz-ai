import { Schema, type Connection } from "mongoose";
import { EMAIL_MAX_LENGTH } from "@barz/shared";
import { DEVICE_LABEL_MAX_LENGTH, USER_AGENT_MAX_LENGTH } from "./device-label.js";

export const USER_STATUSES = ["active", "deleting"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];
export const TOKEN_PURPOSES = ["verify_email", "reset_password"] as const;
export type TokenPurpose = (typeof TOKEN_PURPOSES)[number];
const SHA256_HEX = /^[0-9a-f]{64}$/;

const userSchema = new Schema(
  {
    email: { type: String, required: true, maxlength: EMAIL_MAX_LENGTH },
    email_normalized: { type: String, required: true, maxlength: EMAIL_MAX_LENGTH },
    password_hash: { type: String, required: true, select: false },
    email_verified_at: { type: Date, default: null },
    status: { type: String, enum: USER_STATUSES, required: true, default: "active" },
    password_changed_at: { type: Date, required: true },
    last_login_at: { type: Date, default: null },
    deletion_requested_at: { type: Date, default: null },
    created_at: { type: Date, required: true },
    updated_at: { type: Date, required: true },
  },
  { collection: "users", versionKey: false, strict: "throw", autoIndex: false },
);
userSchema.index({ email_normalized: 1 }, { unique: true });

const sessionSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, required: true },
    token_hash: { type: String, required: true, match: SHA256_HEX },
    user_agent: { type: String, default: "", maxlength: USER_AGENT_MAX_LENGTH },
    device_label: { type: String, required: true, maxlength: DEVICE_LABEL_MAX_LENGTH },
    created_at: { type: Date, required: true },
    last_used_at: { type: Date, required: true },
    expires_at: { type: Date, required: true },
    absolute_expires_at: { type: Date, required: true },
  },
  { collection: "sessions", versionKey: false, strict: "throw", autoIndex: false },
);
sessionSchema.index({ token_hash: 1 }, { unique: true });
sessionSchema.index({ user_id: 1, last_used_at: -1, _id: -1 });
sessionSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

const authTokenSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, required: true },
    purpose: { type: String, enum: TOKEN_PURPOSES, required: true },
    token_hash: { type: String, required: true, match: SHA256_HEX },
    expires_at: { type: Date, required: true },
    created_at: { type: Date, required: true },
  },
  { collection: "auth_tokens", versionKey: false, strict: "throw", autoIndex: false },
);
authTokenSchema.index({ token_hash: 1 }, { unique: true });
authTokenSchema.index({ user_id: 1, purpose: 1 });
authTokenSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

function compile(db: Connection) {
  return {
    users: db.model("User", userSchema),
    sessions: db.model("Session", sessionSchema),
    authTokens: db.model("AuthToken", authTokenSchema),
  };
}
export type AuthModels = ReturnType<typeof compile>;

const models = new WeakMap<Connection, AuthModels>();

export function authModels(db: Connection): AuthModels {
  let compiled = models.get(db);
  if (compiled === undefined) {
    compiled = compile(db);
    models.set(db, compiled);
  }
  return compiled;
}

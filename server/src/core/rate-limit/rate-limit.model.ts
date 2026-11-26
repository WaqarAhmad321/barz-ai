/* eslint-disable @typescript-eslint/no-unsafe-class-instance-assignment -- Mongoose types schema path options as a class, and object literals are how its schemas are written. */
import { Schema, type Connection } from "mongoose";

const rateLimitSchema = new Schema(
  {
    _id: { type: String, required: true },
    hits: { type: Number, required: true, min: 0 },
    expires_at: { type: Date, required: true },
  },
  { collection: "rate_limits", versionKey: false, strict: "throw", autoIndex: false },
);
rateLimitSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

function compile(db: Connection) {
  return db.model("RateLimit", rateLimitSchema);
}
export type RateLimitModel = ReturnType<typeof compile>;

const models = new WeakMap<Connection, RateLimitModel>();

export function rateLimitModel(db: Connection): RateLimitModel {
  let model = models.get(db);
  if (model === undefined) {
    model = compile(db);
    models.set(db, model);
  }
  return model;
}

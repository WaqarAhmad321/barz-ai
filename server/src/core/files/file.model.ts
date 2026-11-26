/* eslint-disable @typescript-eslint/no-unsafe-class-instance-assignment -- Mongoose types schema path options as a class, and object literals are how its schemas are written. */
import { Schema, type Connection } from "mongoose";
import { FILE_KINDS } from "@barz/shared";

export const FILE_MIME_MAX_LENGTH = 100;
export const FILE_EXT_MAX_LENGTH = 8;
export const DOWNLOAD_NAME_MAX_LENGTH = 120;

const fileSchema = new Schema(
  {
    owner_id: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, enum: FILE_KINDS, required: true },
    storage_key: { type: String, required: true },
    mime: { type: String, required: true, maxlength: FILE_MIME_MAX_LENGTH },
    ext: { type: String, required: true, maxlength: FILE_EXT_MAX_LENGTH },
    bytes: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    sha256: { type: String, required: true, match: /^[0-9a-f]{64}$/ },
    duration_ms: { type: Number, default: null, min: 0 },
    download_name: { type: String, default: null, maxlength: DOWNLOAD_NAME_MAX_LENGTH },
    created_at: { type: Date, required: true },
  },
  { collection: "files", versionKey: false, strict: "throw", autoIndex: false },
);
fileSchema.index({ storage_key: 1 }, { unique: true });
fileSchema.index({ owner_id: 1, created_at: -1 });

function compile(db: Connection) {
  return db.model("File", fileSchema);
}
export type FileModel = ReturnType<typeof compile>;

const models = new WeakMap<Connection, FileModel>();

export function fileModel(db: Connection): FileModel {
  let model = models.get(db);
  if (model === undefined) {
    model = compile(db);
    models.set(db, model);
  }
  return model;
}

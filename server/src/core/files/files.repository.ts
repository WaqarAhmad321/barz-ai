import mongoose, { type Connection, type Types } from "mongoose";
import type { FileKind } from "@barz/shared";
import { toObjectIdOrNull, toOwnerObjectId } from "../db/ids.js";
import { fileModel } from "./file.model.js";

export interface FileRecord {
  id: string;
  owner_id: string;
  kind: FileKind;
  storage_key: string;
  mime: string;
  ext: string;
  bytes: number;
  sha256: string;
  duration_ms: number | null;
  download_name: string | null;
  created_at: Date;
}

export interface NewFileRecord {
  kind: FileKind;
  storage_key: string;
  mime: string;
  ext: string;
  bytes: number;
  sha256: string;
  duration_ms?: number | null;
  download_name?: string | null;
}

const DELETE_BATCH_SIZE = 200;

interface FileRow {
  _id: Types.ObjectId;
  owner_id: Types.ObjectId;
  kind: FileKind;
  storage_key: string;
  mime: string;
  ext: string;
  bytes: number;
  sha256: string;
  duration_ms?: number | null;
  download_name?: string | null;
  created_at: Date;
}

function toRecord(row: FileRow): FileRecord {
  return {
    id: row._id.toHexString(),
    owner_id: row.owner_id.toHexString(),
    kind: row.kind,
    storage_key: row.storage_key,
    mime: row.mime,
    ext: row.ext,
    bytes: row.bytes,
    sha256: row.sha256,
    duration_ms: row.duration_ms ?? null,
    download_name: row.download_name ?? null,
    created_at: row.created_at,
  };
}

export interface FilesRepository {
  create(ownerId: string, input: NewFileRecord, createdAt: Date): Promise<FileRecord>;
  findForOwner(ownerId: string, fileId: string): Promise<FileRecord | null>;
  sumBytesForOwner(ownerId: string): Promise<number>;
  sumAllBytes(): Promise<number>;
  deleteForOwner(ownerId: string, fileId: string): Promise<FileRecord | null>;
  batchForOwner(ownerId: string): Promise<FileRecord[]>;
  deleteManyForOwner(ownerId: string, ids: readonly string[]): Promise<void>;
  existsByKey(storageKey: string): Promise<boolean>;
  eachRecord(): AsyncIterable<FileRecord>;
}

export function createFilesRepository(db: Connection): FilesRepository {
  const File = fileModel(db);

  return {
    async create(ownerId, input, createdAt) {
      const created = await new File({
        owner_id: toOwnerObjectId(ownerId),
        kind: input.kind,
        storage_key: input.storage_key,
        mime: input.mime,
        ext: input.ext,
        bytes: input.bytes,
        sha256: input.sha256,
        duration_ms: input.duration_ms ?? null,
        download_name: input.download_name ?? null,
        created_at: createdAt,
      }).save();
      return toRecord(created.toObject<FileRow>());
    },

    async findForOwner(ownerId, fileId) {
      const id = toObjectIdOrNull(fileId);
      if (id === null) {
        return null;
      }
      const row = await File.findOne({
        _id: id,
        owner_id: toOwnerObjectId(ownerId),
      }).lean<FileRow>();
      return row === null ? null : toRecord(row);
    },

    async sumBytesForOwner(ownerId) {
      const [total] = await File.aggregate<{ bytes: number }>([
        { $match: { owner_id: toOwnerObjectId(ownerId) } },
        { $group: { _id: null, bytes: { $sum: "$bytes" } } },
      ]);
      return total?.bytes ?? 0;
    },

    async sumAllBytes() {
      const [total] = await File.aggregate<{ bytes: number }>([
        { $group: { _id: null, bytes: { $sum: "$bytes" } } },
      ]);
      return total?.bytes ?? 0;
    },

    async deleteForOwner(ownerId, fileId) {
      const id = toObjectIdOrNull(fileId);
      if (id === null) {
        return null;
      }
      const row = await File.findOneAndDelete({
        _id: id,
        owner_id: toOwnerObjectId(ownerId),
      }).lean<FileRow>();
      return row === null ? null : toRecord(row);
    },

    async batchForOwner(ownerId) {
      const rows = await File.find({ owner_id: toOwnerObjectId(ownerId) })
        .sort({ created_at: -1 })
        .limit(DELETE_BATCH_SIZE)
        .lean<FileRow[]>();
      return rows.map(toRecord);
    },

    async deleteManyForOwner(ownerId, ids) {
      const objectIds = ids.flatMap((id) => {
        const parsed = toObjectIdOrNull(id);
        return parsed === null ? [] : [parsed];
      });
      await File.deleteMany({
        _id: mongoose.trusted({ $in: objectIds }),
        owner_id: toOwnerObjectId(ownerId),
      });
    },

    async existsByKey(storageKey) {
      return (await File.exists({ storage_key: storageKey })) !== null;
    },

    async *eachRecord() {
      for await (const row of File.find({}).lean<FileRow>().cursor()) {
        yield toRecord(row);
      }
    },
  };
}

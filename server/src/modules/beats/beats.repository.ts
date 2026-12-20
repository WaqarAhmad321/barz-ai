import mongoose, { Types, type Connection } from "mongoose";
import type { BeatImportSource, BeatListQuery, BeatStatus, Beat } from "@barz/shared";
import { toObjectIdOrNull, toOwnerObjectId } from "../../core/db/ids.js";
import { escapeRegex } from "../../core/text/regex.js";
import { beatModel } from "./beats.model.js";

const CASE_INSENSITIVE = { locale: "en", strength: 2 } as const;
const DUPLICATE_KEY = 11000;
const CANDIDATES_MAX = 200;

type Key = { pitch_class: number; mode: "major" | "minor"; confidence?: number } | null;

export interface BeatRecord {
  id: string;
  title: string;
  producer: string | null;
  license_note: string | null;
  notes: string | null;
  status: BeatStatus;
  failure_code: Beat["failure_code"];
  analysis_status: Beat["analysis_status"];
  files: Beat["files"];
  content_sha256: string;
  duration_ms: number | null;
  original: Beat["original"];
  bpm_detected: number | null;
  bpm_confidence: number | null;
  bpm_confirmed: number | null;
  bpm: number | null;
  key_detected: Key;
  key_confirmed: Key;
  key: Key;
  downbeat_shift: number;
  grid_revision: number;
  energy_mean: number | null;
  moods: Beat["moods"];
  genres: Beat["genres"];
  custom_tags: string[];
  import_source: BeatImportSource;
  import_notify: "whatsapp" | null;
  archived_at: Date | null;
  last_used_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface BeatRow extends Omit<BeatRecord, "id" | "files"> {
  _id: Types.ObjectId;
  files: {
    original_id: Types.ObjectId;
    processing_id: Types.ObjectId | null;
    sync_id: Types.ObjectId | null;
    stream_id: Types.ObjectId | null;
    peaks_id: Types.ObjectId | null;
  };
}

function hex(id: Types.ObjectId | null): string | null {
  return id === null ? null : id.toHexString();
}

function toRecord(row: BeatRow): BeatRecord {
  const { _id, files, ...rest } = row;
  return {
    ...rest,
    id: _id.toHexString(),
    files: {
      original_id: files.original_id.toHexString(),
      processing_id: hex(files.processing_id),
      sync_id: hex(files.sync_id),
      stream_id: hex(files.stream_id),
      peaks_id: hex(files.peaks_id),
    },
  };
}

export class DuplicateBeatError extends Error {}

export interface NewBeat {
  id: string;
  title: string;
  original_id: string;
  content_sha256: string;
  now: Date;
  license_note?: string | null;
  import_source?: BeatImportSource;
  import_notify?: "whatsapp" | null;
}

export type BeatUpdate = Partial<
  Omit<BeatRecord, "id" | "files" | "created_at" | "content_sha256">
> & {
  files?: Partial<Record<keyof BeatRecord["files"], string | null>>;
};

function toSet(update: BeatUpdate): Record<string, unknown> {
  const { files, ...rest } = update;
  const set: Record<string, unknown> = { ...rest };
  for (const [slot, value] of Object.entries(files ?? {})) {
    set[`files.${slot}`] = value === null ? null : new Types.ObjectId(value);
  }
  return set;
}

export interface PageCursor {
  readonly value: string | number | null;
  readonly id: string;
}

const SORT_FIELDS = {
  created_at: "created_at",
  title: "title",
  bpm: "bpm",
  duration_ms: "duration_ms",
  last_used_at: "last_used_at",
} as const;

// Items strictly after the cursor in (field, _id) order; nulls sort first ascending, last descending.
function afterCursor(
  field: string,
  order: "asc" | "desc",
  cursor: PageCursor,
): Record<string, unknown> {
  const id = new Types.ObjectId(cursor.id);
  const value =
    field === "created_at" || field === "last_used_at"
      ? cursor.value === null
        ? null
        : new Date(String(cursor.value))
      : cursor.value;
  const beyond = order === "asc" ? "$gt" : "$lt";
  const sameValue = { [field]: value, _id: mongoose.trusted({ [beyond]: id }) };
  if (value === null) {
    return order === "asc"
      ? { $or: [{ [field]: mongoose.trusted({ $ne: null }) }, sameValue] }
      : sameValue;
  }
  const further = { [field]: mongoose.trusted({ [beyond]: value }) };
  return order === "asc"
    ? { $or: [further, sameValue] }
    : { $or: [further, sameValue, { [field]: null }] };
}

function range(min: number | undefined, max: number | undefined): Record<string, number> | null {
  if (min === undefined && max === undefined) {
    return null;
  }
  return {
    ...(min === undefined ? {} : { $gte: min }),
    ...(max === undefined ? {} : { $lte: max }),
  };
}

export function createBeatsRepository(db: Connection) {
  const beats = beatModel(db);

  function owned(ownerId: string, beatId: string) {
    const id = toObjectIdOrNull(beatId);
    return id === null ? null : { _id: id, owner_id: toOwnerObjectId(ownerId) };
  }

  function listFilter(ownerId: string, query: BeatListQuery): Record<string, unknown> {
    const filter: Record<string, unknown> = {
      owner_id: toOwnerObjectId(ownerId),
      archived_at: query.archived ? mongoose.trusted({ $ne: null }) : null,
      status: mongoose.trusted(
        query.status === undefined ? { $ne: "deleting" } : { $in: [...query.status] },
      ),
    };
    const and: Record<string, unknown>[] = [];
    const bpm = range(query.bpm_min, query.bpm_max);
    if (bpm !== null) {
      const halves = range(
        query.bpm_min === undefined ? undefined : query.bpm_min / 2,
        query.bpm_max === undefined ? undefined : query.bpm_max / 2,
      );
      const doubles = range(
        query.bpm_min === undefined ? undefined : query.bpm_min * 2,
        query.bpm_max === undefined ? undefined : query.bpm_max * 2,
      );
      and.push(
        query.include_half_double
          ? { $or: [bpm, halves, doubles].map((r) => ({ bpm: mongoose.trusted(r ?? {}) })) }
          : { bpm: mongoose.trusted(bpm) },
      );
    }
    if (query.key !== undefined) filter["key.pitch_class"] = query.key;
    if (query.mode !== undefined) filter["key.mode"] = query.mode;
    if (query.moods !== undefined) filter.moods = mongoose.trusted({ $in: [...query.moods] });
    if (query.genres !== undefined) filter.genres = mongoose.trusted({ $in: [...query.genres] });
    if (query.tags !== undefined) filter.custom_tags = mongoose.trusted({ $in: [...query.tags] });
    const duration = range(query.duration_min_ms, query.duration_max_ms);
    if (duration !== null) filter.duration_ms = mongoose.trusted(duration);
    if (query.q !== undefined) {
      const pattern = mongoose.trusted({ $regex: escapeRegex(query.q), $options: "i" });
      and.push({ $or: [{ title: pattern }, { producer: pattern }, { custom_tags: pattern }] });
    }
    if (and.length > 0) filter.$and = and;
    return filter;
  }

  return {
    newId(): string {
      return new Types.ObjectId().toHexString();
    },

    async insert(ownerId: string, beat: NewBeat): Promise<BeatRecord> {
      try {
        const doc = await new beats({
          _id: new Types.ObjectId(beat.id),
          owner_id: toOwnerObjectId(ownerId),
          title: beat.title,
          license_note: beat.license_note ?? null,
          import_source: beat.import_source ?? "upload",
          import_notify: beat.import_notify ?? null,
          status: "processing",
          files: { original_id: new Types.ObjectId(beat.original_id) },
          content_sha256: beat.content_sha256,
          created_at: beat.now,
          updated_at: beat.now,
        }).save();
        return toRecord(doc.toObject<BeatRow>());
      } catch (error) {
        if (error instanceof mongoose.mongo.MongoServerError && error.code === DUPLICATE_KEY) {
          throw new DuplicateBeatError();
        }
        throw error;
      }
    },

    // Takes the "message owed" mark, so exactly one caller sends the import's WhatsApp message.
    async claimImportNotice(ownerId: string, beatId: string): Promise<BeatRecord | null> {
      const filter = owned(ownerId, beatId);
      if (filter === null) {
        return null;
      }
      const row = await beats
        .findOneAndUpdate(
          { ...filter, import_notify: "whatsapp" },
          { $set: { import_notify: null } },
          { returnDocument: "after" },
        )
        .lean<BeatRow>();
      return row === null ? null : toRecord(row);
    },

    async findBySha(ownerId: string, sha256: string): Promise<BeatRecord | null> {
      const row = await beats
        .findOne({ owner_id: toOwnerObjectId(ownerId), content_sha256: sha256 })
        .lean<BeatRow>();
      return row === null ? null : toRecord(row);
    },

    async find(ownerId: string, beatId: string): Promise<BeatRecord | null> {
      const filter = owned(ownerId, beatId);
      if (filter === null) {
        return null;
      }
      const row = await beats.findOne(filter).lean<BeatRow>();
      return row === null ? null : toRecord(row);
    },

    async findMany(ownerId: string, beatIds: readonly string[]): Promise<BeatRecord[]> {
      const ids = beatIds.flatMap((id) => toObjectIdOrNull(id) ?? []);
      const rows = await beats
        .find({ owner_id: toOwnerObjectId(ownerId), _id: mongoose.trusted({ $in: ids }) })
        .lean<BeatRow[]>();
      return rows.map(toRecord);
    },

    async update(
      ownerId: string,
      beatId: string,
      update: BeatUpdate,
      extra: Record<string, unknown> = {},
    ) {
      const filter = owned(ownerId, beatId);
      if (filter === null) {
        return null;
      }
      const row = await beats
        .findOneAndUpdate(filter, { $set: toSet(update), ...extra }, { returnDocument: "after" })
        .lean<BeatRow>();
      return row === null ? null : toRecord(row);
    },

    async list(ownerId: string, query: BeatListQuery, cursor: PageCursor | null) {
      const field = SORT_FIELDS[query.sort];
      const filter = listFilter(ownerId, query);
      const paged =
        cursor === null ? filter : { $and: [filter, afterCursor(field, query.order, cursor)] };
      const direction = query.order === "asc" ? 1 : -1;
      const rows = await beats
        .find(paged)
        .sort({ [field]: direction, _id: direction })
        .limit(query.limit + 1)
        .collation(field === "title" ? CASE_INSENSITIVE : { locale: "simple" })
        .lean<BeatRow[]>();
      return rows.map(toRecord);
    },

    // Ready, unarchived beats, newest first, for matching.
    async candidates(ownerId: string): Promise<BeatRecord[]> {
      const rows = await beats
        .find({ owner_id: toOwnerObjectId(ownerId), status: "ready", archived_at: null })
        .sort({ created_at: -1, _id: -1 })
        .limit(CANDIDATES_MAX)
        .lean<BeatRow[]>();
      return rows.map(toRecord);
    },

    async tags(ownerId: string): Promise<{ tag: string; count: number }[]> {
      const rows = await beats.aggregate<{ _id: string; count: number }>([
        { $match: { owner_id: toOwnerObjectId(ownerId), status: { $ne: "deleting" } } },
        { $unwind: "$custom_tags" },
        { $group: { _id: "$custom_tags", count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
      ]);
      return rows.map((row) => ({ tag: row._id, count: row.count }));
    },

    async distinctTagCount(ownerId: string, adding: readonly string[]): Promise<number> {
      const existing: unknown[] = await beats.distinct("custom_tags", {
        owner_id: toOwnerObjectId(ownerId),
        status: mongoose.trusted({ $ne: "deleting" }),
      });
      return new Set([
        ...existing.filter((tag): tag is string => typeof tag === "string"),
        ...adding,
      ]).size;
    },

    async markUsed(ownerId: string, beatId: string, now: Date): Promise<void> {
      const filter = owned(ownerId, beatId);
      if (filter !== null) {
        await beats.updateOne(filter, { $set: { last_used_at: now } });
      }
    },

    // Claims the beat for deletion so nothing new can use it; returns the status to restore.
    async claimForDelete(ownerId: string, beatId: string, now: Date): Promise<BeatStatus | null> {
      const filter = owned(ownerId, beatId);
      if (filter === null) {
        return null;
      }
      const before = await beats
        .findOneAndUpdate(
          { ...filter, status: mongoose.trusted({ $ne: "deleting" }) },
          { $set: { status: "deleting", updated_at: now } },
          { returnDocument: "before", projection: { status: 1 } },
        )
        .lean<{ status: BeatStatus }>();
      return before?.status ?? null;
    },

    async remove(ownerId: string, beatId: string): Promise<void> {
      const filter = owned(ownerId, beatId);
      if (filter !== null) {
        await beats.deleteOne(filter);
      }
    },

    async listAllForUser(ownerId: string): Promise<BeatRecord[]> {
      const rows = await beats.find({ owner_id: toOwnerObjectId(ownerId) }).lean<BeatRow[]>();
      return rows.map(toRecord);
    },

    async deleteAllForUser(ownerId: string): Promise<void> {
      await beats.deleteMany({ owner_id: toOwnerObjectId(ownerId) });
    },
  };
}

export type BeatsRepository = ReturnType<typeof createBeatsRepository>;

import mongoose, { Types, type ClientSession, type Connection } from "mongoose";
import type { Take, TakeListQuery, TakeRole } from "@barz/shared";
import { toObjectIdOrNull, toOwnerObjectId } from "../../core/db/ids.js";
import { takeModel } from "./takes.model.js";

const DUPLICATE_KEY = 11000;

export interface TakeRecord {
  id: string;
  song_id: string;
  beat_id: string | null;
  lyric_version_id: string | null;
  lyric_scope: Take["lyric_scope"];
  source: Take["source"];
  timing_hint: Take["timing_hint"];
  take_number: number;
  name: string;
  notes: string;
  role: TakeRole;
  is_best: boolean;
  status: Take["status"];
  failure_code: Take["failure_code"];
  analysis_status: Take["analysis_status"];
  files: Take["files"];
  duration_ms: number | null;
  original: Take["original"];
  timing: Take["timing"];
  capture: Take["capture"];
  idempotency_key: string | null;
  cleaned_from: string | null;
  created_at: Date;
  updated_at: Date;
}

type Id = Types.ObjectId;
interface TakeRow extends Omit<
  TakeRecord,
  "id" | "song_id" | "beat_id" | "lyric_version_id" | "files" | "cleaned_from"
> {
  _id: Id;
  song_id: Id;
  beat_id: Id | null;
  lyric_version_id: Id | null;
  cleaned_from?: Id | null;
  files: {
    original_id: Id;
    processing_id: Id | null;
    sync_id: Id | null;
    stream_id: Id | null;
    peaks_id: Id | null;
  };
}

const hex = (id: Id | null) => (id === null ? null : id.toHexString());

function toRecord(row: TakeRow): TakeRecord {
  const { _id, song_id, beat_id, lyric_version_id, files, cleaned_from, ...rest } = row;
  return {
    ...rest,
    id: _id.toHexString(),
    song_id: song_id.toHexString(),
    beat_id: hex(beat_id),
    lyric_version_id: hex(lyric_version_id),
    cleaned_from: hex(cleaned_from ?? null),
    files: {
      original_id: files.original_id.toHexString(),
      processing_id: hex(files.processing_id),
      sync_id: hex(files.sync_id),
      stream_id: hex(files.stream_id),
      peaks_id: hex(files.peaks_id),
    },
  };
}

export class DuplicateTakeError extends Error {
  readonly index: "number" | "idempotency";

  constructor(index: "number" | "idempotency") {
    super(`A take with the same ${index} exists.`);
    this.index = index;
  }
}

export type TakeUpdate = Partial<
  Pick<
    TakeRecord,
    | "name"
    | "notes"
    | "role"
    | "is_best"
    | "status"
    | "failure_code"
    | "analysis_status"
    | "duration_ms"
    | "original"
    | "lyric_scope"
    | "updated_at"
  >
> & {
  beat_id?: string | null;
  lyric_version_id?: string | null;
  nudge_ms?: number;
  beat_anchor_ms?: number;
  files?: Partial<Record<keyof TakeRecord["files"], string | null>>;
};

function toSet(update: TakeUpdate): Record<string, unknown> {
  const { files, beat_id, lyric_version_id, nudge_ms, beat_anchor_ms, ...rest } = update;
  const set: Record<string, unknown> = { ...rest };
  for (const [slot, value] of Object.entries(files ?? {})) {
    set[`files.${slot}`] = value === null ? null : new Types.ObjectId(value);
  }
  if (beat_id !== undefined) set.beat_id = beat_id === null ? null : new Types.ObjectId(beat_id);
  if (lyric_version_id !== undefined) {
    set.lyric_version_id = lyric_version_id === null ? null : new Types.ObjectId(lyric_version_id);
  }
  if (nudge_ms !== undefined) set["timing.nudge_ms"] = nudge_ms;
  if (beat_anchor_ms !== undefined) set["timing.beat_anchor_ms"] = beat_anchor_ms;
  return set;
}

export interface NewTake {
  id: string;
  song_id: string;
  beat_id: string | null;
  lyric_version_id: string | null;
  lyric_scope: Take["lyric_scope"];
  source: Take["source"];
  timing_hint: Take["timing_hint"];
  name: string | null;
  role: TakeRole;
  original_id: string;
  timing: Take["timing"];
  capture: Take["capture"];
  idempotency_key: string | null;
  cleaned_from?: string | null;
  now: Date;
}

export interface TakeCursor {
  readonly value: string | number | null;
  readonly id: string;
}

const SORT_FIELDS = { created_at: "created_at", name: "name", duration_ms: "duration_ms" } as const;

export function createTakesRepository(db: Connection) {
  const takes = takeModel(db);

  function owned(ownerId: string, takeId: string) {
    const id = toObjectIdOrNull(takeId);
    return id === null ? null : { _id: id, owner_id: toOwnerObjectId(ownerId) };
  }

  function bySong(ownerId: string, songId: string) {
    return { owner_id: toOwnerObjectId(ownerId), song_id: toOwnerObjectId(songId) };
  }

  async function nextNumber(songId: string): Promise<number> {
    const last = await takes
      .findOne({ song_id: toOwnerObjectId(songId) }, { take_number: 1 })
      .sort({ take_number: -1 })
      .lean<{ take_number: number }>();
    return (last?.take_number ?? 0) + 1;
  }

  return {
    newId(): string {
      return new Types.ObjectId().toHexString();
    },

    // The unique (song, number) index turns a numbering race into a retry with the next number.
    async insert(ownerId: string, take: NewTake, session?: ClientSession): Promise<TakeRecord> {
      const number = await nextNumber(take.song_id);
      try {
        const doc = new takes({
          _id: new Types.ObjectId(take.id),
          owner_id: toOwnerObjectId(ownerId),
          song_id: toOwnerObjectId(take.song_id),
          beat_id: take.beat_id === null ? null : new Types.ObjectId(take.beat_id),
          lyric_version_id:
            take.lyric_version_id === null ? null : new Types.ObjectId(take.lyric_version_id),
          lyric_scope: take.lyric_scope,
          source: take.source,
          timing_hint: take.timing_hint,
          take_number: number,
          name: take.name ?? `Take ${String(number)}`,
          role: take.role,
          status: "processing",
          files: { original_id: new Types.ObjectId(take.original_id) },
          timing: take.timing,
          capture: take.capture,
          idempotency_key: take.idempotency_key,
          cleaned_from:
            take.cleaned_from === undefined || take.cleaned_from === null
              ? null
              : new Types.ObjectId(take.cleaned_from),
          created_at: take.now,
          updated_at: take.now,
        });
        await doc.save(session === undefined ? {} : { session });
        return toRecord(doc.toObject<TakeRow>());
      } catch (error) {
        if (error instanceof mongoose.mongo.MongoServerError && error.code === DUPLICATE_KEY) {
          throw new DuplicateTakeError(
            error.message.includes("idempotency") ? "idempotency" : "number",
          );
        }
        throw error;
      }
    },

    async findByIdempotencyKey(ownerId: string, key: string): Promise<TakeRecord | null> {
      const row = await takes
        .findOne({ owner_id: toOwnerObjectId(ownerId), idempotency_key: key })
        .lean<TakeRow>();
      return row === null ? null : toRecord(row);
    },

    async find(
      ownerId: string,
      takeId: string,
      session?: ClientSession,
    ): Promise<TakeRecord | null> {
      const filter = owned(ownerId, takeId);
      if (filter === null) {
        return null;
      }
      const row = await takes
        .findOne(filter, null, session === undefined ? {} : { session })
        .lean<TakeRow>();
      return row === null ? null : toRecord(row);
    },

    async countForSong(ownerId: string, songId: string): Promise<number> {
      return takes.countDocuments(bySong(ownerId, songId));
    },

    async hasMainTake(ownerId: string, songId: string): Promise<boolean> {
      return (
        (await takes.exists({
          ...bySong(ownerId, songId),
          role: "main",
          status: mongoose.trusted({ $ne: "failed" }),
        })) !== null
      );
    },

    async list(
      ownerId: string,
      songId: string,
      query: TakeListQuery,
      cursor: TakeCursor | null,
    ): Promise<TakeRecord[]> {
      const field = SORT_FIELDS[query.sort];
      const filter: Record<string, unknown> = { ...bySong(ownerId, songId) };
      if (query.role !== undefined) filter.role = query.role;
      if (query.best !== undefined) filter.is_best = query.best;
      if (query.beat_id !== undefined) filter.beat_id = toOwnerObjectId(query.beat_id);
      const beyond = query.order === "asc" ? "$gt" : "$lt";
      if (cursor !== null) {
        const value =
          field === "created_at" && typeof cursor.value === "string"
            ? new Date(cursor.value)
            : cursor.value;
        filter.$or = [
          { [field]: mongoose.trusted({ [beyond]: value }) },
          { [field]: value, _id: mongoose.trusted({ [beyond]: new Types.ObjectId(cursor.id) }) },
        ];
      }
      const direction = query.order === "asc" ? 1 : -1;
      const rows = await takes
        .find(filter)
        .sort({ [field]: direction, _id: direction })
        .limit(query.limit + 1)
        .lean<TakeRow[]>();
      return rows.map(toRecord);
    },

    async update(ownerId: string, takeId: string, update: TakeUpdate, session?: ClientSession) {
      const filter = owned(ownerId, takeId);
      if (filter === null) {
        return null;
      }
      const row = await takes
        .findOneAndUpdate(
          filter,
          { $set: toSet(update) },
          { returnDocument: "after", ...(session === undefined ? {} : { session }) },
        )
        .lean<TakeRow>();
      return row === null ? null : toRecord(row);
    },

    async clearBest(
      ownerId: string,
      songId: string,
      role: TakeRole,
      session: ClientSession,
    ): Promise<void> {
      await takes.updateMany(
        { ...bySong(ownerId, songId), role, is_best: true },
        { $set: { is_best: false } },
        { session },
      );
    },

    // Older than `before` in (created_at, id) descending order: songs' history and mix read this.
    async pageForSong(
      ownerId: string,
      songId: string,
      before: { at: Date; id: string } | null,
      limit: number,
    ) {
      const filter: Record<string, unknown> = { ...bySong(ownerId, songId) };
      if (before !== null) {
        filter.$or = [
          { created_at: mongoose.trusted({ $lt: before.at }) },
          { created_at: before.at, _id: mongoose.trusted({ $lt: new Types.ObjectId(before.id) }) },
        ];
      }
      const rows = await takes
        .find(filter)
        .sort({ created_at: -1, _id: -1 })
        .limit(limit)
        .lean<TakeRow[]>();
      return rows.map(toRecord);
    },

    async recent(ownerId: string, limit: number): Promise<TakeRecord[]> {
      const rows = await takes
        .find({ owner_id: toOwnerObjectId(ownerId) })
        .sort({ created_at: -1, _id: -1 })
        .limit(limit)
        .lean<TakeRow[]>();
      return rows.map(toRecord);
    },

    async countForUser(ownerId: string): Promise<number> {
      return takes.countDocuments({ owner_id: toOwnerObjectId(ownerId) });
    },

    async countForBeat(ownerId: string, beatId: string): Promise<number> {
      const id = toObjectIdOrNull(beatId);
      return id === null
        ? 0
        : takes.countDocuments({ owner_id: toOwnerObjectId(ownerId), beat_id: id });
    },

    async idsForBeat(ownerId: string, beatId: string): Promise<string[]> {
      const id = toObjectIdOrNull(beatId);
      if (id === null) {
        return [];
      }
      const rows = await takes
        .find({ owner_id: toOwnerObjectId(ownerId), beat_id: id }, { _id: 1 })
        .lean<{ _id: Id }[]>();
      return rows.map((row) => row._id.toHexString());
    },

    async listForSong(ownerId: string, songId: string): Promise<TakeRecord[]> {
      const rows = await takes.find(bySong(ownerId, songId)).lean<TakeRow[]>();
      return rows.map(toRecord);
    },

    async listForUser(ownerId: string): Promise<TakeRecord[]> {
      const rows = await takes.find({ owner_id: toOwnerObjectId(ownerId) }).lean<TakeRow[]>();
      return rows.map(toRecord);
    },

    async remove(ownerId: string, takeId: string): Promise<void> {
      const filter = owned(ownerId, takeId);
      if (filter !== null) {
        await takes.deleteOne(filter);
      }
    },
  };
}

export type TakesRepository = ReturnType<typeof createTakesRepository>;

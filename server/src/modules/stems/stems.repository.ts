import mongoose, { Types, type ClientSession, type Connection } from "mongoose";
import {
  STEM_NAMES,
  type FlowStudy,
  type StemSet,
  type StemSourceKind,
  type StemSplitFailureCode,
  type StemSplitStatus,
} from "@barz/shared";
import { toObjectIdOrNull, toOwnerObjectId } from "../../core/db/ids.js";
import { stemSplitModel } from "./stems.model.js";

type Id = Types.ObjectId;

export interface StemSplitSource {
  kind: StemSourceKind;
  file_id: string;
  take_id: string | null;
  song_id: string | null;
}

export interface StemSplitRecord {
  id: string;
  title: string;
  status: StemSplitStatus;
  failure_code: StemSplitFailureCode | null;
  source: StemSplitSource;
  duration_ms: number | null;
  stems: StemSet | null;
  flow: FlowStudy | null;
  beat_id: string | null;
  cleaned_take_id: string | null;
  job_id: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface NewStemSplit {
  id: string;
  title: string;
  source: StemSplitSource;
  job_id: string;
  now: Date;
}

export interface SplitCursor {
  at: Date;
  id: string;
}

interface StemFileRow {
  file_id: Id;
  peaks_file_id: Id;
  duration_ms: number;
}

interface StemSplitRow {
  _id: Id;
  title: string;
  status: StemSplitStatus;
  failure_code: StemSplitFailureCode | null;
  source: { kind: StemSourceKind; file_id: Id; take_id: Id | null; song_id: Id | null };
  duration_ms: number | null;
  stems: Record<(typeof STEM_NAMES)[number], StemFileRow> | null;
  flow: FlowStudy | null;
  beat_id: Id | null;
  cleaned_take_id: Id | null;
  job_id: Id | null;
  created_at: Date;
  updated_at: Date;
}

const ACTIVE_STATUSES: readonly StemSplitStatus[] = ["queued", "running"];
const PROJECTION = { owner_id: 0 } as const;

const hex = (id: Id | null) => (id === null ? null : id.toHexString());
const oid = (id: string | null) => (id === null ? null : new Types.ObjectId(id));

function stemSetOf(row: NonNullable<StemSplitRow["stems"]>): StemSet {
  const entry = (file: StemFileRow) => ({
    file_id: file.file_id.toHexString(),
    peaks_file_id: file.peaks_file_id.toHexString(),
    duration_ms: file.duration_ms,
  });
  return {
    vocals: entry(row.vocals),
    drums: entry(row.drums),
    bass: entry(row.bass),
    other: entry(row.other),
  };
}

function stemSetRow(stems: StemSet) {
  const entry = (file: StemSet["vocals"]) => ({
    file_id: new Types.ObjectId(file.file_id),
    peaks_file_id: new Types.ObjectId(file.peaks_file_id),
    duration_ms: file.duration_ms,
  });
  return {
    vocals: entry(stems.vocals),
    drums: entry(stems.drums),
    bass: entry(stems.bass),
    other: entry(stems.other),
  };
}

function toRecord(row: StemSplitRow): StemSplitRecord {
  return {
    id: row._id.toHexString(),
    title: row.title,
    status: row.status,
    failure_code: row.failure_code,
    source: {
      kind: row.source.kind,
      file_id: row.source.file_id.toHexString(),
      take_id: hex(row.source.take_id),
      song_id: hex(row.source.song_id),
    },
    duration_ms: row.duration_ms,
    stems: row.stems === null ? null : stemSetOf(row.stems),
    flow: row.flow,
    beat_id: hex(row.beat_id),
    cleaned_take_id: hex(row.cleaned_take_id),
    job_id: hex(row.job_id),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function createStemsRepository(db: Connection) {
  const splits = stemSplitModel(db);
  const ownedBy = (ownerId: string) => ({ owner_id: toOwnerObjectId(ownerId) });

  function owned(ownerId: string, splitId: string) {
    const id = toObjectIdOrNull(splitId);
    return id === null ? null : { ...ownedBy(ownerId), _id: id };
  }

  async function update(
    ownerId: string,
    splitId: string,
    set: Record<string, unknown>,
    extraFilter: Record<string, unknown> = {},
  ): Promise<StemSplitRecord | null> {
    const filter = owned(ownerId, splitId);
    if (filter === null) return null;
    const row = await splits
      .findOneAndUpdate({ ...filter, ...extraFilter }, { $set: set }, { returnDocument: "after" })
      .select(PROJECTION)
      .lean<StemSplitRow>();
    return row === null ? null : toRecord(row);
  }

  return {
    newId(): string {
      return new Types.ObjectId().toHexString();
    },

    async insert(ownerId: string, split: NewStemSplit, session: ClientSession) {
      const doc = new splits({
        _id: new Types.ObjectId(split.id),
        ...ownedBy(ownerId),
        title: split.title,
        status: "queued",
        failure_code: null,
        source: {
          kind: split.source.kind,
          file_id: new Types.ObjectId(split.source.file_id),
          take_id: oid(split.source.take_id),
          song_id: oid(split.source.song_id),
        },
        job_id: new Types.ObjectId(split.job_id),
        created_at: split.now,
        updated_at: split.now,
      });
      await doc.save({ session });
      return toRecord(doc.toObject<StemSplitRow>());
    },

    async find(ownerId: string, splitId: string): Promise<StemSplitRecord | null> {
      const filter = owned(ownerId, splitId);
      if (filter === null) return null;
      const row = await splits.findOne(filter, PROJECTION).lean<StemSplitRow>();
      return row === null ? null : toRecord(row);
    },

    async listActive(ownerId: string): Promise<StemSplitRecord[]> {
      const rows = await splits
        .find(
          { ...ownedBy(ownerId), status: mongoose.trusted({ $in: ACTIVE_STATUSES }) },
          PROJECTION,
        )
        .lean<StemSplitRow[]>();
      return rows.map(toRecord);
    },

    count: (ownerId: string) => splits.countDocuments(ownedBy(ownerId)),

    // Newest first by (created_at, _id); `after` is the last row of the previous page.
    async list(ownerId: string, limit: number, after: SplitCursor | null) {
      const filter: Record<string, unknown> = { ...ownedBy(ownerId) };
      if (after !== null) {
        const id = new Types.ObjectId(after.id);
        filter.$or = [
          { created_at: mongoose.trusted({ $lt: after.at }) },
          { created_at: after.at, _id: mongoose.trusted({ $lt: id }) },
        ];
      }
      const rows = await splits
        .find(filter, PROJECTION)
        .sort({ created_at: -1, _id: -1 })
        .limit(limit)
        .lean<StemSplitRow[]>();
      return rows.map(toRecord);
    },

    async listForSong(ownerId: string, songId: string): Promise<StemSplitRecord[]> {
      const rows = await splits
        .find({ ...ownedBy(ownerId), "source.song_id": toOwnerObjectId(songId) }, PROJECTION)
        .lean<StemSplitRow[]>();
      return rows.map(toRecord);
    },

    markRunning(ownerId: string, splitId: string, now: Date) {
      return update(ownerId, splitId, { status: "running", updated_at: now }, { status: "queued" });
    },

    setStems(ownerId: string, splitId: string, stems: StemSet, durationMs: number, now: Date) {
      return update(ownerId, splitId, {
        stems: stemSetRow(stems),
        duration_ms: durationMs,
        updated_at: now,
      });
    },

    finishReady(ownerId: string, splitId: string, flow: FlowStudy, now: Date) {
      return update(ownerId, splitId, {
        status: "ready",
        failure_code: null,
        flow,
        updated_at: now,
      });
    },

    finishFailed(ownerId: string, splitId: string, code: StemSplitFailureCode, now: Date) {
      return update(ownerId, splitId, {
        status: "failed",
        failure_code: code,
        stems: null,
        duration_ms: null,
        flow: null,
        updated_at: now,
      });
    },

    setBeat(ownerId: string, splitId: string, beatId: string, now: Date) {
      return update(ownerId, splitId, { beat_id: new Types.ObjectId(beatId), updated_at: now });
    },

    setCleanedTake(ownerId: string, splitId: string, takeId: string, now: Date) {
      return update(ownerId, splitId, {
        cleaned_take_id: new Types.ObjectId(takeId),
        updated_at: now,
      });
    },

    async remove(ownerId: string, splitId: string): Promise<boolean> {
      const filter = owned(ownerId, splitId);
      if (filter === null) return false;
      return (await splits.deleteOne(filter)).deletedCount > 0;
    },

    async deleteAllForUser(ownerId: string): Promise<void> {
      await splits.deleteMany(ownedBy(ownerId));
    },
  };
}

export type StemsRepository = ReturnType<typeof createStemsRepository>;

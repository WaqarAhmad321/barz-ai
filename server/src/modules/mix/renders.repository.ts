import mongoose, { Types, type ClientSession, type Connection } from "mongoose";
import { toOwnerObjectId } from "../../core/db/ids.js";
import { mixModels } from "./mix.model.js";

export type RenderKind = "stem" | "mix" | "master";
export type RenderStatus = "queued" | "running" | "ready" | "failed" | "superseded";
export type RenderFormat = "flac24" | "wav_f32" | "wav24" | "mp3_320";
export type RenderStage = "stems" | "mix" | "master" | "encode";

export interface RenderRange {
  start_ms: number;
  end_ms: number;
}

export interface RenderFiles {
  audio: string | null;
  listen: string | null;
  peaks: string | null;
}

export interface OutputKeys {
  audio: string;
  listen: string | null;
  peaks: string;
  mp3: string | null;
}

export interface RenderRecord {
  id: string;
  song_id: string;
  mix_id: string;
  kind: RenderKind;
  track_id: string | null;
  take_id: string | null;
  variant: "processed" | "bypass";
  range: RenderRange | null;
  solo: string[];
  format: RenderFormat;
  settings_hash: string;
  dsp_version: string;
  plan: { plan: Record<string, unknown>; plan_hash: string };
  mix_snapshot: Record<string, unknown> | null;
  inputs: Record<string, unknown>;
  output_keys: OutputKeys;
  status: RenderStatus;
  progress: number;
  stage: RenderStage | null;
  stems_done: number | null;
  stems_total: number | null;
  job_id: string | null;
  attempts: number;
  error: { code: string; detail: string } | null;
  files: RenderFiles;
  sample_rate: number | null;
  channels: number | null;
  duration_ms: number | null;
  playback_gain_db: number | null;
  measurements: Record<string, unknown> | null;
  input_measurements: Record<string, unknown> | null;
  stage_report: Record<string, unknown>[] | null;
  master_result: Record<string, unknown> | null;
  track_gains: Record<string, unknown>[] | null;
  staging: Record<string, unknown> | null;
  beat_id: string | null;
  in_history: boolean;
  finished_at: Date | null;
  keep: boolean;
  last_used_at: Date;
  expires_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export type NewRender = Omit<
  RenderRecord,
  | "id"
  | "status"
  | "progress"
  | "stage"
  | "stems_done"
  | "stems_total"
  | "job_id"
  | "attempts"
  | "error"
  | "files"
  | "sample_rate"
  | "channels"
  | "duration_ms"
  | "playback_gain_db"
  | "measurements"
  | "input_measurements"
  | "stage_report"
  | "master_result"
  | "track_gains"
  | "staging"
  | "beat_id"
  | "in_history"
  | "finished_at"
  | "keep"
>;

type Id = Types.ObjectId;

interface RenderRow extends Omit<
  RenderRecord,
  "id" | "song_id" | "mix_id" | "track_id" | "take_id" | "job_id" | "beat_id"
> {
  _id: Id;
  song_id: Id;
  mix_id: Id;
  track_id: Id | null;
  take_id: Id | null;
  job_id: Id | null;
  beat_id: Id | null;
}

const hex = (id: Id | null) => (id === null ? null : id.toHexString());

function toRecord(row: RenderRow): RenderRecord {
  return {
    ...row,
    id: row._id.toHexString(),
    song_id: row.song_id.toHexString(),
    mix_id: row.mix_id.toHexString(),
    track_id: hex(row.track_id),
    take_id: hex(row.take_id),
    job_id: hex(row.job_id),
    beat_id: hex(row.beat_id),
  };
}

const oid = (id: string | null) => (id === null ? null : new Types.ObjectId(id));

export type RenderUpdate = Partial<
  Omit<RenderRecord, "id" | "song_id" | "mix_id" | "track_id" | "take_id" | "job_id" | "beat_id">
> & { job_id?: string | null; beat_id?: string | null };

function toRowUpdate(update: RenderUpdate) {
  const { job_id, beat_id, ...rest } = update;
  return {
    ...rest,
    ...(job_id === undefined ? {} : { job_id: oid(job_id) }),
    ...(beat_id === undefined ? {} : { beat_id: oid(beat_id) }),
  };
}

export function createRendersRepository(db: Connection) {
  const { renders } = mixModels(db);
  const owner = (ownerId: string) => ({ owner_id: toOwnerObjectId(ownerId) });
  const byId = (ownerId: string, id: string) => ({ ...owner(ownerId), _id: toOwnerObjectId(id) });

  return {
    async find(ownerId: string, id: string): Promise<RenderRecord | null> {
      const row = await renders.findOne(byId(ownerId, id)).lean<RenderRow>();
      return row === null ? null : toRecord(row);
    },

    async findByHash(ownerId: string, settingsHash: string): Promise<RenderRecord | null> {
      const row = await renders
        .findOne({ ...owner(ownerId), settings_hash: settingsHash })
        .lean<RenderRow>();
      return row === null ? null : toRecord(row);
    },

    async insert(
      ownerId: string,
      render: NewRender,
      session?: ClientSession,
    ): Promise<RenderRecord> {
      const [doc] = await renders.create(
        [
          {
            ...render,
            owner_id: toOwnerObjectId(ownerId),
            song_id: new Types.ObjectId(render.song_id),
            mix_id: new Types.ObjectId(render.mix_id),
            track_id: oid(render.track_id),
            take_id: oid(render.take_id),
            status: "queued",
          },
        ],
        session === undefined ? {} : { session },
      );
      if (doc === undefined) {
        throw new Error("The render wasn't created.");
      }
      return toRecord(doc.toObject<RenderRow>());
    },

    async update(
      ownerId: string,
      id: string,
      update: RenderUpdate,
      session?: ClientSession,
    ): Promise<RenderRecord | null> {
      const row = await renders
        .findOneAndUpdate(
          byId(ownerId, id),
          { $set: toRowUpdate(update) },
          { returnDocument: "after", ...(session === undefined ? {} : { session }) },
        )
        .lean<RenderRow>();
      return row === null ? null : toRecord(row);
    },

    // A newer preview replaces the song's queued older ones of the same kind and variant, so a
    // before-and-after pair requested together stays whole.
    async supersedeQueuedPreviews(newer: RenderRecord, ownerId: string, now: Date) {
      await renders.updateMany(
        {
          ...owner(ownerId),
          song_id: toOwnerObjectId(newer.song_id),
          kind: newer.kind,
          variant: newer.variant,
          status: "queued",
          range: mongoose.trusted({ $type: "object" }),
          _id: mongoose.trusted({ $ne: toOwnerObjectId(newer.id) }),
        },
        { $set: { status: "superseded", updated_at: now } },
      );
    },

    async hasReady(ownerId: string, songId: string, kind: RenderKind): Promise<boolean> {
      const row = await renders.exists({
        ...owner(ownerId),
        song_id: toOwnerObjectId(songId),
        kind,
        status: "ready",
        in_history: true,
      });
      return row !== null;
    },

    async listForSong(
      ownerId: string,
      songId: string,
      kind: RenderKind | undefined,
      before: { at: Date; id: string } | null,
      limit: number,
    ): Promise<RenderRecord[]> {
      const filter = {
        ...owner(ownerId),
        song_id: toOwnerObjectId(songId),
        ...(kind === undefined ? {} : { kind }),
        ...(before === null
          ? {}
          : {
              $or: [
                { created_at: mongoose.trusted({ $lt: before.at }) },
                {
                  created_at: before.at,
                  _id: mongoose.trusted({ $lt: toOwnerObjectId(before.id) }),
                },
              ],
            }),
      };
      const rows = await renders
        .find(filter)
        .sort({ created_at: -1, _id: -1 })
        .limit(limit)
        .lean<RenderRow[]>();
      return rows.map(toRecord);
    },

    // Ready full mixes and masters of a song, newest finished first, strictly before `before`.
    async history(
      ownerId: string,
      songId: string | null,
      before: { at: Date; id: string } | null,
      limit: number,
    ): Promise<RenderRecord[]> {
      const filter: Record<string, unknown> = {
        ...owner(ownerId),
        ...(songId === null ? {} : { song_id: toOwnerObjectId(songId) }),
        in_history: true,
        ...(before === null
          ? {}
          : {
              $or: [
                { finished_at: mongoose.trusted({ $lt: before.at }) },
                {
                  finished_at: before.at,
                  _id: mongoose.trusted({ $lt: toOwnerObjectId(before.id) }),
                },
              ],
            }),
      };
      const rows = await renders
        .find(filter)
        .sort({ finished_at: -1, _id: -1 })
        .limit(limit)
        .lean<RenderRow[]>();
      return rows.map(toRecord);
    },

    // Mixes with a kept full mix or master rendered on the beat.
    async countMixesUsingBeat(ownerId: string, beatId: string): Promise<number> {
      const ids = await renders.distinct("mix_id", {
        ...owner(ownerId),
        beat_id: toOwnerObjectId(beatId),
        in_history: true,
      });
      return ids.length;
    },

    async expired(now: Date, limit: number): Promise<(RenderRecord & { owner_id: string })[]> {
      const rows = await renders
        .find({ expires_at: mongoose.trusted({ $lt: now }), keep: false })
        .limit(limit)
        .lean<(RenderRow & { owner_id: Id })[]>();
      return rows.map((row) => ({ ...toRecord(row), owner_id: row.owner_id.toHexString() }));
    },

    // Masters and previews of every song, newest first, for the retention rules.
    async retained(kind: "master" | "preview"): Promise<(RenderRecord & { owner_id: string })[]> {
      const filter: Record<string, unknown> =
        kind === "master"
          ? { kind: "master", in_history: true }
          : { range: mongoose.trusted({ $type: "object" }) };
      const rows = await renders
        .find(filter)
        .sort({ song_id: 1, created_at: -1, _id: -1 })
        .lean<(RenderRow & { owner_id: Id })[]>();
      return rows.map((row) => ({ ...toRecord(row), owner_id: row.owner_id.toHexString() }));
    },

    // What quota eviction may delete first: previews, then stems and mixes, least used first.
    async evictable(ownerId: string): Promise<RenderRecord[]> {
      const rows = await renders
        .find({
          ...owner(ownerId),
          kind: mongoose.trusted({ $in: ["stem", "mix"] }),
          keep: false,
          status: mongoose.trusted({ $in: ["ready", "failed", "superseded"] }),
        })
        .sort({ last_used_at: 1, _id: 1 })
        .lean<RenderRow[]>();
      const records = rows.map(toRecord);
      return [
        ...records.filter((render) => render.range !== null),
        ...records.filter((render) => render.range === null),
      ];
    },

    async remove(ownerId: string, id: string): Promise<RenderRecord | null> {
      const row = await renders.findOneAndDelete(byId(ownerId, id)).lean<RenderRow>();
      return row === null ? null : toRecord(row);
    },

    async listForSongAll(ownerId: string, songId: string): Promise<RenderRecord[]> {
      const rows = await renders
        .find({ ...owner(ownerId), song_id: toOwnerObjectId(songId) })
        .lean<RenderRow[]>();
      return rows.map(toRecord);
    },

    async listForUserAll(ownerId: string): Promise<RenderRecord[]> {
      const rows = await renders.find(owner(ownerId)).lean<RenderRow[]>();
      return rows.map(toRecord);
    },

    async listForTake(ownerId: string, takeId: string): Promise<RenderRecord[]> {
      const rows = await renders
        .find({ ...owner(ownerId), take_id: toOwnerObjectId(takeId) })
        .lean<RenderRow[]>();
      return rows.map(toRecord);
    },
  };
}

export type RendersRepository = ReturnType<typeof createRendersRepository>;

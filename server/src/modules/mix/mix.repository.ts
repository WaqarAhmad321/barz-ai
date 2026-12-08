import { Types, type Connection } from "mongoose";
import type { MIX_STYLES, PRESET_IDS } from "@barz/shared";
import { toOwnerObjectId } from "../../core/db/ids.js";
import type { ChainPlan, DspAction, DspTakeAnalysis, ReorderableStage } from "./dsp-client.js";
import { mixModels } from "./mix.model.js";

const DUPLICATE_KEY = 11000;

export type MixStyle = (typeof MIX_STYLES)[number];
export type TakeRole = "main" | "double" | "adlib";
export type PresetId = (typeof PRESET_IDS)[number];

export interface TrackAuto {
  analysis_id: string | null;
  analyzer_version: string | null;
  actions: DspAction[];
  status: "ready" | "waiting";
  input: DspTakeAnalysis | null;
}

export interface TrackResolved {
  preset: PresetId;
  plan: ChainPlan;
  plan_hash: string;
  level_offset_lu: number;
  macros: Record<string, number>;
  sends: { reverb_db: number | null; delay_db: number | null };
  default_pan: number;
  dsp_version: string;
}

export interface TrackRecord {
  id: string;
  take_id: string;
  // The take's role when it was added, used if the take is later deleted.
  role: TakeRole;
  preset: PresetId | null;
  macros: Record<string, number>;
  overrides: Record<string, Record<string, unknown>>;
  bypass: Record<string, boolean>;
  // null (or absent on tracks saved before reordering existed) is the default order.
  stage_order?: ReorderableStage[] | null;
  gain_trim_db: number;
  auto_level: boolean;
  pan: number;
  mute: boolean;
  nudge_ms: number;
  clip: { start_ms: number; end_ms: number } | null;
  sends: { reverb_db: number | null; delay_db: number | null };
  auto: TrackAuto;
  auto_gain_db: number | null;
  auto_gain_stem_hash: string | null;
  resolved: TrackResolved;
}

export interface MixRecord {
  id: string;
  song_id: string;
  revision: number;
  style: MixStyle;
  beat: Record<string, unknown>;
  tracks: TrackRecord[];
  buses: Record<string, unknown>;
  master: Record<string, unknown>;
  feedback: Record<string, unknown>;
  staging: Record<string, unknown> | null;
  created_at: Date;
  updated_at: Date;
}

export type NewTrack = Omit<TrackRecord, "id"> & { id?: string };
export type MixChanges = Partial<
  Pick<MixRecord, "style" | "beat" | "buses" | "master" | "feedback" | "staging">
> & { tracks?: NewTrack[] };

interface TrackRow extends Omit<TrackRecord, "id" | "take_id"> {
  _id: Types.ObjectId;
  take_id: Types.ObjectId;
}

interface MixRow extends Omit<MixRecord, "id" | "song_id" | "tracks"> {
  _id: Types.ObjectId;
  song_id: Types.ObjectId;
  tracks: TrackRow[];
}

export class MixExistsError extends Error {
  constructor() {
    super("The song already has a mix.");
    this.name = "MixExistsError";
  }
}

function toTrack(row: TrackRow): TrackRecord {
  const { _id, take_id, ...rest } = row;
  return { ...rest, id: _id.toHexString(), take_id: take_id.toHexString() };
}

function toRecord(row: MixRow): MixRecord {
  const { _id, song_id, tracks, ...rest } = row;
  return {
    ...rest,
    id: _id.toHexString(),
    song_id: song_id.toHexString(),
    tracks: tracks.map(toTrack),
  };
}

function toTrackRow(track: NewTrack) {
  const { id, take_id, ...rest } = track;
  return {
    ...rest,
    _id: id === undefined ? new Types.ObjectId() : new Types.ObjectId(id),
    take_id: new Types.ObjectId(take_id),
  };
}

export function createMixRepository(db: Connection) {
  const { mixes } = mixModels(db);
  const bySong = (ownerId: string, songId: string) => ({
    owner_id: toOwnerObjectId(ownerId),
    song_id: toOwnerObjectId(songId),
  });

  return {
    async find(ownerId: string, songId: string): Promise<MixRecord | null> {
      const row = await mixes.findOne(bySong(ownerId, songId)).lean<MixRow>();
      return row === null ? null : toRecord(row);
    },

    async insert(
      ownerId: string,
      mix: Omit<MixRecord, "id" | "tracks" | "revision"> & { tracks: NewTrack[] },
    ): Promise<MixRecord> {
      try {
        const doc = await new mixes({
          ...mix,
          owner_id: toOwnerObjectId(ownerId),
          song_id: toOwnerObjectId(mix.song_id),
          revision: 0,
          tracks: mix.tracks.map(toTrackRow),
        }).save();
        return toRecord(doc.toObject<MixRow>());
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === DUPLICATE_KEY) {
          throw new MixExistsError();
        }
        throw error;
      }
    },

    // Applies the changes only when the stored revision is the one the caller read.
    async update(
      ownerId: string,
      songId: string,
      revision: number,
      changes: MixChanges,
      now: Date,
    ): Promise<MixRecord | null> {
      const { tracks, ...rest } = changes;
      const row = await mixes
        .findOneAndUpdate(
          { ...bySong(ownerId, songId), revision },
          {
            $set: {
              ...rest,
              ...(tracks === undefined ? {} : { tracks: tracks.map(toTrackRow) }),
              updated_at: now,
            },
            $inc: { revision: 1 },
          },
          { returnDocument: "after" },
        )
        .lean<MixRow>();
      return row === null ? null : toRecord(row);
    },

    // System writes (feedback, auto gains) that don't change what the artist set.
    async updateQuietly(ownerId: string, songId: string, set: Record<string, unknown>) {
      await mixes.updateOne(bySong(ownerId, songId), { $set: set });
    },

    // A full mix's measured staging and per-track auto gains; the artist's settings stay as set.
    async setStaging(
      ownerId: string,
      songId: string,
      staging: Record<string, unknown>,
      gains: readonly { track_id: string; auto_gain_db: number | null }[],
    ): Promise<void> {
      await mixes.updateOne(bySong(ownerId, songId), { $set: { staging } });
      for (const gain of gains) {
        if (!Types.ObjectId.isValid(gain.track_id)) continue;
        await mixes.updateOne(
          { ...bySong(ownerId, songId), "tracks._id": new Types.ObjectId(gain.track_id) },
          { $set: { "tracks.$.auto_gain_db": gain.auto_gain_db } },
        );
      }
    },

    async countUsingTake(ownerId: string, takeId: string): Promise<number> {
      return mixes.countDocuments({
        owner_id: toOwnerObjectId(ownerId),
        "tracks.take_id": toOwnerObjectId(takeId),
      });
    },

    async songIdsUsingTake(ownerId: string, takeId: string): Promise<string[]> {
      const rows = await mixes
        .find(
          { owner_id: toOwnerObjectId(ownerId), "tracks.take_id": toOwnerObjectId(takeId) },
          { song_id: 1 },
        )
        .lean<{ song_id: Types.ObjectId }[]>();
      return rows.map((row) => row.song_id.toHexString());
    },

    // Drops every track on a deleted take; each mix that lost one moves to a new revision.
    async pullTake(ownerId: string, takeId: string, now: Date): Promise<void> {
      const take = toOwnerObjectId(takeId);
      await mixes.updateMany(
        { owner_id: toOwnerObjectId(ownerId), "tracks.take_id": take },
        { $pull: { tracks: { take_id: take } }, $inc: { revision: 1 }, $set: { updated_at: now } },
      );
    },

    async deleteForSong(ownerId: string, songId: string): Promise<void> {
      await mixes.deleteOne(bySong(ownerId, songId));
    },

    async deleteAllForUser(ownerId: string): Promise<void> {
      await mixes.deleteMany({ owner_id: toOwnerObjectId(ownerId) });
    },
  };
}

export type MixRepository = ReturnType<typeof createMixRepository>;

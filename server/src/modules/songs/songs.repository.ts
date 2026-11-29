import mongoose, { Types, type ClientSession, type Connection } from "mongoose";
import type { Brief, Draft, DraftStats, SongStatus, SongListQuery } from "@barz/shared";
import { toObjectIdOrNull, toOwnerObjectId } from "../../core/db/ids.js";
import type { Milestones, NextStep } from "./progress.js";
import { inSession } from "./session.js";
import { songModels } from "./songs.model.js";

export type StatusSource = "auto" | "artist";

export interface StatusChange {
  id: string;
  from: SongStatus | null;
  to: SongStatus;
  source: StatusSource;
  at: Date;
}

export interface SongRecord {
  id: string;
  owner_id: string;
  title: string;
  brief: Brief;
  status: SongStatus;
  status_source: StatusSource;
  status_history: StatusChange[];
  draft_revision: number;
  draft_stats: DraftStats;
  draft_updated_at: Date | null;
  milestones: Milestones;
  progress: number;
  next_step: NextStep | null;
  beat_id: string | null;
  archived_at: Date | null;
  activity_at: Date;
  created_at: Date;
  updated_at: Date;
}

export interface SongWithDraft extends SongRecord {
  draft: Draft;
}

interface StatusChangeRow {
  id: Types.ObjectId;
  from: SongStatus | null;
  to: SongStatus;
  source: StatusSource;
  at: Date;
}

interface SongRow {
  _id: Types.ObjectId;
  owner_id: Types.ObjectId;
  title: string;
  brief: Brief;
  status: SongStatus;
  status_source: StatusSource;
  status_history: StatusChangeRow[];
  draft?: Draft;
  draft_revision: number;
  draft_stats: DraftStats;
  draft_updated_at: Date | null;
  milestones: Milestones;
  progress: number;
  next_step: NextStep | null;
  beat_id: Types.ObjectId | null;
  archived_at: Date | null;
  activity_at: Date;
  created_at: Date;
  updated_at: Date;
}

// The fields every write derives from the draft, brief and milestones.
export interface DerivedFields {
  draft_stats: DraftStats;
  search_text: string;
  progress: number;
  next_step: NextStep | null;
}

export interface NewSong extends DerivedFields {
  title: string;
  brief: Brief;
  status: SongStatus;
  draft: Draft;
  beat_id: string | null;
  now: Date;
}

export type SongSort = SongListQuery["sort"];
export type SortValue = number | string;

export interface ListPage {
  status?: readonly SongStatus[] | undefined;
  archived: boolean;
  q?: string | undefined;
  sort: SongSort;
  limit: number;
  after: { value: SortValue; id: string } | null;
}

const TITLE_COLLATION = { locale: "en", strength: 2 } as const;
const WITHOUT_DRAFT = { draft: 0, search_text: 0 } as const;
const WITHOUT_SEARCH = { search_text: 0 } as const;

const SORT_FIELD: Record<SongSort, "activity_at" | "created_at" | "title" | "progress"> = {
  recent: "activity_at",
  created: "created_at",
  title: "title",
  progress: "progress",
};

function toRecord(row: SongRow): SongRecord {
  return {
    id: row._id.toHexString(),
    owner_id: row.owner_id.toHexString(),
    title: row.title,
    brief: row.brief,
    status: row.status,
    status_source: row.status_source,
    status_history: row.status_history.map((change) => ({
      ...change,
      id: change.id.toHexString(),
    })),
    draft_revision: row.draft_revision,
    draft_stats: row.draft_stats,
    draft_updated_at: row.draft_updated_at,
    milestones: row.milestones,
    progress: row.progress,
    next_step: row.next_step,
    beat_id: row.beat_id?.toHexString() ?? null,
    archived_at: row.archived_at,
    activity_at: row.activity_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function withDraft(row: SongRow): SongWithDraft {
  return { ...toRecord(row), draft: row.draft ?? { sections: [] } };
}

export function sortValueOf(record: SongRecord, sort: SongSort): SortValue {
  const field = SORT_FIELD[sort];
  const value = record[field];
  return value instanceof Date ? value.getTime() : value;
}

function afterFilter(sort: SongSort, after: ListPage["after"]): Record<string, unknown> {
  if (after === null) {
    return {};
  }
  const field = SORT_FIELD[sort];
  const ascending = sort === "title";
  const value =
    typeof after.value === "number" && sort !== "progress" ? new Date(after.value) : after.value;
  const beyond = ascending ? "$gt" : "$lt";
  const id = new Types.ObjectId(after.id);
  return {
    $or: [
      { [field]: mongoose.trusted({ [beyond]: value }) },
      { [field]: value, _id: mongoose.trusted({ [beyond]: id }) },
    ],
  };
}

export function createSongsRepository(db: Connection) {
  const { songs } = songModels(db);

  function liveFilter(ownerId: string, songId: string): Record<string, unknown> | null {
    const id = toObjectIdOrNull(songId);
    return id === null ? null : { _id: id, owner_id: toOwnerObjectId(ownerId), deleted_at: null };
  }

  return {
    async countLive(ownerId: string): Promise<number> {
      return songs.countDocuments({ owner_id: toOwnerObjectId(ownerId), deleted_at: null });
    },

    async insert(ownerId: string, song: NewSong): Promise<SongWithDraft> {
      const { now, beat_id, ...fields } = song;
      const created = await new songs({
        ...fields,
        owner_id: toOwnerObjectId(ownerId),
        beat_id: beat_id === null ? null : toOwnerObjectId(beat_id),
        status_source: "auto",
        status_history: [],
        draft_revision: 0,
        draft_updated_at: null,
        milestones: { has_main_take: false, has_mix: false, has_master: false },
        version_seq: 0,
        archived_at: null,
        deleted_at: null,
        expire_at: null,
        activity_at: now,
        created_at: now,
        updated_at: now,
      }).save();
      return withDraft(created.toObject<SongRow>());
    },

    async findLive(ownerId: string, songId: string): Promise<SongRecord | null> {
      const filter = liveFilter(ownerId, songId);
      if (filter === null) {
        return null;
      }
      const row = await songs.findOne(filter, WITHOUT_DRAFT).lean<SongRow>();
      return row === null ? null : toRecord(row);
    },

    async findLiveWithDraft(ownerId: string, songId: string): Promise<SongWithDraft | null> {
      const filter = liveFilter(ownerId, songId);
      if (filter === null) {
        return null;
      }
      const row = await songs.findOne(filter, WITHOUT_SEARCH).lean<SongRow>();
      return row === null ? null : withDraft(row);
    },

    // Includes tombstones, so a repeat DELETE by the owner can answer 204.
    async findDeletionState(ownerId: string, songId: string): Promise<"live" | "deleted" | null> {
      const id = toObjectIdOrNull(songId);
      if (id === null) {
        return null;
      }
      const row = await songs
        .findOne({ _id: id, owner_id: toOwnerObjectId(ownerId) }, { deleted_at: 1 })
        .lean<{ deleted_at: Date | null }>();
      if (row === null) {
        return null;
      }
      return row.deleted_at === null ? "live" : "deleted";
    },

    async list(ownerId: string, page: ListPage): Promise<SongRecord[]> {
      const filter: Record<string, unknown> = {
        owner_id: toOwnerObjectId(ownerId),
        deleted_at: null,
        archived_at: page.archived ? mongoose.trusted({ $ne: null }) : null,
        ...afterFilter(page.sort, page.after),
      };
      if (page.status !== undefined) {
        filter.status = mongoose.trusted({ $in: page.status });
      }
      if (page.q !== undefined) {
        filter.search_text = mongoose.trusted({ $regex: page.q });
      }
      const field = SORT_FIELD[page.sort];
      const direction = page.sort === "title" ? 1 : -1;
      const query = songs
        .find(filter, WITHOUT_DRAFT)
        .sort({ [field]: direction, _id: direction })
        .limit(page.limit);
      if (page.sort === "title") {
        query.collation(TITLE_COLLATION);
      }
      return (await query.lean<SongRow[]>()).map(toRecord);
    },

    // One guarded write: the draft changes only if nobody saved since `baseRevision`.
    async saveDraft(
      ownerId: string,
      songId: string,
      baseRevision: number,
      set: Record<string, unknown>,
      push: Record<string, unknown>,
      session?: ClientSession,
    ): Promise<SongWithDraft | null> {
      const filter = liveFilter(ownerId, songId);
      if (filter === null) {
        return null;
      }
      const row = await songs
        .findOneAndUpdate(
          { ...filter, draft_revision: baseRevision },
          {
            $set: set,
            $inc: { draft_revision: 1 },
            ...(Object.keys(push).length > 0 ? { $push: push } : {}),
          },
          { returnDocument: "after", projection: WITHOUT_SEARCH, ...inSession(session) },
        )
        .lean<SongRow>();
      return row === null ? null : withDraft(row);
    },

    async update(
      ownerId: string,
      songId: string,
      update: { set: Record<string, unknown>; push?: Record<string, unknown> },
      session?: ClientSession,
    ): Promise<SongWithDraft | null> {
      const filter = liveFilter(ownerId, songId);
      if (filter === null) {
        return null;
      }
      const row = await songs
        .findOneAndUpdate(
          filter,
          { $set: update.set, ...(update.push === undefined ? {} : { $push: update.push }) },
          { returnDocument: "after", projection: WITHOUT_SEARCH, ...inSession(session) },
        )
        .lean<SongRow>();
      return row === null ? null : withDraft(row);
    },

    async nextVersionNumber(ownerId: string, songId: string, session?: ClientSession) {
      const filter = liveFilter(ownerId, songId);
      if (filter === null) {
        return null;
      }
      const row = await songs
        .findOneAndUpdate(
          filter,
          { $inc: { version_seq: 1 } },
          { returnDocument: "after", projection: { version_seq: 1 }, ...inSession(session) },
        )
        .lean<{ version_seq: number }>();
      return row?.version_seq ?? null;
    },

    async markDeleted(ownerId: string, songId: string, now: Date, session?: ClientSession) {
      const id = toObjectIdOrNull(songId);
      if (id === null) {
        return;
      }
      await songs.updateOne(
        { _id: id, owner_id: toOwnerObjectId(ownerId), deleted_at: null },
        { $set: { deleted_at: now, updated_at: now } },
        inSession(session),
      );
    },

    async wipeToTombstone(ownerId: string, songId: string, expireAt: Date): Promise<void> {
      const id = toObjectIdOrNull(songId);
      if (id === null) {
        return;
      }
      const owner = toOwnerObjectId(ownerId);
      const row = await songs
        .findOne({ _id: id, owner_id: owner }, { deleted_at: 1 })
        .lean<{ deleted_at: Date | null }>();
      if (row === null) {
        return;
      }
      await songs.collection.replaceOne(
        { _id: id, owner_id: owner },
        { owner_id: owner, deleted_at: row.deleted_at ?? expireAt, expire_at: expireAt },
      );
    },

    async countByBeat(ownerId: string, beatIds: readonly string[]): Promise<Map<string, number>> {
      const ids = beatIds.flatMap((beatId) => {
        const id = toObjectIdOrNull(beatId);
        return id === null ? [] : [id];
      });
      const rows = await songs.aggregate<{ _id: Types.ObjectId; count: number }>([
        { $match: { owner_id: toOwnerObjectId(ownerId), deleted_at: null, beat_id: { $in: ids } } },
        { $group: { _id: "$beat_id", count: { $sum: 1 } } },
      ]);
      const counts = new Map(beatIds.map((beatId) => [beatId, 0]));
      for (const row of rows) {
        counts.set(row._id.toHexString(), row.count);
      }
      return counts;
    },

    async clearBeat(ownerId: string, beatId: string, now: Date, session?: ClientSession) {
      const id = toObjectIdOrNull(beatId);
      if (id === null) {
        return 0;
      }
      const owner = toOwnerObjectId(ownerId);
      const live = await songs.updateMany(
        { owner_id: owner, beat_id: id, deleted_at: null },
        { $set: { beat_id: null, updated_at: now }, $max: { activity_at: now } },
        inSession(session),
      );
      const gone = await songs.updateMany(
        { owner_id: owner, beat_id: id, deleted_at: mongoose.trusted({ $ne: null }) },
        { $set: { beat_id: null } },
        inSession(session),
      );
      return live.modifiedCount + gone.modifiedCount;
    },

    async titles(ownerId: string, songIds: readonly string[]): Promise<Map<string, string>> {
      const ids = songIds.flatMap((songId) => {
        const id = toObjectIdOrNull(songId);
        return id === null ? [] : [id];
      });
      const rows = await songs
        .find(
          {
            _id: mongoose.trusted({ $in: ids }),
            owner_id: toOwnerObjectId(ownerId),
            deleted_at: null,
          },
          { title: 1 },
        )
        .lean<{ _id: Types.ObjectId; title: string }[]>();
      return new Map(rows.map((row) => [row._id.toHexString(), row.title]));
    },

    async statusCounts(ownerId: string) {
      return songs.aggregate<{
        _id: { status: SongStatus; archived: boolean };
        count: number;
        bars: number;
      }>([
        { $match: { owner_id: toOwnerObjectId(ownerId), deleted_at: null } },
        {
          $group: {
            _id: { status: "$status", archived: { $ne: ["$archived_at", null] } },
            count: { $sum: 1 },
            bars: { $sum: "$draft_stats.bar_count" },
          },
        },
      ]);
    },

    async recentStatusChanges(ownerId: string, limit: number) {
      return songs.aggregate<{ song_id: Types.ObjectId; change: StatusChangeRow }>([
        { $match: { owner_id: toOwnerObjectId(ownerId), deleted_at: null } },
        { $unwind: "$status_history" },
        { $sort: { "status_history.at": -1, "status_history.id": -1 } },
        { $limit: limit },
        { $project: { _id: 0, song_id: "$_id", change: "$status_history" } },
      ]);
    },

    async deleteAllForUser(ownerId: string): Promise<void> {
      await songs.deleteMany({ owner_id: toOwnerObjectId(ownerId) });
    },
  };
}

export type SongsRepository = ReturnType<typeof createSongsRepository>;

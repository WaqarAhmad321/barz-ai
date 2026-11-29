import mongoose, { Types, type ClientSession, type Connection } from "mongoose";
import type { Draft, DraftStats, VersionReason } from "@barz/shared";
import { toObjectIdOrNull, toOwnerObjectId } from "../../core/db/ids.js";
import type { HistoryCursor } from "./links.js";
import { inSession } from "./session.js";
import { songModels } from "./songs.model.js";

export interface VersionContext {
  restored_from_version_id?: string;
  suggestion_id?: string;
  suggestion_kind?: string;
}

export interface VersionRecord {
  id: string;
  song_id: string;
  number: number;
  name: string | null;
  reason: VersionReason;
  context: VersionContext | null;
  pinned_by_take: boolean;
  stats: DraftStats;
  content_hash: string;
  draft_revision: number;
  created_at: Date;
}

export interface VersionWithDraft extends VersionRecord {
  draft: Draft;
}

export interface NewVersion {
  number: number;
  name: string | null;
  reason: VersionReason;
  context: VersionContext | null;
  pinned_by_take: boolean;
  draft: Draft;
  draft_revision: number;
  stats: DraftStats;
  content_hash: string;
  created_at: Date;
}

interface VersionRow {
  _id: Types.ObjectId;
  song_id: Types.ObjectId;
  number: number;
  name: string | null;
  reason: VersionReason;
  context: VersionContext | null;
  pinned_by_take: boolean;
  draft?: Draft;
  draft_revision: number;
  stats: DraftStats;
  content_hash: string;
  created_at: Date;
}

const SUMMARY = { draft: 0 } as const;

function toRecord(row: VersionRow): VersionRecord {
  return {
    id: row._id.toHexString(),
    song_id: row.song_id.toHexString(),
    number: row.number,
    name: row.name,
    reason: row.reason,
    context: row.context,
    pinned_by_take: row.pinned_by_take,
    stats: row.stats,
    content_hash: row.content_hash,
    draft_revision: row.draft_revision,
    created_at: row.created_at,
  };
}

function withDraft(row: VersionRow): VersionWithDraft {
  return { ...toRecord(row), draft: row.draft ?? { sections: [] } };
}

export function createVersionsRepository(db: Connection) {
  const { versions } = songModels(db);

  function songScope(ownerId: string, songId: string) {
    return { owner_id: toOwnerObjectId(ownerId), song_id: toOwnerObjectId(songId) };
  }

  function oneFilter(ownerId: string, songId: string, versionId: string) {
    const id = toObjectIdOrNull(versionId);
    return id === null ? null : { _id: id, ...songScope(ownerId, songId) };
  }

  // Rolling versions have no name and no take pinned to them.
  function rollingFilter(ownerId: string, songId: string) {
    return { ...songScope(ownerId, songId), name: null, pinned_by_take: false };
  }

  return {
    async newest(ownerId: string, songId: string, session?: ClientSession) {
      const row = await versions
        .findOne(songScope(ownerId, songId), SUMMARY, inSession(session))
        .sort({ number: -1 })
        .lean<VersionRow>();
      return row === null ? null : toRecord(row);
    },

    async insert(ownerId: string, songId: string, version: NewVersion, session?: ClientSession) {
      const created = await new versions({ ...version, ...songScope(ownerId, songId) }).save(
        inSession(session),
      );
      return toRecord(created.toObject<VersionRow>());
    },

    async find(ownerId: string, songId: string, versionId: string, session?: ClientSession) {
      const filter = oneFilter(ownerId, songId, versionId);
      if (filter === null) {
        return null;
      }
      const row = await versions.findOne(filter, null, inSession(session)).lean<VersionRow>();
      return row === null ? null : withDraft(row);
    },

    async list(ownerId: string, songId: string, limit: number, beforeNumber: number | null) {
      const filter = {
        ...songScope(ownerId, songId),
        ...(beforeNumber === null ? {} : { number: mongoose.trusted({ $lt: beforeNumber }) }),
      };
      const rows = await versions
        .find(filter, SUMMARY)
        .sort({ number: -1 })
        .limit(limit)
        .lean<VersionRow[]>();
      return rows.map(toRecord);
    },

    async countNamed(ownerId: string, songId: string, session?: ClientSession) {
      return versions
        .countDocuments({ ...songScope(ownerId, songId), name: mongoose.trusted({ $ne: null }) })
        .session(session ?? null);
    },

    async setName(
      ownerId: string,
      songId: string,
      versionId: string,
      name: string | null,
      session?: ClientSession,
    ) {
      const filter = oneFilter(ownerId, songId, versionId);
      if (filter === null) {
        return null;
      }
      const row = await versions
        .findOneAndUpdate(
          filter,
          { $set: { name } },
          { returnDocument: "after", projection: SUMMARY, ...inSession(session) },
        )
        .lean<VersionRow>();
      return row === null ? null : toRecord(row);
    },

    async pin(ownerId: string, songId: string, versionId: string, session?: ClientSession) {
      const filter = oneFilter(ownerId, songId, versionId);
      if (filter === null) {
        return null;
      }
      const row = await versions
        .findOneAndUpdate(
          filter,
          { $set: { pinned_by_take: true } },
          { returnDocument: "after", projection: SUMMARY, ...inSession(session) },
        )
        .lean<VersionRow>();
      return row === null ? null : toRecord(row);
    },

    async remove(ownerId: string, songId: string, versionId: string): Promise<void> {
      const filter = oneFilter(ownerId, songId, versionId);
      if (filter !== null) {
        await versions.deleteOne({ ...filter, pinned_by_take: false });
      }
    },

    async pruneRolling(ownerId: string, songId: string, keep: number, session?: ClientSession) {
      const stale = await versions
        .find(rollingFilter(ownerId, songId), { _id: 1 }, inSession(session))
        .sort({ number: -1 })
        .skip(keep)
        .lean<{ _id: Types.ObjectId }[]>();
      if (stale.length > 0) {
        await versions.deleteMany(
          {
            ...songScope(ownerId, songId),
            _id: mongoose.trusted({ $in: stale.map((row) => row._id) }),
          },
          inSession(session),
        );
      }
    },

    async historyPage(
      ownerId: string,
      songId: string,
      before: HistoryCursor | null,
      limit: number,
    ): Promise<VersionRecord[]> {
      const older =
        before === null
          ? {}
          : {
              $or: [
                { created_at: mongoose.trusted({ $lt: before.at }) },
                {
                  created_at: before.at,
                  _id: mongoose.trusted({ $lt: new Types.ObjectId(before.id) }),
                },
              ],
            };
      const rows = await versions
        .find({ ...songScope(ownerId, songId), ...older }, SUMMARY)
        .sort({ created_at: -1, _id: -1 })
        .limit(limit)
        .lean<VersionRow[]>();
      return rows.map(toRecord);
    },

    async recentNamed(ownerId: string, songIds: readonly string[], limit: number) {
      const rows = await versions
        .find(
          {
            owner_id: toOwnerObjectId(ownerId),
            song_id: mongoose.trusted({ $in: songIds.map((id) => new Types.ObjectId(id)) }),
            name: mongoose.trusted({ $ne: null }),
          },
          SUMMARY,
        )
        .sort({ created_at: -1, _id: -1 })
        .limit(limit)
        .lean<VersionRow[]>();
      return rows.map(toRecord);
    },

    async deleteForSong(ownerId: string, songId: string): Promise<void> {
      await versions.deleteMany(songScope(ownerId, songId));
    },

    async deleteAllForUser(ownerId: string): Promise<void> {
      await versions.deleteMany({ owner_id: toOwnerObjectId(ownerId) });
    },
  };
}

export type VersionsRepository = ReturnType<typeof createVersionsRepository>;

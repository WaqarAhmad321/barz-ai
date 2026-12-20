import mongoose, { Types, type Connection } from "mongoose";
import type { IdeaSource } from "@barz/shared";
import { toObjectIdOrNull, toOwnerObjectId } from "../../core/db/ids.js";
import { ideaModel } from "./ideas.model.js";

export interface IdeaRecord {
  id: string;
  text: string;
  links: string[];
  source: IdeaSource;
  song_id: string | null;
  created_at: Date;
}

export interface NewIdea {
  text: string;
  links: string[];
  source: IdeaSource;
  created_at: Date;
}

export interface IdeaCursor {
  at: Date;
  id: string;
}

interface IdeaRow {
  _id: Types.ObjectId;
  text: string;
  links: string[];
  source: IdeaSource;
  song_id: Types.ObjectId | null;
  created_at: Date;
}

const PROJECTION = { owner_id: 0, updated_at: 0 } as const;

function toRecord(row: IdeaRow): IdeaRecord {
  return {
    id: row._id.toHexString(),
    text: row.text,
    links: row.links,
    source: row.source,
    song_id: row.song_id === null ? null : row.song_id.toHexString(),
    created_at: row.created_at,
  };
}

export function createIdeasRepository(db: Connection) {
  const ideas = ideaModel(db);
  const ownedBy = (ownerId: string) => ({ owner_id: toOwnerObjectId(ownerId) });

  return {
    count: (ownerId: string) => ideas.countDocuments(ownedBy(ownerId)),

    async insert(ownerId: string, idea: NewIdea): Promise<IdeaRecord> {
      const doc = await new ideas({
        ...idea,
        owner_id: toOwnerObjectId(ownerId),
        song_id: null,
        updated_at: idea.created_at,
      }).save();
      return toRecord({ ...idea, _id: doc._id, song_id: null });
    },

    // Newest first by (created_at, _id); `after` is the last row of the previous page.
    async list(ownerId: string, limit: number, after: IdeaCursor | null): Promise<IdeaRecord[]> {
      const filter: Record<string, unknown> = { ...ownedBy(ownerId) };
      if (after !== null) {
        const id = new Types.ObjectId(after.id);
        filter.$or = [
          { created_at: mongoose.trusted({ $lt: after.at }) },
          { created_at: after.at, _id: mongoose.trusted({ $lt: id }) },
        ];
      }
      const rows = await ideas
        .find(filter, PROJECTION)
        .sort({ created_at: -1, _id: -1 })
        .limit(limit)
        .lean<IdeaRow[]>();
      return rows.map(toRecord);
    },

    async find(ownerId: string, ideaId: string): Promise<IdeaRecord | null> {
      const id = toObjectIdOrNull(ideaId);
      if (id === null) return null;
      const row = await ideas.findOne({ ...ownedBy(ownerId), _id: id }, PROJECTION).lean<IdeaRow>();
      return row === null ? null : toRecord(row);
    },

    // Whether an idea of this owner was deleted.
    async remove(ownerId: string, ideaId: string): Promise<boolean> {
      const id = toObjectIdOrNull(ideaId);
      if (id === null) return false;
      const result = await ideas.deleteOne({ ...ownedBy(ownerId), _id: id });
      return result.deletedCount > 0;
    },

    // Sets song_id only while it still holds `expected`, so two taps at once make one winner.
    async claimSong(
      ownerId: string,
      ideaId: string,
      expected: string | null,
      songId: string,
      now: Date,
    ): Promise<boolean> {
      const id = toObjectIdOrNull(ideaId);
      if (id === null) return false;
      const result = await ideas.updateOne(
        {
          ...ownedBy(ownerId),
          _id: id,
          song_id: expected === null ? null : new Types.ObjectId(expected),
        },
        { $set: { song_id: new Types.ObjectId(songId), updated_at: now } },
      );
      return result.modifiedCount > 0;
    },

    async deleteAllForUser(ownerId: string): Promise<void> {
      await ideas.deleteMany(ownedBy(ownerId));
    },
  };
}

export type IdeasRepository = ReturnType<typeof createIdeasRepository>;

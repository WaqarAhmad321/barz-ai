import mongoose, { type Connection, type Types } from "mongoose";
import type { GenreId, SongLanguage } from "@barz/shared";
import { toOwnerObjectId } from "../../core/db/ids.js";
import { profileModel } from "./profile.model.js";
import type { ProfileFields } from "./profile.patch.js";

export interface ProfileRecord {
  artist_name: string | null;
  bio: string;
  genres: GenreId[];
  custom_genres: string[];
  languages: SongLanguage[];
  custom_languages: string[];
  avatar_file_id: string | null;
  updated_at: Date;
}

interface ProfileRow {
  artist_name: string | null;
  bio: string;
  genres: GenreId[];
  custom_genres: string[];
  languages: SongLanguage[];
  custom_languages: string[];
  avatar_file_id: Types.ObjectId | null;
  updated_at: Date;
}

const DEFAULTS = {
  artist_name: null,
  bio: "",
  genres: [],
  custom_genres: [],
  languages: [],
  custom_languages: [],
  avatar_file_id: null,
} as const;

function toRecord(row: ProfileRow): ProfileRecord {
  return {
    artist_name: row.artist_name,
    bio: row.bio,
    genres: row.genres,
    custom_genres: row.custom_genres,
    languages: row.languages,
    custom_languages: row.custom_languages,
    avatar_file_id: row.avatar_file_id?.toHexString() ?? null,
    updated_at: row.updated_at,
  };
}

// $setOnInsert may not repeat a field that $set already writes.
function insertDefaults(set: object, now: Date, userId: Types.ObjectId): Record<string, unknown> {
  const defaults: Record<string, unknown> = { user_id: userId, created_at: now };
  for (const [field, value] of Object.entries(DEFAULTS)) {
    if (!(field in set)) {
      defaults[field] = value;
    }
  }
  return defaults;
}

export function createProfileRepository(db: Connection) {
  const profiles = profileModel(db);

  return {
    async findByUser(userId: string): Promise<ProfileRecord | null> {
      const row = await profiles.findOne({ user_id: toOwnerObjectId(userId) }).lean<ProfileRow>();
      return row === null ? null : toRecord(row);
    },

    async upsertFields(
      userId: string,
      fields: Partial<ProfileFields>,
      now: Date,
    ): Promise<ProfileRecord> {
      const owner = toOwnerObjectId(userId);
      const set = { ...fields, updated_at: now };
      const row = await profiles
        .findOneAndUpdate(
          { user_id: owner },
          { $set: set, $setOnInsert: insertDefaults(set, now, owner) },
          { upsert: true, returnDocument: "after", runValidators: true },
        )
        .lean<ProfileRow>();
      return toRecord(row);
    },

    async replaceAvatar(userId: string, fileId: string, now: Date): Promise<string | null> {
      const owner = toOwnerObjectId(userId);
      const set = { avatar_file_id: toOwnerObjectId(fileId), updated_at: now };
      const before = await profiles
        .findOneAndUpdate(
          { user_id: owner },
          { $set: set, $setOnInsert: insertDefaults(set, now, owner) },
          { upsert: true, returnDocument: "before" },
        )
        .lean<ProfileRow>();
      return before?.avatar_file_id?.toHexString() ?? null;
    },

    async clearAvatar(userId: string, now: Date): Promise<string | null> {
      const before = await profiles
        .findOneAndUpdate(
          { user_id: toOwnerObjectId(userId), avatar_file_id: mongoose.trusted({ $ne: null }) },
          { $set: { avatar_file_id: null, updated_at: now } },
          { returnDocument: "before" },
        )
        .lean<ProfileRow>();
      return before?.avatar_file_id?.toHexString() ?? null;
    },

    async deleteByUser(userId: string): Promise<void> {
      await profiles.deleteOne({ user_id: toOwnerObjectId(userId) });
    },
  };
}

export type ProfileRepository = ReturnType<typeof createProfileRepository>;

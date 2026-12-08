import type { Connection, Types } from "mongoose";
import type { PRESET_IDS } from "@barz/shared";
import { toObjectIdOrNull, toOwnerObjectId } from "../../core/db/ids.js";
import type { ReorderableStage } from "./dsp-client.js";
import { mixModels } from "./mix.model.js";

export interface UserPresetRecord {
  id: string;
  name: string;
  preset: (typeof PRESET_IDS)[number] | null;
  macros: Record<string, number>;
  overrides: Record<string, Record<string, unknown>>;
  stage_order: ReorderableStage[];
  created_at: Date;
}

export type NewUserPreset = Omit<UserPresetRecord, "id">;

interface UserPresetRow extends Omit<UserPresetRecord, "id"> {
  _id: Types.ObjectId;
}

function toRecord(row: UserPresetRow): UserPresetRecord {
  const { _id, ...rest } = row;
  return { ...rest, id: _id.toHexString() };
}

export function createUserPresetsRepository(db: Connection) {
  const { userPresets } = mixModels(db);
  const ownedBy = (ownerId: string) => ({ owner_id: toOwnerObjectId(ownerId) });
  const PROJECTION = { owner_id: 0 } as const;

  return {
    async list(ownerId: string): Promise<UserPresetRecord[]> {
      const rows = await userPresets
        .find(ownedBy(ownerId), PROJECTION)
        .sort({ created_at: -1, _id: -1 })
        .lean<UserPresetRow[]>();
      return rows.map(toRecord);
    },

    async find(ownerId: string, presetId: string): Promise<UserPresetRecord | null> {
      const id = toObjectIdOrNull(presetId);
      if (id === null) return null;
      const row = await userPresets
        .findOne({ ...ownedBy(ownerId), _id: id }, PROJECTION)
        .lean<UserPresetRow>();
      return row === null ? null : toRecord(row);
    },

    count: (ownerId: string) => userPresets.countDocuments(ownedBy(ownerId)),

    async insert(ownerId: string, preset: NewUserPreset): Promise<UserPresetRecord> {
      const doc = await new userPresets({ ...preset, owner_id: toOwnerObjectId(ownerId) }).save();
      return { ...preset, id: doc._id.toHexString() };
    },

    // Whether a preset of this owner was deleted.
    async remove(ownerId: string, presetId: string): Promise<boolean> {
      const id = toObjectIdOrNull(presetId);
      if (id === null) return false;
      const result = await userPresets.deleteOne({ ...ownedBy(ownerId), _id: id });
      return result.deletedCount > 0;
    },

    async deleteAllForUser(ownerId: string): Promise<void> {
      await userPresets.deleteMany(ownedBy(ownerId));
    },
  };
}

export type UserPresetsRepository = ReturnType<typeof createUserPresetsRepository>;

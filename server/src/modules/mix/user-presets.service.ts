import {
  REORDERABLE_STAGES,
  USER_PRESETS_MAX,
  userPreset as userPresetContract,
  type UserPreset,
  type UserPresetCreateRequest,
  type UserPresetList,
} from "@barz/shared";
import type { CoreServices } from "../../app.js";
import { ConflictError, NotFoundError } from "../../core/http/errors.js";
import { definedOnly, mergeOverrides } from "./mix-settings.js";
import type { UserPresetRecord, UserPresetsRepository } from "./user-presets.repository.js";

function userPresetDto(record: UserPresetRecord): UserPreset {
  return userPresetContract.parse({
    id: record.id,
    name: record.name,
    preset: record.preset,
    macros: record.macros,
    overrides: record.overrides,
    stage_order: record.stage_order,
    created_at: record.created_at.toISOString(),
  });
}

export function createUserPresetsService(core: CoreServices, repo: UserPresetsRepository) {
  return {
    async list(userId: string): Promise<UserPresetList> {
      return { items: (await repo.list(userId)).map(userPresetDto) };
    },

    async create(userId: string, body: UserPresetCreateRequest): Promise<UserPreset> {
      if ((await repo.count(userId)) >= USER_PRESETS_MAX) {
        throw new ConflictError(
          "user_preset_limit",
          `You can keep up to ${String(USER_PRESETS_MAX)} presets. Delete one, then save again.`,
        );
      }
      const saved = await repo.insert(userId, {
        name: body.name,
        preset: body.preset,
        macros: definedOnly(body.macros),
        overrides: mergeOverrides({}, body.overrides),
        stage_order: body.stage_order ?? [...REORDERABLE_STAGES],
        created_at: core.clock.now(),
      });
      return userPresetDto(saved);
    },

    // Another artist's preset, like a missing one, is 404.
    async require(userId: string, presetId: string): Promise<UserPresetRecord> {
      const preset = await repo.find(userId, presetId);
      if (preset === null) {
        throw new NotFoundError("That preset isn't in your saved presets.");
      }
      return preset;
    },

    async remove(userId: string, presetId: string): Promise<void> {
      if (!(await repo.remove(userId, presetId))) {
        throw new NotFoundError("That preset isn't in your saved presets.");
      }
    },

    deleteAllForUser: (userId: string) => repo.deleteAllForUser(userId),
  };
}

export type UserPresetsService = ReturnType<typeof createUserPresetsService>;

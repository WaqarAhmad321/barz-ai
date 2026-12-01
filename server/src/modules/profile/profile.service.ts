import type { Request } from "express";
import type { Profile, ProfilePatch, ProfileSummary } from "@barz/shared";
import type { CoreServices } from "../../app.js";
import { ValidationError } from "../../core/http/errors.js";
import { renderAvatar } from "./avatar.js";
import { toProfileDto, toProfileSummary } from "./profile.dto.js";
import { resolveProfilePatch } from "./profile.patch.js";
import { createProfileRepository, type ProfileRecord } from "./profile.repository.js";

const AVATAR_META = { mime: "image/webp", ext: "webp" } as const;
const EMPTY_LISTS = { genres: [], custom_genres: [], languages: [], custom_languages: [] };

export type ProfileCore = Pick<CoreServices, "db" | "files" | "clock" | "logger">;

export interface ProfileService {
  getProfile(userId: string): Promise<Profile>;
  getSummary(userId: string): Promise<ProfileSummary>;
  updateProfile(userId: string, patch: ProfilePatch): Promise<Profile>;
  replaceAvatar(userId: string, req: Request): Promise<Profile>;
  removeAvatar(userId: string): Promise<void>;
  deleteAllForUser(userId: string): Promise<void>;
}

export function createProfileService(core: ProfileCore): ProfileService {
  const repository = createProfileRepository(core.db);

  // A picture whose file record is gone reads as no picture.
  async function present(userId: string, record: ProfileRecord | null): Promise<Profile> {
    const fileId = record?.avatar_file_id ?? null;
    const file = fileId === null ? null : await core.files.getFileForOwner(userId, fileId);
    return toProfileDto(record, file === null ? null : fileId);
  }

  async function getProfile(userId: string): Promise<Profile> {
    return present(userId, await repository.findByUser(userId));
  }

  return {
    getProfile,

    async getSummary(userId) {
      return toProfileSummary(await getProfile(userId));
    },

    async updateProfile(userId, patch) {
      const current = await repository.findByUser(userId);
      const changes = resolveProfilePatch(current ?? EMPTY_LISTS, patch);
      if (Object.keys(changes.errors).length > 0) {
        throw new ValidationError(changes.errors);
      }
      if (Object.keys(changes.set).length === 0) {
        return present(userId, current);
      }
      return present(userId, await repository.upsertFields(userId, changes.set, core.clock.now()));
    },

    async replaceAvatar(userId, req) {
      const received = await core.files.receiveUpload(req, userId, "avatar");
      let webp: Buffer;
      try {
        webp = await renderAvatar(received.temp_path);
      } finally {
        await core.files.discardUpload(received);
      }
      const file = await core.files.storeBuffer(userId, "avatar", webp, AVATAR_META);
      let previous: string | null;
      try {
        previous = await repository.replaceAvatar(userId, file.id, core.clock.now());
      } catch (error) {
        await core.files.deleteFileForOwner(userId, file.id);
        throw error;
      }
      if (previous !== null && previous !== file.id) {
        await core.files.deleteFileForOwner(userId, previous);
      }
      return getProfile(userId);
    },

    async removeAvatar(userId) {
      const previous = await repository.clearAvatar(userId, core.clock.now());
      if (previous !== null) {
        await core.files.deleteFileForOwner(userId, previous);
      }
    },

    async deleteAllForUser(userId) {
      await repository.deleteByUser(userId);
    },
  };
}

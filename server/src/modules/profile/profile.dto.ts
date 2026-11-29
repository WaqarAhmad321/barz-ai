import { API_BASE_PATH, type Profile, type ProfileSummary } from "@barz/shared";
import type { ProfileRecord } from "./profile.repository.js";

export function avatarUrl(fileId: string | null): string | null {
  return fileId === null ? null : `${API_BASE_PATH}/files/${fileId}`;
}

export function toProfileDto(record: ProfileRecord | null, avatarFileId: string | null): Profile {
  return {
    artist_name: record?.artist_name ?? null,
    bio: record?.bio ?? "",
    genres: record?.genres ?? [],
    custom_genres: record?.custom_genres ?? [],
    languages: record?.languages ?? [],
    custom_languages: record?.custom_languages ?? [],
    avatar_url: avatarUrl(avatarFileId),
    updated_at: record?.updated_at.toISOString() ?? null,
  };
}

export function toProfileSummary(profile: Profile): ProfileSummary {
  return {
    artist_name: profile.artist_name,
    avatar_url: profile.avatar_url,
    onboarding_completed: profile.artist_name !== null,
  };
}

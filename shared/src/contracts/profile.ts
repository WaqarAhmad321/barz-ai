import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { timestamp } from "./common.js";
import { endpoint, noContent, ok } from "./http.js";
import { SONG_LANGUAGES, songLanguage, type SongLanguage } from "./songs.js";
import { multiLineText, nameText, uniqueArray } from "./text.js";

export const GENRE_IDS = [
  "desi_hip_hop",
  "boom_bap",
  "trap",
  "drill",
  "old_school",
  "conscious",
  "lofi",
  "rnb",
  "pop_rap",
  "emo_rap",
  "grime",
  "punjabi_rap",
  "sufi_fusion",
  "experimental",
] as const;
type GenreIdValue = (typeof GENRE_IDS)[number];

const GENRE_LABELS: Record<GenreIdValue, string> = {
  desi_hip_hop: "Desi hip-hop",
  boom_bap: "Boom bap",
  trap: "Trap",
  drill: "Drill",
  old_school: "Old school",
  conscious: "Conscious",
  lofi: "Lo-fi",
  rnb: "R&B",
  pop_rap: "Pop rap",
  emo_rap: "Emo rap",
  grime: "Grime",
  punjabi_rap: "Punjabi rap",
  sufi_fusion: "Sufi fusion",
  experimental: "Experimental",
};
export const GENRES: readonly { id: GenreIdValue; label: string }[] = GENRE_IDS.map((id) => ({
  id,
  label: GENRE_LABELS[id],
}));
export const genreId = z.enum(GENRE_IDS).meta({ id: "GenreId" });
export type GenreId = z.infer<typeof genreId>;

const LANGUAGE_LABELS: Record<SongLanguage, string> = {
  roman_urdu: "Roman Urdu",
  english: "English",
  punjabi: "Punjabi",
  urdu: "Urdu (script)",
};
export const LANGUAGES: readonly { id: SongLanguage; label: string }[] = SONG_LANGUAGES.map(
  (id) => ({ id, label: LANGUAGE_LABELS[id] }),
);

export const ARTIST_NAME_MAX = 40;
export const BIO_MAX = 500;
export const BIO_LINE_BREAKS_MAX = 12;
export const CUSTOM_GENRES_MAX = 3;
export const CUSTOM_LANGUAGES_MAX = 2;
export const GENRES_TOTAL_MAX = 8;
export const LANGUAGES_TOTAL_MAX = 6;
const CUSTOM_ENTRY_MIN = 2;
const CUSTOM_ENTRY_MAX = 30;

export const customEntry = nameText({ min: CUSTOM_ENTRY_MIN, max: CUSTOM_ENTRY_MAX })
  .regex(/^[\p{L}\p{M}\p{N} &'.-]+$/u, "Use letters, digits, spaces and - & ' . only.")
  .meta({
    description:
      "NFC, trimmed, inner spaces collapsed, 2–30 characters. An entry matching a list id or label (ignoring case, spaces and hyphens) is saved as that id.",
  });

export const artistName = nameText({ min: 1, max: ARTIST_NAME_MAX });
export const bio = multiLineText({ max: BIO_MAX, max_line_breaks: BIO_LINE_BREAKS_MAX });

export const profile = z
  .object({
    artist_name: z.string().nullable(),
    bio: z.string(),
    genres: z.array(genreId),
    custom_genres: z.array(z.string()),
    languages: z.array(songLanguage).meta({ description: "Ordered; the first is the primary." }),
    custom_languages: z.array(z.string()),
    avatar_url: z.string().nullable().meta({ description: "`/api/v1/files/{file_id}` or null." }),
    updated_at: timestamp
      .nullable()
      .meta({ description: "Null until the profile is first saved." }),
  })
  .meta({ id: "Profile" });
export type Profile = z.infer<typeof profile>;

export const profilePatch = z
  .strictObject({
    artist_name: artistName
      .optional()
      .meta({ description: "Once set it can change but not be cleared." }),
    bio: bio.nullable().optional().meta({ description: "`null` empties it." }),
    genres: uniqueArray(genreId, { max: GENRES_TOTAL_MAX }).nullable().optional(),
    custom_genres: z.array(customEntry).max(CUSTOM_GENRES_MAX).nullable().optional(),
    languages: uniqueArray(songLanguage, { max: LANGUAGES_TOTAL_MAX }).nullable().optional(),
    custom_languages: z.array(customEntry).max(CUSTOM_LANGUAGES_MAX).nullable().optional(),
  })
  .meta({
    id: "ProfilePatch",
    description:
      "JSON Merge Patch. A list replaces the old one in full; `null` empties it. Totals: 8 genres and 6 languages, custom entries included.",
  });
export type ProfilePatch = z.infer<typeof profilePatch>;

export const avatarUpload = z
  .object({
    file: z.string().meta({
      format: "binary",
      description: "JPEG, PNG or WebP, at most 5 MiB, at least 128 × 128 px.",
    }),
  })
  .meta({ id: "AvatarUpload" });

export const profileEndpoints: RouteConfig[] = [
  endpoint({
    module: "profile",
    method: "get",
    path: "/me/profile",
    operationId: "getProfile",
    summary: "Read my profile",
    description: "A new artist gets empty defaults and nothing is written.",
    access: "verified",
    success: { 200: ok("The profile.", profile) },
  }),
  endpoint({
    module: "profile",
    method: "patch",
    path: "/me/profile",
    operationId: "updateProfile",
    summary: "Update my profile",
    description: "The response equals a following GET.",
    access: "verified",
    body: { kind: "merge_patch", schema: profilePatch },
    success: { 200: ok("The saved profile.", profile) },
  }),
  endpoint({
    module: "profile",
    method: "put",
    path: "/me/avatar",
    operationId: "uploadAvatar",
    summary: "Upload or replace my picture",
    description:
      "Stores a 512 × 512 WebP with all metadata removed, upright and centre-cropped; the previous picture is deleted. 20 uploads an hour.",
    access: "verified",
    body: { kind: "multipart", schema: avatarUpload },
    success: { 200: ok("The profile with the new `avatar_url`.", profile) },
    errors: { 400: ["image_too_small", "image_unreadable"], 415: ["unsupported_image_format"] },
  }),
  endpoint({
    module: "profile",
    method: "delete",
    path: "/me/avatar",
    operationId: "deleteAvatar",
    summary: "Remove my picture",
    access: "verified",
    success: { 204: noContent("The picture is removed (or there was none).") },
  }),
];

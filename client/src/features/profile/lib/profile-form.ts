import {
  artistName,
  bio,
  customEntry,
  CUSTOM_GENRES_MAX,
  CUSTOM_LANGUAGES_MAX,
  genreId,
  GENRES_TOTAL_MAX,
  LANGUAGES_TOTAL_MAX,
  songLanguage,
  type Profile,
  type ProfilePatch,
} from "@barz/shared";
import type { FieldPath, UseFormSetError } from "react-hook-form";
import { z } from "zod";
import type { ApiError } from "@/shared/api/api-error";

export const profileForm = z
  .object({
    artist_name: artistName,
    bio,
    genres: z.array(genreId),
    custom_genres: z.array(customEntry).max(CUSTOM_GENRES_MAX),
    languages: z.array(songLanguage),
    custom_languages: z.array(customEntry).max(CUSTOM_LANGUAGES_MAX),
  })
  .refine((values) => values.genres.length + values.custom_genres.length <= GENRES_TOTAL_MAX, {
    path: ["genres"],
    error: `Pick at most ${GENRES_TOTAL_MAX} genres, your own included.`,
  })
  .refine(
    (values) => values.languages.length + values.custom_languages.length <= LANGUAGES_TOTAL_MAX,
    {
      path: ["languages"],
      error: `Pick at most ${LANGUAGES_TOTAL_MAX} languages, your own included.`,
    },
  );
export type ProfileForm = z.infer<typeof profileForm>;
export type ProfileFormField = FieldPath<ProfileForm>;

export const PROFILE_FORM_FIELDS = [
  "artist_name",
  "bio",
  "genres",
  "custom_genres",
  "languages",
  "custom_languages",
] as const satisfies readonly ProfileFormField[];

export const DEFAULT_LANGUAGES: ProfileForm["languages"] = ["roman_urdu", "english"];

export const EMPTY_PROFILE_FORM: ProfileForm = {
  artist_name: "",
  bio: "",
  genres: [],
  custom_genres: [],
  languages: DEFAULT_LANGUAGES,
  custom_languages: [],
};

export function formFromProfile(saved: Profile): ProfileForm {
  return {
    artist_name: saved.artist_name ?? "",
    bio: saved.bio,
    genres: saved.genres,
    custom_genres: saved.custom_genres,
    languages: saved.languages,
    custom_languages: saved.custom_languages,
  };
}

export function patchFromForm(values: ProfileForm): ProfilePatch {
  return { ...values };
}

function isProfileFormField(value: string): value is ProfileFormField {
  return PROFILE_FORM_FIELDS.some((field) => field === value);
}

export function applyProfileErrors(
  error: ApiError,
  setError: UseFormSetError<ProfileForm>,
): boolean {
  let applied = false;
  for (const [key, messages] of Object.entries(error.fieldErrors)) {
    const field = key.split(".")[0] ?? key;
    const message = messages[0];
    if (message !== undefined && isProfileFormField(field)) {
      setError(field, { type: "server", message }, { shouldFocus: !applied });
      applied = true;
    }
  }
  return applied;
}

const AVATAR_MESSAGES: Record<string, string> = {
  unsupported_image_format: "Pictures must be JPG, PNG or WebP",
  file_too_large: "Pictures can be up to 5 MB",
  image_too_small: "Use a picture at least 128 × 128 pixels",
  image_unreadable: "We couldn't read that image",
  quota_exceeded: "Your storage is full",
};

export function avatarErrorMessage(error: ApiError): string | null {
  return error.code === undefined ? null : (AVATAR_MESSAGES[error.code] ?? null);
}

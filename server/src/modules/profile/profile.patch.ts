import {
  GENRES,
  GENRES_TOTAL_MAX,
  LANGUAGES,
  LANGUAGES_TOTAL_MAX,
  type GenreId,
  type ProfilePatch,
  type SongLanguage,
} from "@barz/shared";

export interface ProfileLists {
  genres: GenreId[];
  custom_genres: string[];
  languages: SongLanguage[];
  custom_languages: string[];
}

export interface ProfileFields extends ProfileLists {
  artist_name: string;
  bio: string;
}

export interface ProfileChanges {
  set: Partial<ProfileFields>;
  errors: Record<string, string[]>;
}

interface ListEntry<Id extends string> {
  id: Id;
  label: string;
}

const IGNORED_IN_MATCH = /[\s_\-()]/gu;

export function matchKey(text: string): string {
  return text.toLowerCase().replace(IGNORED_IN_MATCH, "");
}

export function listIdFor<Id extends string>(
  entry: string,
  list: readonly ListEntry<Id>[],
): Id | null {
  const key = matchKey(entry);
  const match = list.find((item) => matchKey(item.id) === key || matchKey(item.label) === key);
  return match?.id ?? null;
}

interface MergedList<Id extends string> {
  ids: Id[];
  custom: string[];
}

// Custom entries that name a list entry become that id; repeats (case-insensitive) are dropped.
export function mergeCustomEntries<Id extends string>(
  ids: readonly Id[],
  custom: readonly string[],
  list: readonly ListEntry<Id>[],
): MergedList<Id> {
  const merged: MergedList<Id> = { ids: [...ids], custom: [] };
  const seen = new Set<string>();
  for (const entry of custom) {
    const id = listIdFor(entry, list);
    if (id !== null) {
      if (!merged.ids.includes(id)) {
        merged.ids.push(id);
      }
      continue;
    }
    const folded = entry.toLowerCase();
    if (!seen.has(folded)) {
      seen.add(folded);
      merged.custom.push(entry);
    }
  }
  return merged;
}

interface ListPair<Id extends string> {
  ids: Id[] | null | undefined;
  custom: string[] | null | undefined;
  current_ids: Id[];
  current_custom: string[];
  list: readonly ListEntry<Id>[];
}

function resolvePair<Id extends string>(pair: ListPair<Id>): MergedList<Id> | null {
  if (pair.ids === undefined && pair.custom === undefined) {
    return null;
  }
  const ids = pair.ids === undefined ? pair.current_ids : (pair.ids ?? []);
  const custom = pair.custom === undefined ? pair.current_custom : (pair.custom ?? []);
  return mergeCustomEntries(ids, custom, pair.list);
}

export function resolveProfilePatch(current: ProfileLists, patch: ProfilePatch): ProfileChanges {
  const changes: ProfileChanges = { set: {}, errors: {} };
  if (patch.artist_name !== undefined) {
    changes.set.artist_name = patch.artist_name;
  }
  if (patch.bio !== undefined) {
    changes.set.bio = patch.bio ?? "";
  }
  const genres = resolvePair({
    ids: patch.genres,
    custom: patch.custom_genres,
    current_ids: current.genres,
    current_custom: current.custom_genres,
    list: GENRES,
  });
  if (genres !== null) {
    if (genres.ids.length + genres.custom.length > GENRES_TOTAL_MAX) {
      changes.errors.genres = [
        `Pick at most ${String(GENRES_TOTAL_MAX)} genres, your own included.`,
      ];
    }
    changes.set.genres = genres.ids;
    changes.set.custom_genres = genres.custom;
  }
  const languages = resolvePair({
    ids: patch.languages,
    custom: patch.custom_languages,
    current_ids: current.languages,
    current_custom: current.custom_languages,
    list: LANGUAGES,
  });
  if (languages !== null) {
    if (languages.ids.length + languages.custom.length > LANGUAGES_TOTAL_MAX) {
      changes.errors.languages = [
        `Pick at most ${String(LANGUAGES_TOTAL_MAX)} languages, your own included.`,
      ];
    }
    changes.set.languages = languages.ids;
    changes.set.custom_languages = languages.custom;
  }
  return changes;
}

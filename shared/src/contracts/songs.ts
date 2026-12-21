import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { objectId, pageOf, paginationQuery, rangeOrdered, timestamp } from "./common.js";
import { created, endpoint, noContent, ok } from "./http.js";
import { beatBpm, musicalKey } from "./music.js";
import {
  codePointLength,
  commaList,
  lineText,
  multiLineText,
  nameText,
  queryBoolean,
  blankAsNull,
  singleLineVerbatim,
  uniqueArray,
} from "./text.js";

export const SONG_MOODS = [
  "introspective",
  "aggressive",
  "emotional",
  "storytelling",
  "experimental",
  "hype",
  "romantic",
  "dark",
  "motivational",
  "chill",
  "playful",
  "melancholic",
] as const;
export const songMood = z.enum(SONG_MOODS).meta({ id: "SongMood" });
export type SongMood = z.infer<typeof songMood>;

export const SONG_LANGUAGES = ["roman_urdu", "english", "punjabi", "urdu"] as const;
export const songLanguage = z.enum(SONG_LANGUAGES).meta({ id: "SongLanguage" });
export type SongLanguage = z.infer<typeof songLanguage>;

export const LANGUAGE_BALANCES = ["mostly_urdu", "balanced", "mostly_english"] as const;
export const languageBalance = z.enum(LANGUAGE_BALANCES).meta({ id: "LanguageBalance" });

export const SONG_STATUSES = ["idea", "writing", "recording", "mixing", "finished"] as const;
export const songStatus = z.enum(SONG_STATUSES).meta({ id: "SongStatus" });
export type SongStatus = z.infer<typeof songStatus>;

export const STATUS_SOURCES = ["auto", "artist"] as const;
export const statusSource = z.enum(STATUS_SOURCES);

export const SECTION_TYPES = [
  "intro",
  "verse",
  "pre_hook",
  "hook",
  "chorus",
  "bridge",
  "outro",
  "other",
] as const;
export const sectionType = z.enum(SECTION_TYPES).meta({ id: "SectionType" });
export type SectionType = z.infer<typeof sectionType>;

export const NEXT_STEPS = [
  "describe_idea",
  "write_lyrics",
  "pick_beat",
  "record_take",
  "mix",
  "master",
  "mark_finished",
] as const;
export const nextStep = z.enum(NEXT_STEPS).meta({ id: "NextStep" });

// The write step of the progress formula (dashboard FR-DASH-03) is met at one verse of bars.
export const WRITE_LYRICS_MIN_BARS = 16;

export const VERSION_REASONS = [
  "manual",
  "finished",
  "before_restore",
  "ai_accept",
  "take",
  "before_import",
] as const;
export const versionReason = z.enum(VERSION_REASONS).meta({ id: "VersionReason" });
export type VersionReason = z.infer<typeof versionReason>;

export const SONG_SORTS = ["recent", "created", "title", "progress"] as const;

export const SONG_TITLE_MAX = 120;
export const SONG_LIMIT = 500;
export const BRIEF_BPM_MIN = 40;
export const BRIEF_BPM_MAX = 220;
export const BRIEF_MOODS_MAX = 3;
export const BRIEF_LANGUAGES_MAX = 4;
export const BRIEF_THEME_MAX = 200;
const BRIEF_TONE_MAX = 120;
const BRIEF_STORY_MAX = 2000;
const BRIEF_NOTES_MAX = 5000;
export const DRAFT_SECTIONS_MAX = 40;
export const DRAFT_BARS_PER_SECTION_MAX = 64;
export const DRAFT_BARS_MAX = 400;
export const DRAFT_CHARACTERS_MAX = 60_000;
export const BAR_TEXT_MAX = 300;
export const SECTION_LABEL_MAX = 40;
export const VERSION_NAME_MAX = 80;
export const NAMED_VERSIONS_MAX = 200;
const SEARCH_MIN = 2;
const SEARCH_MAX = 100;
const SONG_TYPES_FILTER_MAX = 5;

export const draftId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,36}$/, "Must be 8–36 letters, digits, `_` or `-`.")
  .meta({ id: "DraftId", description: "A section or bar id, stable across edits and moves." });

export const barText = singleLineVerbatim({ max: BAR_TEXT_MAX }).meta({
  description:
    "One line of lyrics, NFC-normalised, stored as sent; line breaks, control, direction and invisible characters are refused.",
});

export const bar = z.strictObject({ id: draftId, text: barText }).meta({ id: "Bar" });
export type Bar = z.infer<typeof bar>;

export const sectionLabel = singleLineVerbatim({ max: SECTION_LABEL_MAX });

export const section = z
  .strictObject({
    id: draftId,
    type: sectionType,
    label: sectionLabel.meta({
      description: 'Blank shows as the type and its number ("Verse 2").',
    }),
    bars: z.array(bar).max(DRAFT_BARS_PER_SECTION_MAX),
  })
  .meta({ id: "Section" });
export type Section = z.infer<typeof section>;

interface DraftShape {
  sections: { id: string; bars: { id: string; text: string }[] }[];
}

function checkDraftBounds(draft: DraftShape, ctx: z.RefinementCtx): void {
  const seen = new Set<string>();
  let barCount = 0;
  let characterCount = 0;
  const claim = (id: string, path: (string | number)[]) => {
    if (seen.has(id)) {
      ctx.addIssue({ code: "custom", path, message: "Must be unique in the draft." });
    }
    seen.add(id);
  };
  draft.sections.forEach((draftSection, sectionIndex) => {
    claim(draftSection.id, ["sections", sectionIndex, "id"]);
    draftSection.bars.forEach((draftBar, barIndex) => {
      claim(draftBar.id, ["sections", sectionIndex, "bars", barIndex, "id"]);
      barCount += 1;
      characterCount += codePointLength(draftBar.text);
    });
  });
  if (barCount > DRAFT_BARS_MAX) {
    ctx.addIssue({
      code: "custom",
      path: ["sections"],
      message: `A draft holds at most ${DRAFT_BARS_MAX} bars.`,
    });
  }
  if (characterCount > DRAFT_CHARACTERS_MAX) {
    ctx.addIssue({
      code: "custom",
      path: ["sections"],
      message: `A draft holds at most ${DRAFT_CHARACTERS_MAX} characters of bar text.`,
    });
  }
}

export const draft = z
  .strictObject({ sections: z.array(section).max(DRAFT_SECTIONS_MAX) })
  .superRefine(checkDraftBounds)
  .meta({
    id: "Draft",
    description: `At most ${DRAFT_SECTIONS_MAX} sections, ${DRAFT_BARS_PER_SECTION_MAX} bars a section, ${DRAFT_BARS_MAX} bars and ${DRAFT_CHARACTERS_MAX} characters in total; ids unique across sections and bars.`,
  });
export type Draft = z.infer<typeof draft>;

export const draftStats = z
  .object({
    section_count: z.number().int().min(0),
    bar_count: z.number().int().min(0).meta({ description: "Non-empty bars." }),
    word_count: z.number().int().min(0),
  })
  .meta({ id: "DraftStats" });
export type DraftStats = z.infer<typeof draftStats>;

export const revision = z.number().int().min(0);

const moods = uniqueArray(songMood, { max: BRIEF_MOODS_MAX });
const briefBpm = z.number().int().min(BRIEF_BPM_MIN).max(BRIEF_BPM_MAX);
const languageList = uniqueArray(songLanguage, { min: 1, max: BRIEF_LANGUAGES_MAX });

export const languageMix = z
  .object({ languages: languageList, balance: languageBalance })
  .meta({ id: "LanguageMix" });
export type LanguageMix = z.infer<typeof languageMix>;

export const brief = z
  .object({
    theme: z.string().nullable(),
    moods: z.array(songMood),
    tone: z.string().nullable(),
    story: z.string().nullable(),
    notes: z.string().nullable(),
    bpm_min: briefBpm.nullable(),
    bpm_max: briefBpm.nullable(),
    language_mix: languageMix,
  })
  .meta({ id: "Brief" });
export type Brief = z.infer<typeof brief>;

// The idea step of the progress formula (dashboard FR-DASH-03): the brief says what the song is.
export function ideaDescribed(value: Pick<Brief, "theme" | "story" | "notes">): boolean {
  return value.theme !== null || value.story !== null || value.notes !== null;
}

interface BpmRange {
  bpm_min?: number | null | undefined;
  bpm_max?: number | null | undefined;
}

function bpmRangeOrdered({ bpm_min, bpm_max }: BpmRange): boolean {
  return rangeOrdered(bpm_min, bpm_max);
}

const BPM_ORDER_ISSUE = { path: ["bpm_min"], error: "Must not be above bpm_max." };

const BLANK_NOTE = "Empty or whitespace-only text is stored as null.";

const briefFields = {
  theme: blankAsNull(lineText({ max: BRIEF_THEME_MAX })).meta({ description: BLANK_NOTE }),
  moods,
  tone: blankAsNull(lineText({ max: BRIEF_TONE_MAX })).meta({ description: BLANK_NOTE }),
  story: blankAsNull(multiLineText({ max: BRIEF_STORY_MAX })).meta({ description: BLANK_NOTE }),
  notes: blankAsNull(multiLineText({ max: BRIEF_NOTES_MAX })).meta({ description: BLANK_NOTE }),
  bpm_min: briefBpm,
  bpm_max: briefBpm,
};

export const briefInput = z
  .strictObject({
    theme: briefFields.theme.optional(),
    moods: briefFields.moods.optional(),
    tone: briefFields.tone.optional(),
    story: briefFields.story.optional(),
    notes: briefFields.notes.optional(),
    bpm_min: briefFields.bpm_min.optional(),
    bpm_max: briefFields.bpm_max.optional(),
    language_mix: languageMix.optional(),
  })
  .refine(bpmRangeOrdered, BPM_ORDER_ISSUE)
  .meta({ id: "BriefInput" });
export type BriefInput = z.infer<typeof briefInput>;

export const briefPatch = z
  .strictObject({
    theme: briefFields.theme.nullable().optional(),
    moods: briefFields.moods
      .nullable()
      .optional()
      .meta({ description: "`null` empties the list." }),
    tone: briefFields.tone.nullable().optional(),
    story: briefFields.story.nullable().optional(),
    notes: briefFields.notes.nullable().optional(),
    bpm_min: briefFields.bpm_min.nullable().optional(),
    bpm_max: briefFields.bpm_max.nullable().optional(),
    language_mix: z
      .strictObject({ languages: languageList.optional(), balance: languageBalance.optional() })
      .optional(),
  })
  .refine(bpmRangeOrdered, BPM_ORDER_ISSUE)
  .meta({
    id: "BriefPatch",
    description: "JSON Merge Patch: an absent field is unchanged, `null` clears it.",
  });
export type BriefPatch = z.infer<typeof briefPatch>;

export const songTitle = lineText({ min: 1, max: SONG_TITLE_MAX });

export const milestones = z
  .object({ has_main_take: z.boolean(), has_mix: z.boolean(), has_master: z.boolean() })
  .meta({ id: "SongMilestones" });

export const songBeat = z
  .object({
    id: objectId,
    title: z.string(),
    bpm: beatBpm.nullable(),
    key: musicalKey.nullable(),
    archived_at: timestamp.nullable(),
  })
  .meta({ id: "SongBeat", description: "The linked beat's effective BPM and key." });
export type SongBeat = z.infer<typeof songBeat>;

const progress = z.number().int().min(0).max(100);

export const songDetail = z
  .object({
    id: objectId,
    title: z.string(),
    brief,
    status: songStatus,
    status_source: statusSource,
    milestones,
    progress,
    next_step: nextStep.nullable(),
    beat: songBeat.nullable(),
    revision,
    draft_stats: draftStats,
    draft_updated_at: timestamp.nullable(),
    archived_at: timestamp.nullable(),
    activity_at: timestamp,
    created_at: timestamp,
    updated_at: timestamp,
  })
  .meta({ id: "Song" });
export type SongDetail = z.infer<typeof songDetail>;

export const songPatchResult = songDetail
  .extend({
    finished_version_id: objectId.nullable().optional().meta({
      description:
        'Present when the status was set to `finished`: the "Finished" version, or null at the named-version cap.',
    }),
  })
  .meta({ id: "SongPatchResult" });
export type SongPatchResult = z.infer<typeof songPatchResult>;

export const songSummary = z
  .object({
    id: objectId,
    title: z.string(),
    status: songStatus,
    progress,
    next_step: nextStep.nullable(),
    milestones,
    stats: draftStats,
    moods: z.array(songMood),
    theme: z.string().nullable(),
    beat: songBeat.nullable(),
    archived_at: timestamp.nullable(),
    activity_at: timestamp,
    created_at: timestamp,
    updated_at: timestamp,
  })
  .meta({ id: "SongSummary" });
export type SongSummary = z.infer<typeof songSummary>;

export const songPage = pageOf(songSummary).meta({ id: "SongPage" });
export type SongPage = z.infer<typeof songPage>;

export const songListQuery = paginationQuery.extend({
  status: commaList(songStatus, SONG_TYPES_FILTER_MAX)
    .optional()
    .meta({ description: "Comma-separated statuses, any of." }),
  archived: queryBoolean.default(false),
  q: lineText({ min: SEARCH_MIN, max: SEARCH_MAX }).optional().meta({
    description: "Case-insensitive text in the title, theme, tone or any bar; matched literally.",
  }),
  sort: z.enum(SONG_SORTS).default("recent"),
});
export type SongListQuery = z.infer<typeof songListQuery>;

export const songCreateRequest = z
  .strictObject({ title: songTitle.optional(), brief: briefInput.optional() })
  .meta({ id: "SongCreateRequest" });
export type SongCreateRequest = z.infer<typeof songCreateRequest>;

export const songPatchRequest = z
  .strictObject({
    title: songTitle.optional(),
    brief: briefPatch.optional(),
    status: songStatus.optional(),
    beat_id: objectId.nullable().optional().meta({ description: "`null` unlinks the beat." }),
    archived: z.boolean().optional(),
  })
  .meta({ id: "SongPatchRequest", description: "JSON Merge Patch; `title` can't be cleared." });
export type SongPatchRequest = z.infer<typeof songPatchRequest>;

export const songParams = z.object({ song_id: objectId });
export const versionParams = z.object({ song_id: objectId, version_id: objectId });

export const draftState = z
  .object({
    draft,
    revision,
    draft_updated_at: timestamp.nullable(),
    stats: draftStats,
  })
  .meta({ id: "DraftState" });
export type DraftState = z.infer<typeof draftState>;

export const draftSaveRequest = z
  .strictObject({ base_revision: revision, draft })
  .meta({ id: "DraftSaveRequest" });
export type DraftSaveRequest = z.infer<typeof draftSaveRequest>;

export const draftSaved = z
  .object({ revision, draft_updated_at: timestamp, stats: draftStats })
  .meta({ id: "DraftSaved" });
export type DraftSaved = z.infer<typeof draftSaved>;

export const draftConflictCurrent = z
  .object({ revision, draft, draft_updated_at: timestamp.nullable() })
  .meta({ id: "DraftConflictCurrent" });
export type DraftConflictCurrent = z.infer<typeof draftConflictCurrent>;

const revisionOnlyCurrent = z.object({ revision });

export const versionContext = z
  .object({
    restored_from_version_id: objectId.optional(),
    suggestion_id: objectId.optional(),
    suggestion_kind: z.string().max(32).optional(),
  })
  .meta({ id: "VersionContext" });

export const versionSummary = z
  .object({
    id: objectId,
    number: z.number().int().min(1),
    name: z.string().nullable(),
    reason: versionReason,
    context: versionContext.nullable(),
    pinned_by_take: z.boolean(),
    stats: draftStats,
    created_at: timestamp,
  })
  .meta({ id: "VersionSummary" });
export type VersionSummary = z.infer<typeof versionSummary>;

export const versionDetail = versionSummary
  .extend({ draft, draft_revision: revision })
  .meta({ id: "Version" });
export type VersionDetail = z.infer<typeof versionDetail>;

export const versionPage = pageOf(versionSummary).meta({ id: "VersionPage" });
export type VersionPage = z.infer<typeof versionPage>;

export const versionName = nameText({ min: 1, max: VERSION_NAME_MAX });

export const versionCreateRequest = z
  .strictObject({ name: versionName, base_revision: revision })
  .meta({ id: "VersionCreateRequest" });
export type VersionCreateRequest = z.infer<typeof versionCreateRequest>;

export const versionPatchRequest = z
  .strictObject({
    name: versionName.nullable().optional().meta({
      description: "`null` clears the name, allowed only on automatic versions.",
    }),
  })
  .meta({ id: "VersionPatchRequest" });
export type VersionPatchRequest = z.infer<typeof versionPatchRequest>;

export const restoreRequest = z
  .strictObject({ base_revision: revision })
  .meta({ id: "RestoreRequest" });
export type RestoreRequest = z.infer<typeof restoreRequest>;

export const restoreResult = z
  .object({ draft, revision, snapshot_version_id: objectId })
  .meta({ id: "RestoreResult" });
export type RestoreResult = z.infer<typeof restoreResult>;

export const purgeSongJobPayload = z.strictObject({ song_id: objectId });
export type PurgeSongJobPayload = z.infer<typeof purgeSongJobPayload>;

const REVISION_CONFLICT_NOTE =
  "`revision_conflict` carries `current` with the stored revision; nothing is written.";

export const songsEndpoints: RouteConfig[] = [
  endpoint({
    module: "songs",
    method: "get",
    path: "/songs",
    operationId: "listSongs",
    summary: "List, search, filter and sort songs",
    description:
      "Every sort breaks ties by id. Archived songs only with `archived=true`. Never carries drafts.",
    access: "verified",
    query: songListQuery,
    success: { 200: ok("A page of songs.", songPage) },
  }),
  endpoint({
    module: "songs",
    method: "post",
    path: "/songs",
    operationId: "createSong",
    summary: "Create a song",
    description:
      'Title defaults to "Untitled song", status `idea`, an empty draft at revision 0, language mix Roman Urdu and English, balanced.',
    access: "verified",
    body: { kind: "json", schema: songCreateRequest },
    success: { 201: created("The new song.", songDetail) },
    errors: { 409: ["song_limit_reached"] },
  }),
  endpoint({
    module: "songs",
    method: "get",
    path: "/songs/{song_id}",
    operationId: "getSong",
    summary: "Song detail",
    access: "verified",
    params: songParams,
    success: { 200: ok("The song without its draft.", songDetail) },
  }),
  endpoint({
    module: "songs",
    method: "patch",
    path: "/songs/{song_id}",
    operationId: "updateSong",
    summary: "Update title, brief, status, beat or archived",
    description:
      'Sets only the fields it carries. Setting `status` makes it the artist\'s; `finished` saves a "Finished" version.',
    access: "verified",
    params: songParams,
    body: { kind: "merge_patch", schema: songPatchRequest },
    success: { 200: ok("The updated song.", songPatchResult) },
    errors: { 404: ["beat_not_found"], 409: ["beat_unavailable"] },
    error_notes: {
      404: "`beat_not_found`: the beat isn't in the artist's library; the song is unchanged.",
      409: "`beat_unavailable`: the beat is archived or not ready yet.",
    },
  }),
  endpoint({
    module: "songs",
    method: "delete",
    path: "/songs/{song_id}",
    operationId: "deleteSong",
    summary: "Delete a song and purge what was made for it",
    description:
      "Hides the song everywhere at once, then a purge job, exempt from the per-user job cap, removes its versions, takes, mixes and chat; beats stay. A repeat delete is 204.",
    access: "verified",
    params: songParams,
    success: { 204: noContent("The song is deleted.") },
  }),
  endpoint({
    module: "songs",
    method: "post",
    path: "/songs/{song_id}/copies",
    operationId: "copySong",
    summary: "Duplicate a song",
    description:
      'Copies title (with " (copy)"), brief, draft, beat and language mix; no versions, takes, chat or mix.',
    access: "verified",
    params: songParams,
    success: { 201: created("The copy.", songDetail) },
    errors: { 409: ["song_limit_reached"] },
  }),
  endpoint({
    module: "songs",
    method: "get",
    path: "/songs/{song_id}/draft",
    operationId: "getDraft",
    summary: "Current draft and revision",
    access: "verified",
    params: songParams,
    success: { 200: ok("The draft.", draftState) },
  }),
  endpoint({
    module: "songs",
    method: "put",
    path: "/songs/{song_id}/draft",
    operationId: "saveDraft",
    summary: "Autosave the draft",
    description:
      "Replaces the whole draft when `base_revision` is current; the stored draft equals the sent one.",
    access: "verified",
    params: songParams,
    body: { kind: "json", schema: draftSaveRequest },
    success: { 200: ok("Saved.", draftSaved) },
    errors: { 409: ["revision_conflict"] },
    problem_extensions: { 409: { current: draftConflictCurrent } },
    error_notes: {
      409: "`revision_conflict` carries `current` (revision, draft, draft_updated_at) for a three-way merge; nothing is written.",
    },
  }),
  endpoint({
    module: "songs",
    method: "get",
    path: "/songs/{song_id}/versions",
    operationId: "listVersions",
    summary: "Version summaries, newest first",
    access: "verified",
    params: songParams,
    query: paginationQuery,
    success: { 200: ok("A page of versions.", versionPage) },
  }),
  endpoint({
    module: "songs",
    method: "post",
    path: "/songs/{song_id}/versions",
    operationId: "createVersion",
    summary: "Save a named version",
    description: "Snapshots the draft at `base_revision`; the draft is unchanged.",
    access: "verified",
    params: songParams,
    body: { kind: "json", schema: versionCreateRequest },
    success: { 201: created("The version.", versionSummary) },
    errors: { 409: ["revision_conflict", "version_limit_reached"] },
    problem_extensions: { 409: { current: revisionOnlyCurrent.optional() } },
    error_notes: { 409: REVISION_CONFLICT_NOTE },
  }),
  endpoint({
    module: "songs",
    method: "get",
    path: "/songs/{song_id}/versions/{version_id}",
    operationId: "getVersion",
    summary: "One version with its draft",
    access: "verified",
    params: versionParams,
    success: { 200: ok("The version.", versionDetail) },
  }),
  endpoint({
    module: "songs",
    method: "patch",
    path: "/songs/{song_id}/versions/{version_id}",
    operationId: "renameVersion",
    summary: "Name or rename a version",
    description:
      "Naming an automatic version keeps it forever; clearing the name makes it rolling again.",
    access: "verified",
    params: versionParams,
    body: { kind: "merge_patch", schema: versionPatchRequest },
    success: { 200: ok("The version.", versionSummary) },
    errors: { 409: ["version_limit_reached"] },
  }),
  endpoint({
    module: "songs",
    method: "delete",
    path: "/songs/{song_id}/versions/{version_id}",
    operationId: "deleteVersion",
    summary: "Delete a version",
    access: "verified",
    params: versionParams,
    success: { 204: noContent("The version is deleted.") },
    errors: { 409: ["version_in_use"] },
    error_notes: { 409: "`version_in_use`: a take is pinned to it." },
  }),
  endpoint({
    module: "songs",
    method: "post",
    path: "/songs/{song_id}/versions/{version_id}/restore",
    operationId: "restoreVersion",
    summary: "Restore a version",
    description:
      "In one transaction: snapshots the current draft as `before_restore`, makes the version's draft current and bumps the revision.",
    access: "verified",
    params: versionParams,
    body: { kind: "json", schema: restoreRequest },
    success: { 200: ok("The restored draft.", restoreResult) },
    errors: { 409: ["revision_conflict"] },
    problem_extensions: { 409: { current: revisionOnlyCurrent } },
    error_notes: { 409: REVISION_CONFLICT_NOTE },
  }),
];

import {
  draft as draftSchema,
  purgeSongJobPayload,
  SONG_LIMIT,
  SONG_TITLE_MAX,
  type Brief,
  type BriefPatch,
  type Draft,
  type DraftSaved,
  type DraftSaveRequest,
  type DraftState,
  type SongBeat,
  type SongCreateRequest,
  type SongDetail,
  type SongListQuery,
  type SongPage,
  type SongPatchRequest,
  type SongPatchResult,
  type SongStatus,
} from "@barz/shared";
import { z } from "zod";
import { ConflictError, NotFoundError, ValidationError } from "../../core/http/errors.js";
import { escapeRegex } from "../../core/text/regex.js";
import { EMPTY_DRAFT, hasText } from "./draft.js";
import { beatLibraryOf, songDataDeletersOf } from "./links.js";
import type { NewSection } from "./pocket.js";
import type { Milestones } from "./progress.js";
import { toSongDetail, toSongSummary } from "./songs.dto.js";
import { applyToDraft } from "./suggestions.js";
import { autoAdvance, derive, statusPush, type SongsContext } from "./song-state.js";
import {
  sortValueOf,
  type ListPage,
  type SongRecord,
  type SongWithDraft,
  type SortValue,
} from "./songs.repository.js";
import { revisionConflict, songNotFound, type VersionsService } from "./versions.service.js";

const DEFAULT_TITLE = "Untitled song";
const COPY_SUFFIX = " (copy)";
const TOMBSTONE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const PURGE_TIMEOUT_MS = 2 * 60 * 1000;
const PURGE_ATTEMPTS = 5;
const PURGE_CONCURRENCY = 2;
const CURSOR_ID = /^[0-9a-f]{24}$/u;

const DEFAULT_LANGUAGE_MIX: Brief["language_mix"] = {
  languages: ["roman_urdu", "english"],
  balance: "balanced",
};

const NO_MILESTONES: Milestones = { has_main_take: false, has_mix: false, has_master: false };

function songLimit(): ConflictError {
  return new ConflictError(
    "song_limit_reached",
    `Your studio holds at most ${String(SONG_LIMIT)} songs. Delete one you no longer need first.`,
  );
}

function draftWith(section: NewSection): Draft {
  const { draft } = applyToDraft(EMPTY_DRAFT, {
    kind: "insert_sections",
    after_section_id: null,
    sections: [{ ...section, bars: section.bars.map((text) => ({ text })) }],
  });
  return draftSchema.parse(draft);
}

function cutTitle(title: string): string {
  return Array.from(title).slice(0, SONG_TITLE_MAX).join("");
}

function encodeListCursor(value: SortValue, id: string): string {
  return Buffer.from(JSON.stringify([value, id]), "utf8").toString("base64url");
}

const listCursor = z.tuple([z.union([z.string(), z.number().int()]), z.string().regex(CURSOR_ID)]);

function decodeListCursor(cursor: string, sort: SongListQuery["sort"]) {
  const invalid = () =>
    new ValidationError({ cursor: ["Must be a cursor returned by a previous page."] });
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw invalid();
  }
  const parsed = listCursor.safeParse(raw);
  if (!parsed.success || (sort === "title") !== (typeof parsed.data[0] === "string")) {
    throw invalid();
  }
  const [value, id] = parsed.data;
  return { value, id };
}

// JSON Merge Patch on the brief: an absent field stays, null clears, moods null empties.
function mergeBrief(
  current: Brief,
  patch: BriefPatch,
): { brief: Brief; set: Record<string, unknown> } {
  const set: Record<string, unknown> = {};
  const brief: Brief = { ...current, language_mix: { ...current.language_mix } };
  const scalar = ["theme", "tone", "story", "notes", "bpm_min", "bpm_max"] as const;
  for (const field of scalar) {
    const value = patch[field];
    if (value !== undefined) {
      Object.assign(brief, { [field]: value });
      set[`brief.${field}`] = value;
    }
  }
  if (patch.moods !== undefined) {
    brief.moods = patch.moods ?? [];
    set["brief.moods"] = brief.moods;
  }
  if (patch.language_mix?.languages !== undefined) {
    brief.language_mix.languages = patch.language_mix.languages;
    set["brief.language_mix.languages"] = patch.language_mix.languages;
  }
  if (patch.language_mix?.balance !== undefined) {
    brief.language_mix.balance = patch.language_mix.balance;
    set["brief.language_mix.balance"] = patch.language_mix.balance;
  }
  if (brief.bpm_min !== null && brief.bpm_max !== null && brief.bpm_min > brief.bpm_max) {
    throw new ValidationError({ "brief.bpm_min": ["Must not be above bpm_max."] });
  }
  return { brief, set };
}

export function createSongsService(ctx: SongsContext, versionsService: VersionsService) {
  const { core, songs, versions } = ctx;

  async function beatsFor(userId: string, records: readonly SongRecord[]) {
    const library = beatLibraryOf(core);
    const ids = [
      ...new Set(records.flatMap((song) => (song.beat_id === null ? [] : [song.beat_id]))),
    ];
    if (library === null || ids.length === 0) {
      return new Map<string, SongBeat>();
    }
    return library.getBeatSummaries(userId, ids);
  }

  async function detailOf(userId: string, song: SongRecord): Promise<SongDetail> {
    const beats = await beatsFor(userId, [song]);
    return toSongDetail(song, song.beat_id === null ? null : (beats.get(song.beat_id) ?? null));
  }

  async function liveWithDraft(userId: string, songId: string): Promise<SongWithDraft> {
    const song = await songs.findLiveWithDraft(userId, songId);
    if (song === null) {
      throw songNotFound();
    }
    return song;
  }

  async function checkBeat(userId: string, beatId: string): Promise<void> {
    const library = beatLibraryOf(core);
    const beat = library === null ? null : await library.findBeat(userId, beatId);
    if (beat === null) {
      throw new NotFoundError("That beat isn't in your library.", "beat_not_found");
    }
    if (beat.status !== "ready") {
      throw new ConflictError(
        "beat_unavailable",
        beat.status === "archived"
          ? "That beat is archived. Unarchive it to use it in a song."
          : "That beat is still being processed. Try again when it's ready.",
      );
    }
  }

  async function insertSong(
    userId: string,
    fields: { title: string; brief: Brief; draft: SongWithDraft["draft"]; beat_id: string | null },
  ): Promise<SongWithDraft> {
    if ((await songs.countLive(userId)) >= SONG_LIMIT) {
      throw songLimit();
    }
    const status: SongStatus = hasText(fields.draft) ? "writing" : "idea";
    return songs.insert(userId, {
      ...fields,
      status,
      ...derive({ ...fields, status, milestones: NO_MILESTONES }),
      now: core.clock.now(),
    });
  }

  function registerPurgeJob(): void {
    core.jobs.register("purge_song", {
      payload_schema: purgeSongJobPayload,
      concurrency: PURGE_CONCURRENCY,
      timeout_ms: PURGE_TIMEOUT_MS,
      max_attempts: PURGE_ATTEMPTS,
      async handler({ song_id }, jobCtx) {
        const userId = jobCtx.owner_id;
        if (userId === null) {
          return undefined;
        }
        const now = core.clock.now();
        await songs.markDeleted(userId, song_id, now);
        for (const deleter of songDataDeletersOf(core)) {
          await deleter(userId, song_id);
        }
        await versions.deleteForSong(userId, song_id);
        await songs.wipeToTombstone(
          userId,
          song_id,
          new Date(now.getTime() + TOMBSTONE_DAYS * DAY_MS),
        );
        return undefined;
      },
    });
  }

  async function setMilestones(
    userId: string,
    songId: string,
    patch: Partial<Milestones>,
  ): Promise<void> {
    await core.withTransaction(async (session) => {
      const song = await songs.findLiveWithDraft(userId, songId);
      if (song === null) {
        throw songNotFound();
      }
      const milestones = { ...song.milestones, ...patch };
      const now = core.clock.now();
      const advance = autoAdvance(song, { draft: song.draft, milestones }, now);
      const status = advance?.status ?? song.status;
      await songs.update(
        userId,
        songId,
        {
          set: {
            milestones,
            status,
            ...derive({ ...song, milestones, status }),
            activity_at: now > song.activity_at ? now : song.activity_at,
            updated_at: now,
          },
          ...(advance === null ? {} : { push: advance.push }),
        },
        session,
      );
    });
  }

  return {
    registerPurgeJob,
    setMilestones,
    liveWithDraft,

    async create(
      userId: string,
      request: SongCreateRequest,
      firstSection?: NewSection,
    ): Promise<SongDetail> {
      const input = request.brief ?? {};
      const brief: Brief = {
        theme: input.theme ?? null,
        moods: input.moods ?? [],
        tone: input.tone ?? null,
        story: input.story ?? null,
        notes: input.notes ?? null,
        bpm_min: input.bpm_min ?? null,
        bpm_max: input.bpm_max ?? null,
        language_mix: input.language_mix ?? DEFAULT_LANGUAGE_MIX,
      };
      const song = await insertSong(userId, {
        title: request.title ?? DEFAULT_TITLE,
        brief,
        draft: firstSection === undefined ? EMPTY_DRAFT : draftWith(firstSection),
        beat_id: null,
      });
      return detailOf(userId, song);
    },

    async list(userId: string, query: SongListQuery): Promise<SongPage> {
      const page: ListPage = {
        status: query.status,
        archived: query.archived,
        q: query.q === undefined ? undefined : escapeRegex(query.q.normalize("NFC").toLowerCase()),
        sort: query.sort,
        limit: query.limit + 1,
        after: query.cursor === undefined ? null : decodeListCursor(query.cursor, query.sort),
      };
      const rows = await songs.list(userId, page);
      const items = rows.slice(0, query.limit);
      const beats = await beatsFor(userId, items);
      const last = items.at(-1);
      return {
        items: items.map((song) =>
          toSongSummary(song, song.beat_id === null ? null : (beats.get(song.beat_id) ?? null)),
        ),
        next_cursor:
          rows.length > query.limit && last !== undefined
            ? encodeListCursor(sortValueOf(last, query.sort), last.id)
            : null,
      };
    },

    async get(userId: string, songId: string): Promise<SongDetail> {
      const song = await songs.findLive(userId, songId);
      if (song === null) {
        throw songNotFound();
      }
      return detailOf(userId, song);
    },

    async update(
      userId: string,
      songId: string,
      request: SongPatchRequest,
    ): Promise<SongPatchResult> {
      if (request.beat_id !== undefined && request.beat_id !== null) {
        await checkBeat(userId, request.beat_id);
      }
      const result = await core.withTransaction(async (session) => {
        const song = await liveWithDraft(userId, songId);
        const now = core.clock.now();
        const set: Record<string, unknown> = {};
        let push: Record<string, unknown> | undefined;
        const next = { ...song };
        if (request.title !== undefined) {
          next.title = request.title;
          set.title = request.title;
        }
        if (request.brief !== undefined) {
          const merged = mergeBrief(song.brief, request.brief);
          next.brief = merged.brief;
          Object.assign(set, merged.set);
        }
        if (request.beat_id !== undefined) {
          next.beat_id = request.beat_id;
          set.beat_id = request.beat_id;
        }
        if (request.archived !== undefined && request.archived !== (song.archived_at !== null)) {
          set.archived_at = request.archived ? now : null;
        }
        if (request.status !== undefined) {
          next.status = request.status;
          set.status = request.status;
          set.status_source = "artist";
          if (request.status !== song.status) {
            push = statusPush(song.status, request.status, "artist", now);
          }
        }
        if (Object.keys(set).length === 0) {
          return { song, finishedVersionId: undefined };
        }
        const updated = await songs.update(
          userId,
          songId,
          {
            set: { ...set, ...derive(next), activity_at: now, updated_at: now },
            ...(push === undefined ? {} : { push }),
          },
          session,
        );
        if (updated === null) {
          throw songNotFound();
        }
        const finishedVersionId =
          request.status === "finished"
            ? await versionsService.snapshotFinished(userId, updated, session)
            : undefined;
        return { song: updated, finishedVersionId };
      });
      if (request.beat_id !== undefined && request.beat_id !== null) {
        await beatLibraryOf(core)?.markBeatUsed(userId, request.beat_id);
      }
      const detail = await detailOf(userId, result.song);
      return result.finishedVersionId === undefined
        ? detail
        : { ...detail, finished_version_id: result.finishedVersionId };
    },

    async remove(userId: string, songId: string): Promise<void> {
      const state = await songs.findDeletionState(userId, songId);
      if (state === null) {
        throw songNotFound();
      }
      if (state === "deleted") {
        return;
      }
      await core.withTransaction(async (session) => {
        await songs.markDeleted(userId, songId, core.clock.now(), session);
        await core.jobs.enqueue("purge_song", { song_id: songId }, userId, {
          dedupe_key: `purge_song:${songId}`,
          session,
        });
      });
    },

    async copy(userId: string, songId: string): Promise<SongDetail> {
      const source = await liveWithDraft(userId, songId);
      const copy = await insertSong(userId, {
        title: cutTitle(`${source.title}${COPY_SUFFIX}`),
        brief: source.brief,
        draft: source.draft,
        beat_id: source.beat_id,
      });
      return detailOf(userId, copy);
    },

    async getDraftState(userId: string, songId: string): Promise<DraftState> {
      const song = await liveWithDraft(userId, songId);
      return {
        draft: song.draft,
        revision: song.draft_revision,
        draft_updated_at: song.draft_updated_at?.toISOString() ?? null,
        stats: song.draft_stats,
      };
    },

    async saveDraft(
      userId: string,
      songId: string,
      request: DraftSaveRequest,
    ): Promise<DraftSaved> {
      const song = await songs.findLive(userId, songId);
      if (song === null) {
        throw songNotFound();
      }
      const now = core.clock.now();
      const advance = autoAdvance(song, { draft: request.draft, milestones: song.milestones }, now);
      const status = advance?.status ?? song.status;
      const saved = await songs.saveDraft(
        userId,
        songId,
        request.base_revision,
        {
          draft: request.draft,
          ...derive({ ...song, draft: request.draft, status }),
          status,
          draft_updated_at: now,
          activity_at: now,
          updated_at: now,
        },
        advance?.push ?? {},
      );
      if (saved === null) {
        const current = await liveWithDraft(userId, songId);
        throw revisionConflict({
          revision: current.draft_revision,
          draft: current.draft,
          draft_updated_at: current.draft_updated_at?.toISOString() ?? null,
        });
      }
      return {
        revision: saved.draft_revision,
        draft_updated_at: now.toISOString(),
        stats: saved.draft_stats,
      };
    },
  };
}

export type SongsService = ReturnType<typeof createSongsService>;

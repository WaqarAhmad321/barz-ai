import type { Request } from "express";
import { z } from "zod";
import {
  BEAT_TITLE_MAX,
  objectId,
  STEM_RIGHTS_NOTE,
  STEM_SPLITS_PER_USER_MAX,
  stemSplitTitle,
  TAKES_PER_SONG_MAX,
  type JobRef,
  type StemBeatRequest,
  type StemSplit,
  type StemSplitCreated,
  type StemSplitListQuery,
  type StemSplitPage,
} from "@barz/shared";
import type { CoreServices } from "../../app.js";
import {
  AppError,
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from "../../core/http/errors.js";
import { beatsModule } from "../beats/index.js";
import { recordingsModule } from "../recordings/index.js";
import type { StemsJobs } from "./stems.jobs.js";
import type {
  SplitCursor,
  StemSplitRecord,
  StemSplitSource,
  StemsRepository,
} from "./stems.repository.js";

const HOUR_MS = 60 * 60 * 1000;
export const SPLIT_POLICY = { name: "stem_split", limit: 10, window_ms: HOUR_MS };
const MS_PER_SECOND = 1000;
const INSTRUMENTAL_SUFFIX = " (instrumental)";
const UNTITLED = "Untitled split";
const EXTENSION = /\.[^.]{1,8}$/u;
const JOB_GONE_STATUSES: ReadonlySet<string> = new Set(["failed", "cancelled"]);

const cursorPayload = z.object({ at: z.iso.datetime(), id: objectId });

function toDto(split: StemSplitRecord): StemSplit {
  return {
    id: split.id,
    title: split.title,
    status: split.status,
    failure_code: split.failure_code,
    source: split.source,
    duration_ms: split.duration_ms,
    stems: split.stems,
    flow: split.flow,
    beat_id: split.beat_id,
    cleaned_take_id: split.cleaned_take_id,
    rights_note: STEM_RIGHTS_NOTE,
    created_at: split.created_at.toISOString(),
    updated_at: split.updated_at.toISOString(),
  };
}

function encodeCursor(split: StemSplitRecord): string {
  const payload = { at: split.created_at.toISOString(), id: split.id };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodeCursor(cursor: string | undefined): SplitCursor | null {
  if (cursor === undefined) return null;
  let value: unknown = null;
  try {
    value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    // An unreadable cursor is the same as a forged one.
  }
  const parsed = cursorPayload.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError({ cursor: ["Must be a cursor returned by a previous page."] });
  }
  return { at: new Date(parsed.data.at), id: parsed.data.id };
}

function titleFromFileName(name: string | null): string {
  const parsed = stemSplitTitle.safeParse((name ?? "").replace(EXTENSION, ""));
  return parsed.success ? parsed.data : UNTITLED;
}

const isActive = (split: StemSplitRecord) =>
  split.status === "queued" || split.status === "running";

export function createStemsService(core: CoreServices, repo: StemsRepository, jobs: StemsJobs) {
  const recordings = () => recordingsModule(core);
  const beatLibrary = () => beatsModule(core).beats.library;

  function requireAvailable(): void {
    const { enabled, backend } = core.config.stems;
    if (!enabled || backend !== "local") {
      throw new ServiceUnavailableError(
        "stems_unavailable",
        "Stem splitting is switched off on this server. Your existing splits still play.",
      );
    }
  }

  // A split whose job ended without finishing it (a timeout on its last attempt, a cancel) is
  // failed here, so it never blocks the artist's next split.
  async function settle(userId: string, split: StemSplitRecord): Promise<StemSplitRecord> {
    if (!isActive(split) || split.job_id === null) return split;
    const job = await core.jobs.getJobForOwner(userId, split.job_id);
    if (job !== null && !JOB_GONE_STATUSES.has(job.status)) return split;
    await jobs.failSplit(userId, split.id, "split_failed");
    return (await repo.find(userId, split.id)) ?? split;
  }

  // A beat or cleaned take the artist deleted no longer counts as made, so it can be made again.
  async function withLiveLinks(userId: string, split: StemSplitRecord): Promise<StemSplitRecord> {
    const beatGone =
      split.beat_id !== null && (await beatLibrary().findBeat(userId, split.beat_id)) === null;
    const takeGone =
      split.cleaned_take_id !== null &&
      (await recordings().repo.find(userId, split.cleaned_take_id)) === null;
    if (!beatGone && !takeGone) return split;
    return {
      ...split,
      beat_id: beatGone ? null : split.beat_id,
      cleaned_take_id: takeGone ? null : split.cleaned_take_id,
    };
  }

  async function requireSplit(userId: string, splitId: string): Promise<StemSplitRecord> {
    const split = await repo.find(userId, splitId);
    if (split === null) throw new NotFoundError();
    return settle(userId, split);
  }

  async function requireRoom(userId: string): Promise<void> {
    for (const split of await repo.listActive(userId)) {
      if (isActive(await settle(userId, split))) {
        throw new ConflictError(
          "split_in_progress",
          "A split is already running. Wait for it to finish, then split the next song.",
        );
      }
    }
    if ((await repo.count(userId)) >= STEM_SPLITS_PER_USER_MAX) {
      throw new ConflictError(
        "split_limit_reached",
        "You have 50 splits. Delete splits you no longer need, then split again.",
      );
    }
  }

  async function createSplit(
    userId: string,
    title: string,
    source: StemSplitSource,
  ): Promise<StemSplitCreated> {
    const id = repo.newId();
    const { split, job } = await core.withTransaction(async (session) => {
      const queued = await core.jobs.enqueue("split_stems", { split_id: id }, userId, { session });
      const inserted = await repo.insert(
        userId,
        { id, title, source, job_id: queued.id, now: core.clock.now() },
        session,
      );
      return { split: inserted, job: queued };
    });
    return { ...toDto(split), job };
  }

  async function purge(userId: string, split: StemSplitRecord): Promise<void> {
    const owned = split.source.kind === "upload" ? [split.source.file_id] : [];
    await jobs.deleteFiles(userId, [...jobs.stemFileIds(split.stems), ...owned]);
    await repo.remove(userId, split.id);
  }

  return {
    async createFromUpload(req: Request, userId: string): Promise<StemSplitCreated> {
      requireAvailable();
      await core.limits.hit(SPLIT_POLICY, userId);
      await requireRoom(userId);
      const received = await core.files.receiveUpload(req, userId, "stem");
      const requested = received.fields.title;
      let title = titleFromFileName(received.download_name);
      if (requested !== undefined) {
        const parsed = stemSplitTitle.safeParse(requested);
        if (!parsed.success) {
          await core.files.discardUpload(received);
          throw new ValidationError({ title: parsed.error.issues.map((issue) => issue.message) });
        }
        title = parsed.data;
      }
      const file = await core.files.storeUpload(userId, received);
      try {
        return await createSplit(userId, title, {
          kind: "upload",
          file_id: file.id,
          take_id: null,
          song_id: null,
        });
      } catch (error) {
        await core.files.deleteFileForOwner(userId, file.id);
        throw error;
      }
    },

    async createFromTake(userId: string, takeId: string): Promise<StemSplitCreated> {
      requireAvailable();
      const take = await recordings().takes.requireTake(userId, takeId);
      if (take.status !== "ready") {
        throw new ConflictError(
          "take_not_ready",
          "This take is still processing. Wait until it's ready, then split it.",
        );
      }
      const maxSeconds = core.config.stems.maxSeconds;
      if ((take.duration_ms ?? 0) > maxSeconds * MS_PER_SECOND) {
        throw new AppError(
          "audio_too_long",
          `Takes longer than ${String(maxSeconds)} seconds can't be split. Trim the take first.`,
        );
      }
      await core.limits.hit(SPLIT_POLICY, userId);
      await requireRoom(userId);
      return createSplit(userId, take.name, {
        kind: "take",
        file_id: take.files.original_id,
        take_id: take.id,
        song_id: take.song_id,
      });
    },

    async list(userId: string, query: StemSplitListQuery): Promise<StemSplitPage> {
      const rows = await repo.list(userId, query.limit + 1, decodeCursor(query.cursor));
      const page = rows.slice(0, query.limit);
      const items: StemSplit[] = [];
      for (const split of page) {
        items.push(toDto(await withLiveLinks(userId, await settle(userId, split))));
      }
      const last = page.at(-1);
      return {
        items,
        next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last) : null,
      };
    },

    async get(userId: string, splitId: string): Promise<StemSplit> {
      return toDto(await withLiveLinks(userId, await requireSplit(userId, splitId)));
    },

    async remove(userId: string, splitId: string): Promise<void> {
      const split = await requireSplit(userId, splitId);
      if (isActive(split)) {
        throw new ConflictError(
          "split_in_progress",
          "This split is still running. Wait for it to finish, then delete it.",
        );
      }
      await purge(userId, split);
    },

    async toBeat(userId: string, splitId: string, body: StemBeatRequest): Promise<JobRef> {
      requireAvailable();
      const split = await withLiveLinks(userId, await requireSplit(userId, splitId));
      if (split.status !== "ready") throw splitNotReady();
      if (split.beat_id !== null) {
        throw alreadyConverted("This split's instrumental is already in your beat library.");
      }
      const title =
        body.title ??
        `${split.title.slice(0, BEAT_TITLE_MAX - INSTRUMENTAL_SUFFIX.length)}${INSTRUMENTAL_SUFFIX}`;
      return core.jobs.enqueue("stems_to_beat", { split_id: split.id, title }, userId, {
        dedupe_key: `stems_to_beat:${split.id}`,
      });
    },

    async toCleanedTake(userId: string, splitId: string): Promise<JobRef> {
      requireAvailable();
      const split = await withLiveLinks(userId, await requireSplit(userId, splitId));
      if (split.status !== "ready") throw splitNotReady();
      const { repo: takesRepo } = recordings();
      const take =
        split.source.take_id === null ? null : await takesRepo.find(userId, split.source.take_id);
      if (take === null) {
        throw new ConflictError(
          "take_missing",
          "This split isn't from a take you still have, so there's nothing to clean.",
        );
      }
      if (split.cleaned_take_id !== null) {
        throw alreadyConverted("The cleaned take is already on the song.");
      }
      if ((await takesRepo.countForSong(userId, take.song_id)) >= TAKES_PER_SONG_MAX) {
        throw new ConflictError(
          "take_limit",
          "This song has 300 takes. Delete takes you don't need, then clean the take again.",
        );
      }
      return core.jobs.enqueue("clean_take", { split_id: split.id }, userId, {
        dedupe_key: `clean_take:${split.id}`,
      });
    },

    async deleteAllForSong(userId: string, songId: string): Promise<void> {
      for (const split of await repo.listForSong(userId, songId)) {
        await purge(userId, split);
      }
    },

    deleteAllForUser: (userId: string) => repo.deleteAllForUser(userId),
  };
}

function splitNotReady(): ConflictError {
  return new ConflictError("split_not_ready", "The split isn't ready yet. Wait for it to finish.");
}

function alreadyConverted(detail: string): ConflictError {
  return new ConflictError("already_converted", detail);
}

export type StemsService = ReturnType<typeof createStemsService>;

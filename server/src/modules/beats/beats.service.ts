import type { Request } from "express";
import {
  BEAT_TITLE_MAX,
  beatListQuery,
  type Beat,
  type BeatDetail,
  type BeatListQuery,
  type BeatPage,
  type BeatPatch,
  type BeatTagList,
  type BeatUploaded,
  type JobRef,
  type SongBeat,
} from "@barz/shared";
import type { CoreServices } from "../../app.js";
import { AppError, ConflictError, NotFoundError, ValidationError } from "../../core/http/errors.js";
import { analysisModule, type AudioSubjectAdapter } from "../analysis/index.js";
import { songsModule } from "../songs/index.js";
import type { BeatLibrary } from "../songs/links.js";
import type { ReceivedUpload } from "../../core/files/upload.js";
import type {
  BeatRecord,
  BeatsRepository,
  BeatUpdate,
  NewBeat,
  PageCursor,
} from "./beats.repository.js";
import { DuplicateBeatError } from "./beats.repository.js";
import { countBeatUsage } from "./links.js";

const CUSTOM_TAG_LIMIT = 200;
const CONTROL_CHARACTERS = /\p{Cc}/gu;
const EXTENSION = /\.[^.]{1,8}$/u;
const GRID_FIELDS = ["bpm_confirmed", "downbeat_shift", "key_confirmed"] as const;

type Key = BeatRecord["key"];

// The effective BPM and key: what the artist confirmed, else what was detected.
export function effectiveValues(beat: {
  bpm_detected: number | null;
  bpm_confirmed: number | null;
  key_detected: Key;
  key_confirmed: Key;
}): { bpm: number | null; key: Key } {
  const key = beat.key_confirmed ?? beat.key_detected;
  return {
    bpm: beat.bpm_confirmed ?? beat.bpm_detected,
    key: key === null ? null : { pitch_class: key.pitch_class, mode: key.mode },
  };
}

export function titleFromFileName(name: string | null): string {
  const base = (name ?? "").replace(EXTENSION, "").replace(CONTROL_CHARACTERS, "").trim();
  return base === "" ? "Untitled beat" : base.slice(0, BEAT_TITLE_MAX);
}

function keyDto(key: Key) {
  return key === null ? null : { pitch_class: key.pitch_class, mode: key.mode };
}

export function toBeatDto(beat: BeatRecord): Beat {
  return {
    id: beat.id,
    title: beat.title,
    producer: beat.producer,
    license_note: beat.license_note,
    notes: beat.notes,
    status: beat.status,
    failure_code: beat.failure_code,
    analysis_status: beat.analysis_status,
    files: beat.files,
    duration_ms: beat.duration_ms,
    original: beat.original,
    bpm_detected: beat.bpm_detected,
    bpm_confidence: beat.bpm_confidence,
    bpm_confirmed: beat.bpm_confirmed,
    bpm: beat.bpm,
    key_detected:
      beat.key_detected === null
        ? null
        : {
            pitch_class: beat.key_detected.pitch_class,
            mode: beat.key_detected.mode,
            confidence: beat.key_detected.confidence ?? 0,
          },
    key_confirmed: keyDto(beat.key_confirmed),
    key: keyDto(beat.key),
    downbeat_shift: beat.downbeat_shift,
    grid_revision: beat.grid_revision,
    energy_mean: beat.energy_mean,
    moods: beat.moods,
    genres: beat.genres,
    custom_tags: beat.custom_tags,
    import_source: beat.import_source,
    archived_at: beat.archived_at?.toISOString() ?? null,
    last_used_at: beat.last_used_at?.toISOString() ?? null,
    created_at: beat.created_at.toISOString(),
    updated_at: beat.updated_at.toISOString(),
  };
}

function sortValue(beat: BeatRecord, sort: BeatListQuery["sort"]): string | number | null {
  switch (sort) {
    case "created_at":
      return beat.created_at.toISOString();
    case "last_used_at":
      return beat.last_used_at?.toISOString() ?? null;
    case "title":
      return beat.title;
    case "bpm":
      return beat.bpm;
    case "duration_ms":
      return beat.duration_ms;
  }
}

function encodeCursor(cursor: PageCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeCursor(cursor: string | undefined): PageCursor | null {
  if (cursor === undefined) {
    return null;
  }
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (
      typeof value === "object" &&
      value !== null &&
      "id" in value &&
      typeof value.id === "string" &&
      /^[0-9a-f]{24}$/u.test(value.id) &&
      "value" in value &&
      (value.value === null || typeof value.value === "string" || typeof value.value === "number")
    ) {
      return { id: value.id, value: value.value };
    }
  } catch {
    // An unreadable cursor is the same as a forged one.
  }
  throw new ValidationError({ cursor: ["Must be a cursor returned by a previous page."] });
}

export function duplicateBeat(existing: BeatRecord | null): AppError {
  return new AppError("duplicate_beat", "This beat is already in your library.", {
    extensions: { existing_beat_id: existing?.id ?? null },
  });
}

// What an imported beat owes the artist once its processing ends, in either direction.
export type ImportNotice =
  { event: "beat_imported"; beat: BeatRecord } | { event: "beat_import_failed"; beat: BeatRecord };
export type ImportNoticeSender = (userId: string, notice: ImportNotice) => Promise<void>;

type BeatFields = Omit<NewBeat, "id" | "original_id" | "content_sha256" | "now">;

export function createBeatsService(core: CoreServices, repo: BeatsRepository) {
  const songs = songsModule(core);
  const analysis = analysisModule(core);
  let sendImportNotice: ImportNoticeSender | null = null;

  async function noticeReady(userId: string, beatId: string): Promise<void> {
    if (sendImportNotice === null) return;
    const beat = await repo.claimImportNotice(userId, beatId);
    if (beat !== null) await sendImportNotice(userId, { event: "beat_imported", beat });
  }

  async function noticeFailed(userId: string, beatId: string): Promise<void> {
    if (sendImportNotice === null) return;
    const beat = await repo.claimImportNotice(userId, beatId);
    if (beat !== null) await sendImportNotice(userId, { event: "beat_import_failed", beat });
  }

  // The tail every new beat shares, from the form or an import: duplicate check, store, record,
  // ingest. The received temp file is stored or deleted, never left behind.
  async function storeReceived(
    userId: string,
    received: ReceivedUpload,
    fields: BeatFields,
  ): Promise<BeatUploaded> {
    const existing = await repo.findBySha(userId, received.sha256);
    if (existing !== null && existing.status !== "deleting") {
      await core.files.discardUpload(received);
      throw duplicateBeat(existing);
    }
    const file = await core.files.storeUpload(userId, received);
    let beat: BeatRecord;
    try {
      beat = await repo.insert(userId, {
        ...fields,
        id: repo.newId(),
        original_id: file.id,
        content_sha256: received.sha256,
        now: core.clock.now(),
      });
    } catch (error) {
      await core.files.deleteFileForOwner(userId, file.id);
      if (error instanceof DuplicateBeatError) {
        throw duplicateBeat(await repo.findBySha(userId, received.sha256));
      }
      throw error;
    }
    const job = await analysis.enqueueIngest(userId, "beat", beat.id);
    return { ...toBeatDto(beat), job };
  }

  async function usageOf(userId: string, beatId: string) {
    const [songCounts, takes, mixes] = await Promise.all([
      songs.countSongsByBeat(userId, [beatId]),
      countBeatUsage(core, "takes", userId, beatId),
      countBeatUsage(core, "mixes", userId, beatId),
    ]);
    return { songs: songCounts.get(beatId) ?? 0, takes, mixes };
  }

  async function requireBeat(userId: string, beatId: string): Promise<BeatRecord> {
    const beat = await repo.find(userId, beatId);
    if (beat === null || beat.status === "deleting") {
      throw new NotFoundError();
    }
    return beat;
  }

  const adapter: AudioSubjectAdapter = {
    async load(userId, id) {
      const beat = await repo.find(userId, id);
      if (beat === null) {
        return null;
      }
      return {
        files: { original_id: beat.files.original_id, processing_id: beat.files.processing_id },
        status: beat.status,
        hints: { bpm: beat.bpm_confirmed, downbeat_shift: beat.downbeat_shift },
      };
    },
    async applyIngest(userId, id, applied) {
      await repo.update(userId, id, {
        status: "ready",
        failure_code: null,
        files: applied.files,
        duration_ms: applied.duration_ms,
        original: applied.original,
        updated_at: core.clock.now(),
      });
    },
    async markIngestFailed(userId, id, code) {
      const failure =
        code === "audio_unreadable" ||
        code === "no_audio_stream" ||
        code === "duration_out_of_range" ||
        code === "audio_response_invalid"
          ? code
          : "ingest_failed";
      await repo.update(userId, id, {
        status: "failed",
        failure_code: failure,
        updated_at: core.clock.now(),
      });
      await noticeFailed(userId, id);
    },
    async setAnalysisStatus(userId, id, status) {
      await repo.update(userId, id, { analysis_status: status, updated_at: core.clock.now() });
      if (status === "ready" || status === "failed") {
        await noticeReady(userId, id);
      }
    },
    async applyBeatAnalysis(userId, id, summary) {
      const beat = await repo.find(userId, id);
      if (beat === null) {
        return;
      }
      const detected = summary.tempo_source === "detected";
      const bpm = detected
        ? { bpm_detected: summary.bpm_detected, bpm_confidence: summary.bpm_confidence }
        : { bpm_detected: beat.bpm_detected, bpm_confidence: beat.bpm_confidence };
      const next = { ...beat, ...bpm, key_detected: summary.key_detected };
      await repo.update(userId, id, {
        ...bpm,
        key_detected: summary.key_detected,
        energy_mean: summary.energy_mean,
        ...effectiveValues(next),
        updated_at: core.clock.now(),
      });
    },
  };

  const library: BeatLibrary = {
    async findBeat(userId, beatId) {
      const beat = await repo.find(userId, beatId);
      if (beat === null || beat.status === "deleting") {
        return null;
      }
      if (beat.archived_at !== null) return { status: "archived" };
      return { status: beat.status === "ready" ? "ready" : "not_ready" };
    },
    async getBeatSummaries(userId, beatIds) {
      const beats = await repo.findMany(userId, beatIds);
      const summaries = new Map<string, SongBeat>();
      for (const beat of beats) {
        if (beat.status !== "deleting") {
          summaries.set(beat.id, {
            id: beat.id,
            title: beat.title,
            bpm: beat.bpm,
            key: keyDto(beat.key),
            archived_at: beat.archived_at?.toISOString() ?? null,
          });
        }
      }
      return summaries;
    },
    async markBeatUsed(userId, beatId) {
      await repo.markUsed(userId, beatId, core.clock.now());
    },
  };

  return {
    adapter,
    library,
    requireBeat,

    storeReceived,

    setImportNoticeSender(sender: ImportNoticeSender): void {
      sendImportNotice = sender;
    },

    async upload(req: Request, userId: string): Promise<BeatUploaded> {
      const received = await core.files.receiveUpload(req, userId, "beat");
      const requested = received.fields.title?.replace(CONTROL_CHARACTERS, "").trim();
      const title =
        requested === undefined || requested === ""
          ? titleFromFileName(received.download_name)
          : requested.slice(0, BEAT_TITLE_MAX);
      return storeReceived(userId, received, { title });
    },

    async list(userId: string, rawQuery: unknown): Promise<BeatPage> {
      const query = beatListQuery.parse(rawQuery);
      const rows = await repo.list(userId, query, decodeCursor(query.cursor));
      const items = rows.slice(0, query.limit);
      const last = items.at(-1);
      return {
        items: items.map(toBeatDto),
        next_cursor:
          rows.length > query.limit && last !== undefined
            ? encodeCursor({ value: sortValue(last, query.sort), id: last.id })
            : null,
      };
    },

    async tags(userId: string): Promise<BeatTagList> {
      return { items: await repo.tags(userId) };
    },

    async get(userId: string, beatId: string): Promise<BeatDetail> {
      const beat = await requireBeat(userId, beatId);
      return { ...toBeatDto(beat), usage: await usageOf(userId, beatId) };
    },

    async patch(userId: string, beatId: string, patch: BeatPatch): Promise<Beat> {
      const beat = await requireBeat(userId, beatId);
      const changesGrid = GRID_FIELDS.some((field) => patch[field] !== undefined);
      if (changesGrid && beat.analysis_status !== "ready" && beat.bpm_detected === null) {
        throw new ConflictError(
          "beat_not_ready",
          "The beat's grid isn't ready yet. Wait for its analysis, then try again.",
        );
      }
      if (patch.custom_tags !== undefined && patch.custom_tags !== null) {
        const added = patch.custom_tags.filter((tag) => !beat.custom_tags.includes(tag));
        if (added.length > 0 && (await repo.distinctTagCount(userId, added)) > CUSTOM_TAG_LIMIT) {
          throw new AppError(
            "custom_tag_limit",
            "You have 200 custom tags already. Reuse one, or remove tags you no longer use.",
          );
        }
      }
      const now = core.clock.now();
      const update: BeatUpdate = { updated_at: now };
      if (patch.title !== undefined) update.title = patch.title;
      if (patch.producer !== undefined) update.producer = patch.producer;
      if (patch.license_note !== undefined) update.license_note = patch.license_note;
      if (patch.notes !== undefined) update.notes = patch.notes;
      if (patch.moods !== undefined) update.moods = patch.moods ?? [];
      if (patch.genres !== undefined) update.genres = patch.genres ?? [];
      if (patch.custom_tags !== undefined) update.custom_tags = patch.custom_tags ?? [];
      if (patch.archived !== undefined)
        update.archived_at = patch.archived ? (beat.archived_at ?? now) : null;
      if (patch.downbeat_shift !== undefined) update.downbeat_shift = patch.downbeat_shift;
      const next = {
        bpm_detected: beat.bpm_detected,
        bpm_confirmed: patch.bpm_confirmed === undefined ? beat.bpm_confirmed : patch.bpm_confirmed,
        key_detected: beat.key_detected,
        key_confirmed: patch.key_confirmed === undefined ? beat.key_confirmed : patch.key_confirmed,
      };
      if (patch.bpm_confirmed !== undefined) update.bpm_confirmed = patch.bpm_confirmed;
      if (patch.key_confirmed !== undefined) update.key_confirmed = patch.key_confirmed;
      Object.assign(update, effectiveValues(next));
      const regrid = patch.bpm_confirmed !== undefined || patch.downbeat_shift !== undefined;
      const saved = await repo.update(
        userId,
        beatId,
        update,
        regrid ? { $inc: { grid_revision: 1 } } : {},
      );
      if (saved === null) {
        throw new NotFoundError();
      }
      if (regrid) {
        await analysis.enqueueBeatAnalysis(userId, beatId);
      }
      return toBeatDto(saved);
    },

    async retryProcessing(userId: string, beatId: string): Promise<JobRef> {
      const beat = await requireBeat(userId, beatId);
      if (beat.status !== "failed" || beat.failure_code !== "ingest_failed") {
        throw new ConflictError(
          "not_retryable",
          "This beat can't be processed again. Delete it and upload the file again.",
        );
      }
      await repo.update(userId, beatId, {
        status: "processing",
        failure_code: null,
        updated_at: core.clock.now(),
      });
      return analysis.enqueueIngest(userId, "beat", beatId);
    },

    // A beat takes or mixes were made on is protected; songs only point at it and are unlinked.
    async remove(userId: string, beatId: string): Promise<void> {
      const previous = await repo.claimForDelete(userId, beatId, core.clock.now());
      if (previous === null) {
        return;
      }
      const usage = await usageOf(userId, beatId);
      if (usage.takes > 0 || usage.mixes > 0) {
        await repo.update(userId, beatId, { status: previous });
        throw new ConflictError(
          "beat_in_use",
          "Takes or mixes were made on this beat. Archive it instead.",
          {
            extensions: { usage },
          },
        );
      }
      await purge(userId, beatId);
    },

    async deleteAllForUser(userId: string): Promise<void> {
      for (const beat of await repo.listAllForUser(userId)) {
        await purge(userId, beat.id);
      }
    },
  };

  async function purge(userId: string, beatId: string): Promise<void> {
    const beat = await repo.find(userId, beatId);
    if (beat === null) {
      return;
    }
    await songs.clearBeatReferences(userId, beatId);
    await analysis.deleteAllForSubject(userId, "beat", beatId);
    const fileIds = new Set(Object.values(beat.files).filter((id): id is string => id !== null));
    for (const fileId of fileIds) {
      await core.files.deleteFileForOwner(userId, fileId);
    }
    await repo.remove(userId, beatId);
  }
}

export type BeatsService = ReturnType<typeof createBeatsService>;

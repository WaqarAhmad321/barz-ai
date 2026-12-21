import type { Request } from "express";
import {
  idempotencyKeyHeader,
  takeListQuery,
  takeMetadataField,
  TAKES_PER_SONG_MAX,
  TAKE_NAME_MAX,
  takeOffsetMs,
  type JobRef,
  type Take,
  type TakeCreated,
  type TakePage,
  type TakePatch,
} from "@barz/shared";
import type { CoreServices } from "../../app.js";
import {
  AppError,
  ConflictError,
  fieldErrorsFromIssues,
  NotFoundError,
  ValidationError,
} from "../../core/http/errors.js";
import { analysisModule, type AudioSubjectAdapter } from "../analysis/index.js";
import { beatsModule } from "../beats/index.js";
import { songsModule } from "../songs/index.js";
import { mixTakeHooks } from "./links.js";
import {
  DuplicateTakeError,
  type NewTake,
  type TakeCursor,
  type TakeRecord,
  type TakesRepository,
  type TakeUpdate,
} from "./takes.repository.js";

const NUMBER_RETRIES = 3;
const MIN_CONFIDENT_ANCHOR = 0.8;
const CLEANED_SUFFIX = " (cleaned)";

export interface CleanedTakeInput {
  original_take_id: string;
  stem_file_id: string;
  // Scoped to the artist: a retried job finds the take its earlier attempt made.
  idempotency_key: string;
}

export function cleanedTakeName(original: string): string {
  return `${original.slice(0, TAKE_NAME_MAX - CLEANED_SUFFIX.length).trimEnd()}${CLEANED_SUFFIX}`;
}

export function toTakeDto(take: TakeRecord): Take {
  return {
    id: take.id,
    song_id: take.song_id,
    beat_id: take.beat_id,
    lyric_version_id: take.lyric_version_id,
    lyric_scope: take.lyric_scope,
    source: take.source,
    timing_hint: take.timing_hint,
    take_number: take.take_number,
    name: take.name,
    notes: take.notes,
    role: take.role,
    is_best: take.is_best,
    status: take.status,
    failure_code: take.failure_code,
    analysis_status: take.analysis_status,
    files: take.files,
    duration_ms: take.duration_ms,
    original: take.original,
    timing: take.timing,
    offset_ms: takeOffsetMs(take.timing),
    capture: take.capture,
    cleaned_from: take.cleaned_from,
    created_at: take.created_at.toISOString(),
    updated_at: take.updated_at.toISOString(),
  };
}

function encodeCursor(cursor: TakeCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeCursor(cursor: string | undefined): TakeCursor | null {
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

function beatNotFound(): AppError {
  return new AppError("beat_not_found", "That beat isn't in your library.");
}

export function createTakesService(core: CoreServices, repo: TakesRepository) {
  const songs = songsModule(core);
  const analysis = analysisModule(core);
  const beatLibrary = () => beatsModule(core).beats.library;

  async function requireTake(userId: string, takeId: string): Promise<TakeRecord> {
    const take = await repo.find(userId, takeId);
    if (take === null) {
      throw new NotFoundError();
    }
    return take;
  }

  async function updateMilestone(userId: string, songId: string): Promise<void> {
    await songs.setSongMilestones(userId, songId, {
      has_main_take: await repo.hasMainTake(userId, songId),
    });
  }

  async function replay(userId: string, songId: string, key: string): Promise<TakeCreated | null> {
    const existing = await repo.findByIdempotencyKey(userId, key);
    if (existing === null) {
      return null;
    }
    if (existing.song_id !== songId) {
      throw new AppError(
        "idempotency_key_reused",
        "This upload key was used for another song. Record the take again.",
      );
    }
    const job = await analysis.enqueueIngest(userId, "take", existing.id);
    return { ...toTakeDto(existing), job, lyrics_changed_during_recording: false };
  }

  // Pins the current lyrics as a version in the same transaction as the take, retrying the
  // take number when another take took it first.
  async function insertWithPin(
    userId: string,
    take: Omit<NewTake, "lyric_version_id">,
    pin: boolean,
  ) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await core.withTransaction(async (session) => {
          const version = pin
            ? await songs.snapshotVersion(userId, take.song_id, "take", session)
            : null;
          return repo.insert(
            userId,
            { ...take, lyric_version_id: version?.version_id ?? null },
            session,
          );
        });
      } catch (error) {
        if (!(
          error instanceof DuplicateTakeError &&
          error.index === "number" &&
          attempt < NUMBER_RETRIES
        )) {
          throw error;
        }
      }
    }
  }

  function takeLimitReached(): ConflictError {
    return new ConflictError(
      "take_limit",
      "This song has 300 takes. Delete takes you don't need, then record again.",
    );
  }

  async function insertNumbered(userId: string, take: NewTake): Promise<TakeRecord> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await repo.insert(userId, take);
      } catch (error) {
        if (!(
          error instanceof DuplicateTakeError &&
          error.index === "number" &&
          attempt < NUMBER_RETRIES
        )) {
          throw error;
        }
      }
    }
  }

  // Copies a stored file into a new `take` key, so the take outlives whatever owned the source.
  async function copyIntoTake(userId: string, fileId: string): Promise<string> {
    const source = await core.files.getFileForOwner(userId, fileId);
    if (source === null) {
      throw new NotFoundError();
    }
    await core.files.checkQuota(userId, source.bytes);
    const key = core.storage.newKey("take", source.ext);
    try {
      const stored = await core.storage.put(key, core.storage.open(source.storage_key));
      const file = await core.files.createFileRecord(userId, {
        kind: "take",
        storage_key: key,
        mime: source.mime,
        ext: source.ext,
        bytes: stored.bytes,
        sha256: stored.sha256,
        duration_ms: source.duration_ms,
      });
      return file.id;
    } catch (error) {
      await core.storage.delete(key);
      throw error;
    }
  }

  // A cleaned take: the vocal stem of `original` as a new take beside it, with the same role,
  // beat, lyrics and timing. The stem keeps the original's time origin, so no new calibration.
  async function createCleanedTake(userId: string, input: CleanedTakeInput): Promise<TakeRecord> {
    const earlier = await repo.findByIdempotencyKey(userId, input.idempotency_key);
    if (earlier !== null) {
      return earlier;
    }
    const original = await requireTake(userId, input.original_take_id);
    if ((await repo.countForSong(userId, original.song_id)) >= TAKES_PER_SONG_MAX) {
      throw takeLimitReached();
    }
    const fileId = await copyIntoTake(userId, input.stem_file_id);
    let take: TakeRecord;
    try {
      take = await insertNumbered(userId, {
        id: repo.newId(),
        song_id: original.song_id,
        beat_id: original.beat_id,
        lyric_version_id: original.lyric_version_id,
        lyric_scope: original.lyric_scope,
        source: original.source,
        timing_hint: original.timing_hint,
        name: cleanedTakeName(original.name),
        role: original.role,
        original_id: fileId,
        timing: original.timing,
        capture: original.capture,
        idempotency_key: input.idempotency_key,
        cleaned_from: original.id,
        now: core.clock.now(),
      });
    } catch (error) {
      await core.files.deleteFileForOwner(userId, fileId);
      const winner = await repo.findByIdempotencyKey(userId, input.idempotency_key);
      if (error instanceof DuplicateTakeError && winner !== null) return winner;
      throw error;
    }
    await updateMilestone(userId, original.song_id);
    await analysis.enqueueIngest(userId, "take", take.id);
    return take;
  }

  const adapter: AudioSubjectAdapter = {
    async load(userId, id) {
      const take = await repo.find(userId, id);
      return take === null
        ? null
        : {
            files: { original_id: take.files.original_id, processing_id: take.files.processing_id },
            status: take.status,
            hints: null,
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
      const take = await repo.update(userId, id, {
        status: "failed",
        failure_code: failure,
        updated_at: core.clock.now(),
      });
      if (take !== null) {
        await updateMilestone(userId, take.song_id);
      }
    },
    async setAnalysisStatus(userId, id, status) {
      await repo.update(userId, id, { analysis_status: status, updated_at: core.clock.now() });
    },
    async loadTake(userId, id) {
      const take = await repo.find(userId, id);
      return take === null
        ? null
        : {
            name: take.name,
            song_id: take.song_id,
            beat_id: take.beat_id,
            role: take.role,
            source: take.source,
            timing_hint: take.timing_hint,
            offset_ms: takeOffsetMs(take.timing),
            lyric_version_id: take.lyric_version_id,
            section_indexes: take.lyric_scope?.section_indexes ?? null,
            processing_id: take.files.processing_id,
            original_codec: take.original?.codec ?? null,
            duration_ms: take.duration_ms,
          };
    },
    applyMeasuredAnchor: (userId, id, anchorMs, confidence) =>
      applyMeasuredAnchor(userId, id, anchorMs, confidence),
    listTakeIdsForBeat: (userId, beatId) => repo.idsForBeat(userId, beatId),
  };

  // The measured beat position of a `contains_beat` upload, kept only when the analysis is sure.
  async function applyMeasuredAnchor(
    userId: string,
    takeId: string,
    anchorMs: number,
    confidence: number,
  ) {
    if (confidence >= MIN_CONFIDENT_ANCHOR) {
      await repo.update(userId, takeId, {
        beat_anchor_ms: Math.round(anchorMs),
        updated_at: core.clock.now(),
      });
    }
  }

  async function purge(userId: string, take: TakeRecord): Promise<void> {
    await analysis.deleteAllForSubject(userId, "take", take.id);
    for (const fileId of new Set(
      Object.values(take.files).filter((id): id is string => id !== null),
    )) {
      await core.files.deleteFileForOwner(userId, fileId);
    }
    await mixTakeHooks(core).removeTakeFromMix(userId, take.id);
    await repo.remove(userId, take.id);
  }

  return {
    adapter,
    requireTake,
    createCleanedTake,

    async create(req: Request, userId: string, songId: string): Promise<TakeCreated> {
      const song = await songs.getSongForOwner(userId, songId);
      const header = idempotencyKeyHeader.safeParse({
        "Idempotency-Key": req.get("Idempotency-Key"),
      });
      if (!header.success) {
        throw new ValidationError({ "Idempotency-Key": ["Use 8 to 64 letters, digits, _ or -."] });
      }
      const key = header.data["Idempotency-Key"] ?? null;
      const replayed = key === null ? null : await replay(userId, songId, key);
      if (replayed !== null) {
        return replayed;
      }
      if ((await repo.countForSong(userId, songId)) >= TAKES_PER_SONG_MAX) {
        throw takeLimitReached();
      }
      const received = await core.files.receiveUpload(req, userId, "take");
      const parsed = takeMetadataField.safeParse(received.fields.metadata ?? "");
      if (!parsed.success) {
        await core.files.discardUpload(received);
        throw new ValidationError(fieldErrorsFromIssues(parsed.error.issues));
      }
      const metadata = parsed.data;
      const uploaded = metadata.source === "uploaded";
      const beatId = uploaded && metadata.timing_hint === "no_beat" ? null : metadata.beat_id;
      if (beatId !== null && (await beatLibrary().findBeat(userId, beatId)) === null) {
        await core.files.discardUpload(received);
        throw beatNotFound();
      }
      const file = await core.files.storeUpload(userId, received);
      const { draft } = await songs.getDraft(userId, songId);
      const hasLyrics = draft.sections.some((section) =>
        section.bars.some((bar) => bar.text.trim() !== ""),
      );
      let take: TakeRecord;
      try {
        take = await insertWithPin(
          userId,
          {
            id: repo.newId(),
            song_id: songId,
            beat_id: beatId,
            lyric_scope: metadata.lyric_scope,
            source: metadata.source,
            timing_hint: uploaded ? metadata.timing_hint : null,
            name: metadata.name ?? null,
            role: metadata.role,
            original_id: file.id,
            timing: uploaded
              ? {
                  beat_anchor_ms: 0,
                  latency_ms: 0,
                  latency_source: "none",
                  nudge_ms: 0,
                  start_measure: null,
                }
              : { ...metadata.timing, nudge_ms: 0 },
            capture: uploaded ? null : metadata.capture,
            idempotency_key: key,
            now: core.clock.now(),
          },
          hasLyrics,
        );
      } catch (error) {
        await core.files.deleteFileForOwner(userId, file.id);
        if (error instanceof DuplicateTakeError && error.index === "idempotency" && key !== null) {
          const winner = await replay(userId, songId, key);
          if (winner !== null) {
            return winner;
          }
        }
        throw error;
      }
      await updateMilestone(userId, songId);
      if (beatId !== null) {
        await beatLibrary().markBeatUsed(userId, beatId);
      }
      const job = await analysis.enqueueIngest(userId, "take", take.id);
      return {
        ...toTakeDto(take),
        job,
        lyrics_changed_during_recording:
          metadata.draft_revision !== undefined && metadata.draft_revision !== song.draft_revision,
      };
    },

    async list(userId: string, songId: string, rawQuery: unknown): Promise<TakePage> {
      await songs.getSongForOwner(userId, songId);
      const query = takeListQuery.parse(rawQuery);
      const rows = await repo.list(userId, songId, query, decodeCursor(query.cursor));
      const items = rows.slice(0, query.limit);
      const last = items.at(-1);
      const value = (take: TakeRecord) =>
        query.sort === "created_at"
          ? take.created_at.toISOString()
          : query.sort === "name"
            ? take.name
            : take.duration_ms;
      const summaries = await analysis.takes.summaries(
        userId,
        items.map((take) => take.id),
      );
      return {
        items: items.map((take) => {
          const summary = summaries.get(take.id);
          return {
            ...toTakeDto(take),
            analysis: {
              status: take.analysis_status,
              pocket_ms: summary?.pocket_ms ?? null,
              tightness_ms: summary?.tightness_ms ?? null,
              quality_warnings: summary?.quality_warnings ?? 0,
            },
          };
        }),
        next_cursor:
          rows.length > query.limit && last !== undefined
            ? encodeCursor({ value: value(last), id: last.id })
            : null,
      };
    },

    // Every take of a song, for mix to pick tracks from and to read roles and offsets.
    async listForSong(userId: string, songId: string): Promise<Take[]> {
      return (await repo.listForSong(userId, songId)).map(toTakeDto);
    },

    async get(userId: string, takeId: string): Promise<Take> {
      return toTakeDto(await requireTake(userId, takeId));
    },

    async patch(userId: string, takeId: string, patch: TakePatch): Promise<Take> {
      const take = await requireTake(userId, takeId);
      if (patch.beat_id !== undefined && take.source === "recorded") {
        throw new AppError(
          "beat_fixed_for_recorded_take",
          "A recorded take keeps the beat it was performed over.",
        );
      }
      if (
        patch.beat_id !== undefined &&
        patch.beat_id !== null &&
        (await beatLibrary().findBeat(userId, patch.beat_id)) === null
      ) {
        throw beatNotFound();
      }
      if (patch.lyric_version_id !== undefined) {
        await songs.pinVersion(userId, take.song_id, patch.lyric_version_id);
      }
      const update: TakeUpdate = { updated_at: core.clock.now() };
      if (patch.name !== undefined) update.name = patch.name;
      if (patch.notes !== undefined) update.notes = patch.notes ?? "";
      if (patch.role !== undefined) update.role = patch.role;
      if (patch.nudge_ms !== undefined) update.nudge_ms = patch.nudge_ms;
      if (patch.lyric_version_id !== undefined) update.lyric_version_id = patch.lyric_version_id;
      if (patch.lyric_scope !== undefined) update.lyric_scope = patch.lyric_scope;
      if (patch.beat_id !== undefined) update.beat_id = patch.beat_id;
      const role = patch.role ?? take.role;
      const saved = await core.withTransaction(async (session) => {
        if (patch.is_best === true) {
          await repo.clearBest(userId, take.song_id, role, session);
          update.is_best = true;
        } else if (
          patch.is_best === false ||
          (patch.role !== undefined && patch.role !== take.role)
        ) {
          update.is_best = patch.is_best ?? false;
        }
        return repo.update(userId, takeId, update, session);
      });
      if (saved === null) {
        throw new NotFoundError();
      }
      if (patch.role !== undefined && patch.role !== take.role) {
        await updateMilestone(userId, take.song_id);
      }
      if (patch.beat_id !== undefined && patch.beat_id !== null) {
        await beatLibrary().markBeatUsed(userId, patch.beat_id);
      }
      await analysis.takes.refresh(userId, takeId);
      return toTakeDto(saved);
    },

    async retryProcessing(userId: string, takeId: string): Promise<JobRef> {
      const take = await requireTake(userId, takeId);
      if (take.status !== "failed" || take.failure_code !== "ingest_failed") {
        throw new ConflictError(
          "not_retryable",
          "This take can't be processed again. Delete it and upload it again.",
        );
      }
      await repo.update(userId, takeId, {
        status: "processing",
        failure_code: null,
        updated_at: core.clock.now(),
      });
      return analysis.enqueueIngest(userId, "take", takeId);
    },

    // A take a mix uses stays until it is removed from the mix; a repeat delete is a no-op.
    async remove(userId: string, takeId: string): Promise<void> {
      const take = await repo.find(userId, takeId);
      if (take === null) {
        return;
      }
      if ((await mixTakeHooks(core).countMixesUsingTake(userId, takeId)) > 0) {
        throw new ConflictError(
          "take_in_mix",
          "A mix uses this take. Remove it from the mix first.",
        );
      }
      await purge(userId, take);
      await updateMilestone(userId, take.song_id);
    },

    applyMeasuredAnchor,

    async deleteAllForSong(userId: string, songId: string): Promise<void> {
      for (const take of await repo.listForSong(userId, songId)) {
        await purge(userId, take);
      }
    },

    async deleteAllForUser(userId: string): Promise<void> {
      for (const take of await repo.listForUser(userId)) {
        await purge(userId, take);
      }
    },
  };
}

export type TakesService = ReturnType<typeof createTakesService>;

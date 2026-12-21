import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  BEAT_TITLE_MAX,
  objectId,
  STEM_NAMES,
  type FlowStudy,
  type StemSet,
  type StemSplitFailureCode,
} from "@barz/shared";
import type { CoreServices } from "../../app.js";
import { AppError, NotFoundError } from "../../core/http/errors.js";
import { AudioBusyError, AudioRejectedError } from "../../core/integrations/audio-service.js";
import { PermanentJobError, RetryableJobError } from "../../core/jobs/errors.js";
import type { JobContext } from "../../core/jobs/queue.js";
import { beatsModule } from "../beats/index.js";
import { recordingsModule } from "../recordings/index.js";
import {
  allKeys,
  createStemsAudio,
  newStemKeys,
  type OutputFile,
  type SplitResponse,
  type StemKeys,
} from "./audio.js";
import { flowMetrics, foldToRapTempo } from "./flow.js";
import type { StemSplitRecord, StemsRepository } from "./stems.repository.js";

const MINUTE_MS = 60 * 1000;
export const SPLIT_ATTEMPTS = 3;
const SPLIT_TIMEOUT_MS = 20 * MINUTE_MS;
const CONVERT_ATTEMPTS = 3;
const CONVERT_TIMEOUT_MS = 5 * MINUTE_MS;
const ANALYSIS_ID_BYTES = 12;
// Drums quieter than this are a split with no drums: the vocal's own tempo is used instead.
const SILENT_DRUMS_LUFS = -50;
const BEAT_LICENSE_NOTE = "Made from stems; only use music you have the rights to.";
const HUNDREDTHS = 100;

const splitPayload = z.strictObject({ split_id: objectId });
const beatPayload = z.strictObject({
  split_id: objectId,
  title: z.string().min(1).max(BEAT_TITLE_MAX),
});

const SERVICE_FAILURES: Readonly<Record<string, StemSplitFailureCode>> = {
  too_long: "too_long",
  duration_out_of_range: "duration_out_of_range",
  audio_unreadable: "audio_unreadable",
  no_audio_stream: "audio_unreadable",
  unsupported_audio_format: "unsupported_audio_format",
};

const FAILURE_MESSAGES: Record<StemSplitFailureCode, string> = {
  too_long: "The song is longer than the split limit. Trim it and upload it again.",
  duration_out_of_range: "The audio is shorter than one second.",
  audio_unreadable: "The audio couldn't be read. Export it again and upload the new file.",
  unsupported_audio_format: "That audio format can't be split. Upload a WAV, FLAC or MP3.",
  quota_exceeded: "Your studio storage is full. Delete files you don't need, then split again.",
  split_failed: "The split failed. Try again in a few minutes.",
};

const FAILED_FLOW: FlowStudy = {
  status: "failed",
  tempo_source: null,
  bpm: null,
  syllable_count: null,
  syllables_per_beat: null,
  pocket_ms: null,
  tightness_ms: null,
};

interface SplitFailure {
  code: StemSplitFailureCode;
  retryable: boolean;
}

function splitFailureOf(error: unknown): SplitFailure {
  if (error instanceof AudioRejectedError) {
    return { code: SERVICE_FAILURES[error.serviceCode] ?? "split_failed", retryable: false };
  }
  if (error instanceof AppError && error.code === "quota_exceeded") {
    return { code: "quota_exceeded", retryable: false };
  }
  if (error instanceof PermanentJobError) return { code: "split_failed", retryable: false };
  return { code: "split_failed", retryable: true };
}

function ownerOf(ctx: JobContext): string {
  if (ctx.owner_id === null) {
    throw new PermanentJobError("payload_invalid", "No artist for this job.");
  }
  return ctx.owner_id;
}

const roundHundredths = (value: number) => Math.round(value * HUNDREDTHS) / HUNDREDTHS;

export function createStemsJobs(core: CoreServices, repo: StemsRepository) {
  const audio = createStemsAudio(core);

  async function storageKeyOf(userId: string, fileId: string): Promise<string> {
    const file = await core.files.getFileForOwner(userId, fileId);
    if (file === null) {
      throw new PermanentJobError("input_not_found", "The audio for this split is gone.");
    }
    return file.storage_key;
  }

  async function deleteFiles(userId: string, fileIds: readonly string[]): Promise<void> {
    for (const fileId of fileIds) {
      await core.files.deleteFileForOwner(userId, fileId);
    }
  }

  // Every stem file of a split: audio and peaks.
  function stemFileIds(stems: StemSet | null): string[] {
    return stems === null
      ? []
      : STEM_NAMES.flatMap((name) => [stems[name].file_id, stems[name].peaks_file_id]);
  }

  async function recordStemFile(userId: string, output: OutputFile, durationMs: number | null) {
    const file = await core.files.createFileRecord(userId, {
      kind: "stem",
      storage_key: output.key,
      mime: output.mime,
      ext: output.ext,
      bytes: output.bytes,
      sha256: output.sha256,
      duration_ms: durationMs,
    });
    return file.id;
  }

  // Registers the four stems under the artist after the quota check; on any failure the records
  // made so far are removed, and the caller deletes the keys.
  async function recordStems(userId: string, answer: SplitResponse): Promise<StemSet> {
    const outputs = STEM_NAMES.flatMap((name) => [
      answer.stems[name].audio,
      answer.stems[name].peaks,
    ]);
    await core.files.checkQuota(
      userId,
      outputs.reduce((total, output) => total + output.bytes, 0),
    );
    const recorded: string[] = [];
    try {
      const entry = async (name: (typeof STEM_NAMES)[number]) => {
        const fileId = await recordStemFile(userId, answer.stems[name].audio, answer.duration_ms);
        recorded.push(fileId);
        const peaksId = await recordStemFile(userId, answer.stems[name].peaks, null);
        recorded.push(peaksId);
        return { file_id: fileId, peaks_file_id: peaksId, duration_ms: answer.duration_ms };
      };
      return {
        vocals: await entry("vocals"),
        drums: await entry("drums"),
        bass: await entry("bass"),
        other: await entry("other"),
      };
    } catch (error) {
      await deleteFiles(userId, recorded);
      throw error;
    }
  }

  // Each attempt writes to fresh keys and deletes every one of them when it fails.
  async function separate(
    userId: string,
    split: StemSplitRecord,
    ctx: JobContext,
  ): Promise<StemSplitRecord | null> {
    const inputKey = await storageKeyOf(userId, split.source.file_id);
    const keys: StemKeys = newStemKeys(core);
    let stems: StemSet | null = null;
    try {
      const answer = await audio.split(inputKey, core.config.stems.maxSeconds, keys, ctx);
      stems = await recordStems(userId, answer);
      const saved = await repo.setStems(
        userId,
        split.id,
        stems,
        answer.duration_ms,
        core.clock.now(),
      );
      if (saved === null) {
        await deleteFiles(userId, stemFileIds(stems));
      }
      return saved;
    } catch (error) {
      await deleteFiles(userId, stemFileIds(stems));
      for (const key of allKeys(keys)) {
        await core.storage.delete(key);
      }
      throw error;
    }
  }

  async function tempoFromDrums(drumsKey: string, ctx: JobContext) {
    const dataKey = core.storage.newKey("analysis", "json");
    try {
      const beat = await audio.beatTempo(newAnalysisId(), drumsKey, dataKey, ctx);
      const lufs = beat.loudness.integrated_lufs;
      if (lufs === null || lufs < SILENT_DRUMS_LUFS || beat.grid.beats_ms.length < 2) return null;
      return foldToRapTempo(beat.tempo.bpm, beat.grid.beats_ms);
    } catch (error) {
      if (error instanceof AudioRejectedError) return null;
      throw error;
    } finally {
      await core.storage.delete(dataKey);
    }
  }

  async function vocalSignal(vocalsKey: string, ctx: JobContext) {
    const dataKey = core.storage.newKey("analysis", "json");
    try {
      return await audio.vocalSignal(newAnalysisId(), vocalsKey, dataKey, ctx);
    } finally {
      await core.storage.delete(dataKey);
    }
  }

  // The analysis the takes use, run on the stems: the drums give the grid (else the vocal's own
  // tempo), the vocal gives the syllables. Only a busy service stops it; anything else fails
  // the study, never the split.
  async function studyFlow(userId: string, stems: StemSet, ctx: JobContext): Promise<FlowStudy> {
    try {
      const drums = await tempoFromDrums(await storageKeyOf(userId, stems.drums.file_id), ctx);
      const signal = await vocalSignal(await storageKeyOf(userId, stems.vocals.file_id), ctx);
      const vocalTempo = signal.take_tempo;
      const tempo =
        drums === null
          ? vocalTempo === null
            ? null
            : { ...foldToRapTempo(vocalTempo.bpm, vocalTempo.beats_ms), source: "vocals" as const }
          : { ...drums, source: "drums" as const };
      if (tempo === null) return FAILED_FLOW;
      const metrics = flowMetrics({
        bpm: tempo.bpm,
        beats_ms: tempo.beats_ms,
        onsets_ms: signal.nuclei.map((nucleus) => nucleus.vowel_onset_ms),
        active_spans: signal.activity,
      });
      return {
        status: "ready",
        tempo_source: tempo.source,
        bpm: roundHundredths(tempo.bpm),
        ...metrics,
      };
    } catch (error) {
      if (ctx.signal.aborted || error instanceof AudioBusyError) throw error;
      ctx.logger.warn({ err: error }, "the flow study failed");
      return FAILED_FLOW;
    }
  }

  async function runSplit(userId: string, splitId: string, ctx: JobContext) {
    const found = await repo.find(userId, splitId);
    if (found === null || found.status === "ready" || found.status === "failed") return undefined;
    let split = (await repo.markRunning(userId, splitId, core.clock.now())) ?? found;
    if (split.stems === null) {
      const separated = await separate(userId, split, ctx);
      if (separated === null) return undefined;
      split = separated;
    }
    if (split.stems === null) return undefined;
    const flow = await studyFlow(userId, split.stems, ctx);
    await repo.finishReady(userId, splitId, flow, core.clock.now());
    return { split_id: splitId };
  }

  async function failSplit(userId: string, splitId: string, code: StemSplitFailureCode) {
    const split = await repo.find(userId, splitId);
    await repo.finishFailed(userId, splitId, code, core.clock.now());
    await deleteFiles(userId, stemFileIds(split?.stems ?? null));
  }

  async function handleSplit(payload: z.infer<typeof splitPayload>, ctx: JobContext) {
    const userId = ownerOf(ctx);
    try {
      return await runSplit(userId, payload.split_id, ctx);
    } catch (error) {
      if (ctx.signal.aborted || error instanceof AudioBusyError) throw error;
      const failure = splitFailureOf(error);
      if (failure.retryable && ctx.attempt < SPLIT_ATTEMPTS) {
        ctx.logger.warn({ err: error }, "the split will retry");
        throw new RetryableJobError(failure.code, "The split failed. Retrying.");
      }
      ctx.logger.info({ err: error, reason: failure.code }, "the split failed");
      await failSplit(userId, payload.split_id, failure.code);
      throw new PermanentJobError(failure.code, FAILURE_MESSAGES[failure.code]);
    }
  }

  async function readySplit(
    userId: string,
    splitId: string,
  ): Promise<StemSplitRecord & { stems: StemSet }> {
    const split = await repo.find(userId, splitId);
    const stems = split?.status === "ready" ? split.stems : null;
    if (split === null || stems === null) {
      throw new PermanentJobError("split_not_ready", "The split isn't ready.");
    }
    return { ...split, stems };
  }

  async function handleBeat(payload: z.infer<typeof beatPayload>, ctx: JobContext) {
    const userId = ownerOf(ctx);
    const split = await readySplit(userId, payload.split_id);
    const beats = beatsModule(core);
    if (
      split.beat_id !== null &&
      (await beats.beats.library.findBeat(userId, split.beat_id)) !== null
    ) {
      return { beat_id: split.beat_id };
    }
    const inputKeys = [
      await storageKeyOf(userId, split.stems.drums.file_id),
      await storageKeyOf(userId, split.stems.bass.file_id),
      await storageKeyOf(userId, split.stems.other.file_id),
    ];
    const outputKey = core.storage.newKey("stem", "flac");
    try {
      await audio.mixdown(inputKeys, outputKey, ctx);
      const beatId = await beats.imports.importFromStorage(
        userId,
        outputKey,
        { title: payload.title, license_note: BEAT_LICENSE_NOTE, import_source: "stems" },
        ctx,
      );
      await repo.setBeat(userId, split.id, beatId, core.clock.now());
      return { beat_id: beatId };
    } catch (error) {
      if (error instanceof AppError && error.code === "duplicate_beat") {
        throw new PermanentJobError("duplicate_beat", "This instrumental is already a beat.");
      }
      if (error instanceof AppError && error.code === "quota_exceeded") {
        throw new PermanentJobError("quota_exceeded", FAILURE_MESSAGES.quota_exceeded);
      }
      throw error;
    } finally {
      await core.storage.delete(outputKey);
    }
  }

  async function handleCleanTake(payload: z.infer<typeof splitPayload>, ctx: JobContext) {
    const userId = ownerOf(ctx);
    const split = await readySplit(userId, payload.split_id);
    const { takes } = recordingsModule(core);
    if (split.source.take_id === null) {
      throw new PermanentJobError("take_missing", "This split wasn't made from a take.");
    }
    try {
      const take = await takes.createCleanedTake(userId, {
        original_take_id: split.source.take_id,
        stem_file_id: split.stems.vocals.file_id,
        idempotency_key: cleanedTakeKey(split.id),
      });
      await repo.setCleanedTake(userId, split.id, take.id, core.clock.now());
      return { take_id: take.id };
    } catch (error) {
      if (error instanceof NotFoundError) {
        throw new PermanentJobError("take_missing", "The take this split came from is gone.");
      }
      if (
        error instanceof AppError &&
        (error.code === "take_limit" || error.code === "quota_exceeded")
      ) {
        throw new PermanentJobError(error.code, error.message);
      }
      throw error;
    }
  }

  function register(): void {
    core.jobs.register("split_stems", {
      payload_schema: splitPayload,
      concurrency: 1,
      timeout_ms: SPLIT_TIMEOUT_MS,
      max_attempts: SPLIT_ATTEMPTS,
      handler: handleSplit,
    });
    core.jobs.register("stems_to_beat", {
      payload_schema: beatPayload,
      concurrency: 1,
      timeout_ms: CONVERT_TIMEOUT_MS,
      max_attempts: CONVERT_ATTEMPTS,
      handler: handleBeat,
    });
    core.jobs.register("clean_take", {
      payload_schema: splitPayload,
      concurrency: 1,
      timeout_ms: CONVERT_TIMEOUT_MS,
      max_attempts: CONVERT_ATTEMPTS,
      handler: handleCleanTake,
    });
  }

  return { register, failSplit, stemFileIds, deleteFiles };
}

function newAnalysisId(): string {
  return randomBytes(ANALYSIS_ID_BYTES).toString("hex");
}

export function cleanedTakeKey(splitId: string): string {
  return `stems_clean_${splitId}`;
}

export type StemsJobs = ReturnType<typeof createStemsJobs>;

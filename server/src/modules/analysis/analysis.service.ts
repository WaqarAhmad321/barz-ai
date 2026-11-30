import {
  analyzeBeatJobPayload,
  beatAnalysis,
  ingestAudioJobPayload,
  type BeatAnalysis,
  type BeatAnalysisState,
  type JobRef,
} from "@barz/shared";
import type { CoreServices } from "../../app.js";
import { ConflictError, NotFoundError } from "../../core/http/errors.js";
import {
  AudioBusyError,
  AudioRejectedError,
  AudioUnavailableError,
} from "../../core/integrations/audio-service.js";
import { JobDeferred, PermanentJobError } from "../../core/jobs/errors.js";
import type { JobContext } from "../../core/jobs/queue.js";
import type { AnalysisRecord, AnalysisRepository } from "./analysis.repository.js";
import { beatAnalysisResponse, ingestResponse, type OutputFile } from "./audio-contracts.js";
import { subjectAdapter, type AudioSubjectAdapter, type SubjectKind } from "./subjects.js";

const MINUTE_MS = 60_000;
const INGEST_TIMEOUT_MS = 4 * MINUTE_MS;
const BEAT_TIMEOUT_MS = 4 * MINUTE_MS;
const JOB_TIMEOUT_MS = 5 * MINUTE_MS;
const JOB_ATTEMPTS = 3;
const PERMANENT_INGEST_CODES: ReadonlySet<string> = new Set([
  "audio_unreadable",
  "no_audio_stream",
  "duration_out_of_range",
]);

function ingestFailureCode(serviceCode: string): string {
  if (PERMANENT_INGEST_CODES.has(serviceCode)) {
    return serviceCode;
  }
  return serviceCode === "audio_response_invalid" ? serviceCode : "ingest_failed";
}

function requireAdapter(core: CoreServices, kind: SubjectKind): AudioSubjectAdapter {
  const adapter = subjectAdapter(core, kind);
  if (adapter === null) {
    throw new PermanentJobError(
      "subject_unavailable",
      "This kind of audio can't be processed yet.",
    );
  }
  return adapter;
}

// The beat result as the shared contract shows it, from the stored record.
function toBeatAnalysis(record: AnalysisRecord): BeatAnalysis | null {
  if (record.beat === null || record.analyzer_version === null || record.data_file_id === null) {
    return null;
  }
  const parsed = beatAnalysis.safeParse({
    ...record.beat,
    id: record.id,
    analyzer_version: record.analyzer_version,
    models: [],
    data_file_id: record.data_file_id,
    duration_ms: record.duration_ms ?? 0,
    created_at: record.created_at.toISOString(),
    completed_at: record.completed_at?.toISOString() ?? null,
  });
  return parsed.success ? parsed.data : null;
}

export function createAnalysisService(core: CoreServices, repo: AnalysisRepository) {
  async function storageKeyOf(userId: string, fileId: string): Promise<string> {
    const file = await core.files.getFileForOwner(userId, fileId);
    if (file === null) {
      throw new PermanentJobError("input_not_found", "The audio file for this job is gone.");
    }
    return file.storage_key;
  }

  async function record(
    userId: string,
    kind: SubjectKind | "analysis",
    output: OutputFile,
    durationMs: number | null,
  ) {
    const file = await core.files.createFileRecord(userId, {
      kind,
      storage_key: output.key,
      mime: output.mime,
      ext: output.ext,
      bytes: output.bytes,
      sha256: output.sha256,
      duration_ms: durationMs,
    });
    return file.id;
  }

  async function deleteFiles(userId: string, fileIds: readonly string[]): Promise<void> {
    for (const fileId of fileIds) {
      await core.files.deleteFileForOwner(userId, fileId);
    }
  }

  async function enqueueIngest(userId: string, kind: SubjectKind, id: string): Promise<JobRef> {
    return core.jobs.enqueue("ingest_audio", { subject: { kind, id } }, userId, {
      dedupe_key: `ingest:${kind}:${id}`,
    });
  }

  // One queued run per beat; a change while one is running asks for one more run after it.
  async function enqueueBeatAnalysis(userId: string, beatId: string): Promise<JobRef> {
    const active = await repo.findActive(userId, "beat", beatId);
    if (active !== null && active.job_id !== null) {
      if (active.status === "running") {
        await repo.requestRerun(userId, active.id);
      }
      return { id: active.job_id, status: active.status === "running" ? "running" : "queued" };
    }
    const created = await repo.createQueued(userId, "beat", beatId, {}, core.clock.now());
    const job = await core.jobs.enqueue(
      "analyze_beat",
      { beat_id: beatId, analysis_id: created.id },
      userId,
      // Keyed by the analysis, not the beat: a re-run queued by a finishing run must not be
      // merged into that still-running job.
      { dedupe_key: `analyze_beat:${created.id}` },
    );
    await repo.setJob(userId, created.id, job.id);
    await requireAdapter(core, "beat").setAnalysisStatus(userId, beatId, "pending");
    return job;
  }

  async function runIngest(kind: SubjectKind, id: string, ctx: JobContext): Promise<void> {
    const userId = ctx.owner_id;
    if (userId === null) {
      return;
    }
    const adapter = requireAdapter(core, kind);
    const subject = await adapter.load(userId, id);
    if (subject === null || subject.status === "deleting" || subject.files.processing_id !== null) {
      return;
    }
    const inputKey = await storageKeyOf(userId, subject.files.original_id);
    const outputs = {
      processing: core.storage.newKey(kind, "flac"),
      sync: core.storage.newKey(kind, "flac"),
      stream: core.storage.newKey(kind, "m4a"),
      peaks: core.storage.newKey(kind, "json"),
    };
    let result;
    try {
      result = await core.audio.request(
        "/v1/ingest/audio",
        { subject: kind, input_key: inputKey, outputs },
        ingestResponse,
        { timeoutMs: INGEST_TIMEOUT_MS, jobId: ctx.job_id, userId },
      );
    } catch (error) {
      if (error instanceof AudioBusyError) {
        throw new JobDeferred(error.retryAfterMs);
      }
      if (error instanceof AudioRejectedError) {
        await adapter.markIngestFailed(userId, id, ingestFailureCode(error.serviceCode));
        throw new PermanentJobError(
          ingestFailureCode(error.serviceCode),
          "This audio couldn't be processed.",
          { cause: error },
        );
      }
      if (error instanceof AudioUnavailableError && ctx.attempt >= JOB_ATTEMPTS) {
        await adapter.markIngestFailed(userId, id, "ingest_failed");
      }
      throw error;
    }
    const processingId = await record(userId, kind, result.processing, result.duration_ms);
    const syncId =
      result.sync === null
        ? processingId
        : await record(userId, kind, result.sync, result.duration_ms);
    const streamId = await record(userId, kind, result.stream, result.duration_ms);
    const peaksId = await record(userId, kind, result.peaks, null);
    await adapter.applyIngest(userId, id, {
      files: {
        processing_id: processingId,
        sync_id: syncId,
        stream_id: streamId,
        peaks_id: peaksId,
      },
      duration_ms: result.duration_ms,
      original: {
        format: result.original.container,
        codec: result.original.codec,
        sample_rate_hz: result.original.sample_rate,
        channels: result.original.channels,
        bit_depth: result.original.bit_depth,
      },
    });
    if (kind === "beat") {
      await enqueueBeatAnalysis(userId, id);
    }
  }

  async function runBeatAnalysis(
    beatId: string,
    analysisId: string,
    ctx: JobContext,
  ): Promise<void> {
    const userId = ctx.owner_id;
    if (userId === null) {
      return;
    }
    const adapter = requireAdapter(core, "beat");
    const analysis = await repo.find(userId, analysisId);
    if (analysis === null || analysis.status === "ready" || analysis.status === "cancelled") {
      return;
    }
    const beat = await adapter.load(userId, beatId);
    if (beat === null || beat.status === "deleting" || beat.files.processing_id === null) {
      await repo.markEnded(userId, analysisId, "cancelled", null, core.clock.now());
      return;
    }
    await repo.markRunning(userId, analysisId, core.clock.now());
    await adapter.setAnalysisStatus(userId, beatId, "running");
    const hints = beat.hints ?? { bpm: null, downbeat_shift: 0 };
    const inputs = {
      processing_file_id: beat.files.processing_id,
      hints: { bpm: hints.bpm, downbeat_shift: hints.downbeat_shift },
    };
    let result;
    try {
      result = await core.audio.request(
        "/v1/analyze/beat",
        {
          analysis_id: analysisId,
          input_key: await storageKeyOf(userId, beat.files.processing_id),
          outputs: { data: core.storage.newKey("analysis", "json") },
          hints: { bpm: hints.bpm, downbeat_shift: hints.downbeat_shift },
        },
        beatAnalysisResponse,
        { timeoutMs: BEAT_TIMEOUT_MS, jobId: ctx.job_id, userId },
      );
    } catch (error) {
      if (error instanceof AudioBusyError) {
        throw new JobDeferred(error.retryAfterMs);
      }
      const final = error instanceof AudioRejectedError || ctx.attempt >= JOB_ATTEMPTS;
      if (final) {
        const code = error instanceof AudioRejectedError ? error.serviceCode : "analysis_failed";
        await repo.markEnded(
          userId,
          analysisId,
          "failed",
          { code, message: "The beat couldn't be analysed." },
          core.clock.now(),
        );
        await adapter.setAnalysisStatus(userId, beatId, "failed");
      }
      if (error instanceof AudioRejectedError) {
        throw new PermanentJobError(error.serviceCode, "The beat couldn't be analysed.", {
          cause: error,
        });
      }
      throw error;
    }
    const dataFileId = await record(userId, "analysis", result.data_file, null);
    const { analyzer_version, params_hash, duration_ms } = result;
    const beatResult = {
      tempo: result.tempo,
      grid: result.grid,
      key: result.key,
      loudness: result.loudness,
      energy: result.energy,
      vocal_band_density: result.vocal_band_density,
      sections: result.sections,
    };
    await repo.saveBeat(
      userId,
      analysisId,
      {
        beat: beatResult,
        analyzer_version,
        params_hash,
        duration_ms,
        data_file_id: dataFileId,
        inputs,
      },
      core.clock.now(),
    );
    await adapter.applyBeatAnalysis?.(userId, beatId, {
      tempo_source: result.tempo.source,
      bpm_detected: result.tempo.bpm,
      bpm_confidence: Math.min(1, Math.max(0, result.tempo.confidence)),
      key_detected: {
        pitch_class: result.key.pitch_class,
        mode: result.key.mode,
        confidence: Math.min(1, Math.max(0, result.key.confidence)),
      },
      energy_mean: Math.min(1, Math.max(0, result.energy.mean)),
    });
    await adapter.setAnalysisStatus(userId, beatId, "ready");
    await deleteFiles(userId, await repo.prune(userId, "beat", beatId));
    if (
      analysis.rerun_requested ||
      (await repo.find(userId, analysisId))?.rerun_requested === true
    ) {
      await enqueueBeatAnalysis(userId, beatId);
    }
  }

  return {
    enqueueIngest,
    enqueueBeatAnalysis,

    registerJobs(): void {
      core.jobs.register("ingest_audio", {
        payload_schema: ingestAudioJobPayload,
        concurrency: 1,
        timeout_ms: JOB_TIMEOUT_MS,
        max_attempts: JOB_ATTEMPTS,
        async handler({ subject }, ctx) {
          await runIngest(subject.kind, subject.id, ctx);
          return undefined;
        },
      });
      core.jobs.register("analyze_beat", {
        payload_schema: analyzeBeatJobPayload,
        concurrency: 1,
        timeout_ms: JOB_TIMEOUT_MS,
        max_attempts: JOB_ATTEMPTS,
        async handler({ beat_id, analysis_id }, ctx) {
          await runBeatAnalysis(beat_id, analysis_id, ctx);
          return undefined;
        },
      });
    },

    async beatState(userId: string, beatId: string): Promise<BeatAnalysisState> {
      const subject = await subjectAdapter(core, "beat")?.load(userId, beatId);
      if (subject === undefined || subject === null || subject.status === "deleting") {
        throw new NotFoundError();
      }
      const [latest, ready] = await Promise.all([
        repo.findLatest(userId, "beat", beatId),
        repo.findLatestReady(userId, "beat", beatId),
      ]);
      const running =
        latest !== null && (latest.status === "queued" || latest.status === "running");
      return {
        status: latest?.status ?? "none",
        job:
          running && latest.job_id !== null
            ? { id: latest.job_id, status: latest.status === "running" ? "running" : "queued" }
            : null,
        progress:
          running && latest.progress !== null
            ? { stage: "analyze", percent: latest.progress.percent }
            : null,
        analysis: ready === null ? null : toBeatAnalysis(ready),
        outdated: false,
        stale_reasons: [],
      };
    },

    async rerunBeat(userId: string, beatId: string): Promise<JobRef> {
      const subject = await subjectAdapter(core, "beat")?.load(userId, beatId);
      if (subject === undefined || subject === null || subject.status === "deleting") {
        throw new NotFoundError();
      }
      if (subject.files.processing_id === null) {
        throw new ConflictError(
          "beat_not_ready",
          "This beat is still processing. Try again when it's ready.",
        );
      }
      return enqueueBeatAnalysis(userId, beatId);
    },

    async deleteAllForSubject(userId: string, kind: SubjectKind, subjectId: string): Promise<void> {
      await deleteFiles(userId, await repo.deleteForSubject(userId, kind, subjectId));
    },

    async deleteAllForUser(userId: string): Promise<void> {
      await repo.deleteAllForUser(userId);
    },
  };
}

export type AnalysisService = ReturnType<typeof createAnalysisService>;

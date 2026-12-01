import {
  analyzeTakeJobPayload,
  deliverySummary,
  feedbackResult,
  type FeedbackResult,
  type FeedbackState,
  takeAnalysis,
  type JobRef,
  type TakeAnalysis,
  type TakeComparison,
  type TakeAnalysisState,
} from "@barz/shared";
import type { CoreServices } from "../../app.js";
import { AppError, ConflictError, NotFoundError } from "../../core/http/errors.js";
import { AudioBusyError, AudioRejectedError } from "../../core/integrations/audio-service.js";
import { JobDeferred, PermanentJobError } from "../../core/jobs/errors.js";
import type { JobContext } from "../../core/jobs/queue.js";
import { lyricEngine } from "../../core/text/lyric-engine.js";
import { songsModule } from "../songs/index.js";
import type { AnalysisRecord, AnalysisRepository } from "./analysis.repository.js";
import { z } from "zod";
import {
  takeAlignResponse,
  takeDeliveryResponse,
  takeSignalResponse,
  type TakeAlignResponse,
} from "./audio-contracts.js";
import { compareTakes } from "./comparison.js";
import { buildFeedbackDigest, feedbackGate, keepKnownBars } from "./feedback.js";
import { deleteFiles, recordOutput, storageKeyOf } from "./files.js";
import { lyricTokens } from "./lyric-tokens.js";
import { subjectAdapter, type AudioSubjectAdapter, type TakeContext } from "./subjects.js";

export type TakeStage = "signal" | "align" | "delivery";
type StaleReason = TakeAnalysisState["stale_reasons"][number];

const SECOND_MS = 1000;
const BEAT_WAIT_MS = 15 * SECOND_MS;
const BEAT_WAITS_MAX = 20;
const SIGNAL_TIMEOUT_MS = 150 * SECOND_MS;
const ALIGN_TIMEOUT_MS = 300 * SECOND_MS;
const DELIVERY_TIMEOUT_MS = 30 * SECOND_MS;
const JOB_TIMEOUT_MS = 10 * 60 * SECOND_MS;
const JOB_ATTEMPTS = 3;
const LOSSLESS = /^(pcm|flac|alac)/u;
const MIN_KEY_CONFIDENCE = 0.5;

const stageData = z.object({
  signal: takeSignalResponse,
  signal_data_id: z.string(),
  signal_data_key: z.string(),
  align: takeAlignResponse.nullable(),
  written_syllables: z.record(z.string(), z.number()),
});
type StageData = z.infer<typeof stageData>;

const PROFILE_TAKES = 20;
const PROFILE_TAKES_MIN = 3;

export interface DeliveryProfile {
  readonly takes: number;
  readonly delivered_rate: number;
  readonly pocket_ms: number | null;
}

function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

const storedFeedback = z.object({
  status: z.enum(["queued", "running", "ready", "failed"]),
  job_id: z.string().nullable(),
  result: feedbackResult.nullable(),
  created_at: z.string().nullable(),
});
type StoredFeedback = z.infer<typeof storedFeedback>;

function feedbackOf(record: AnalysisRecord): StoredFeedback | null {
  const parsed = storedFeedback.safeParse(record.feedback);
  return parsed.success ? parsed.data : null;
}

const NO_FEEDBACK: FeedbackState = {
  status: "none",
  analysis_id: null,
  job: null,
  feedback: null,
  model: null,
  failure: null,
  created_at: null,
};

interface BeatInput {
  readonly inputKey: string;
  readonly beat: { processingKey: string; beatAnalysisId: string | null } | null;
  readonly grid: { beats_ms: number[]; downbeats_ms: number[]; bpm: number; source: "beat" } | null;
  readonly keyHint: { pitch_class: number; mode: "major" | "minor"; confidence: number } | null;
}

// The parts of a stored beat analysis a take needs: its grid, tempo and key.
const storedBeat = z.object({
  grid: z.object({ beats_ms: z.array(z.number()), downbeats_ms: z.array(z.number()) }),
  tempo: z.object({ bpm: z.number() }),
  key: z.object({
    pitch_class: z.number().int(),
    mode: z.enum(["major", "minor"]),
    confidence: z.number(),
  }),
});

function fallbackAlignment(reason: "no_lyrics" | "role_adlib") {
  return {
    method: "onset_fallback" as const,
    model: null,
    coverage: 0,
    mean_confidence: null,
    margin_per_frame: null,
    failure_reason: reason,
    skipped_bar_refs: [],
    repeated: [],
    unplaced: [],
  };
}

function alignmentOf(align: TakeAlignResponse | null, role: TakeContext["role"]) {
  if (align === null) {
    return fallbackAlignment(role === "adlib" ? "role_adlib" : "no_lyrics");
  }
  return {
    method: align.method,
    model: align.model,
    coverage: Math.min(1, Math.max(0, align.coverage)),
    mean_confidence: align.mean_confidence,
    margin_per_frame: align.margin_per_frame,
    failure_reason: align.failure_reason,
    skipped_bar_refs: align.skipped_bar_refs,
    repeated: align.repeated,
    unplaced: align.unplaced,
  };
}

// What the analysis was run with, to tell later whether it is out of date.
function inputsOf(take: TakeContext, beatAnalysisId: string | null) {
  return {
    processing_file_id: take.processing_id,
    beat_analysis_id: beatAnalysisId,
    offset_ms: take.offset_ms,
    lyric_version_id: take.lyric_version_id,
    section_indexes: take.section_indexes,
    role: take.role,
    beat_id: take.beat_id,
  };
}

function sameIndexes(stored: unknown, current: readonly number[] | null): boolean {
  return JSON.stringify(stored ?? null) === JSON.stringify(current);
}

function staleReasons(
  record: AnalysisRecord,
  take: TakeContext,
  beatAnalysisId: string | null,
): StaleReason[] {
  const inputs = record.inputs;
  const reasons: StaleReason[] = [];
  if (inputs.beat_id !== take.beat_id) reasons.push("beat_changed");
  else if (take.beat_id !== null && inputs.beat_analysis_id !== beatAnalysisId) {
    reasons.push("grid_changed");
  }
  if (
    inputs.lyric_version_id !== take.lyric_version_id ||
    !sameIndexes(inputs.section_indexes, take.section_indexes)
  ) {
    reasons.push("lyrics_changed");
  }
  if (inputs.role !== take.role) reasons.push("role_changed");
  if (inputs.offset_ms !== take.offset_ms) reasons.push("offset_changed");
  return reasons;
}

function stagesFor(reasons: readonly StaleReason[]): TakeStage[] {
  if (reasons.includes("beat_changed")) return ["signal", "align", "delivery"];
  if (reasons.includes("lyrics_changed") || reasons.includes("role_changed"))
    return ["align", "delivery"];
  if (reasons.length > 0) return ["delivery"];
  return [];
}

function isLossless(codec: string | null): boolean {
  return codec !== null && LOSSLESS.test(codec);
}

export function createTakeAnalysis(core: CoreServices, repo: AnalysisRepository) {
  const songs = songsModule(core);
  const adapter = (): AudioSubjectAdapter => {
    const registered = subjectAdapter(core, "take");
    if (registered === null) {
      throw new PermanentJobError("subject_unavailable", "Takes can't be analysed yet.");
    }
    return registered;
  };

  async function loadTake(userId: string, takeId: string): Promise<TakeContext | null> {
    return (await adapter().loadTake?.(userId, takeId)) ?? null;
  }

  async function currentStaleReasons(userId: string, record: AnalysisRecord, take: TakeContext) {
    const beatAnalysis =
      take.beat_id === null ? null : await repo.findLatestReady(userId, "beat", take.beat_id);
    return staleReasons(record, take, beatAnalysis?.id ?? null);
  }

  // One queued run per take; asking again merges the stages, and a change while one runs
  // queues one more run after it.
  async function enqueue(
    userId: string,
    takeId: string,
    stages: readonly TakeStage[],
  ): Promise<JobRef> {
    const active = await repo.findActive(userId, "take", takeId);
    if (active !== null && active.job_id !== null) {
      if (active.status === "running") {
        await repo.requestRerun(userId, active.id);
      } else {
        await repo.mergeStages(userId, active.id, stages);
      }
      return { id: active.job_id, status: active.status === "running" ? "running" : "queued" };
    }
    const take = await loadTake(userId, takeId);
    const created = await repo.createQueued(userId, "take", takeId, {}, core.clock.now(), {
      ...(take === null ? {} : { song_id: take.song_id }),
      stages: [...stages],
    });
    const job = await core.jobs.enqueue(
      "analyze_take",
      { take_id: takeId, analysis_id: created.id },
      userId,
      {
        dedupe_key: `analyze_take:${created.id}`,
      },
    );
    await repo.setJob(userId, created.id, job.id);
    await adapter().setAnalysisStatus(userId, takeId, "pending");
    return job;
  }

  async function callAudio<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof AudioBusyError) {
        throw new JobDeferred(error.retryAfterMs);
      }
      if (error instanceof AudioRejectedError) {
        throw new PermanentJobError(error.serviceCode, "The take couldn't be analysed.", {
          cause: error,
        });
      }
      throw error;
    }
  }

  async function beatInput(userId: string, take: TakeContext): Promise<BeatInput> {
    const inputKey = await storageKeyOf(core, userId, take.processing_id ?? "");
    const none = { inputKey, beat: null, grid: null, keyHint: null };
    if (take.beat_id === null) {
      return none;
    }
    const beatAdapter = subjectAdapter(core, "beat");
    const beat = await beatAdapter?.load(userId, take.beat_id);
    const ready = await repo.findLatestReady(userId, "beat", take.beat_id);
    const parsed = storedBeat.safeParse(ready?.beat);
    if (
      beat === undefined ||
      beat === null ||
      beat.files.processing_id === null ||
      !parsed.success
    ) {
      return none;
    }
    const analysis = parsed.data;
    const key = analysis.key;
    return {
      inputKey,
      beat: {
        processingKey: await storageKeyOf(core, userId, beat.files.processing_id),
        beatAnalysisId: ready?.id ?? null,
      },
      grid: {
        beats_ms: analysis.grid.beats_ms,
        downbeats_ms: analysis.grid.downbeats_ms,
        bpm: analysis.tempo.bpm,
        source: "beat" as const,
      },
      keyHint: key.confidence >= MIN_KEY_CONFIDENCE ? key : null,
    };
  }

  async function run(takeId: string, analysisId: string, ctx: JobContext): Promise<void> {
    const userId = ctx.owner_id;
    if (userId === null) {
      return;
    }
    const analysis = await repo.find(userId, analysisId);
    if (analysis === null || analysis.status === "ready" || analysis.status === "cancelled") {
      return;
    }
    const take = await loadTake(userId, takeId);
    if (take?.processing_id === undefined || take.processing_id === null) {
      await repo.markEnded(userId, analysisId, "cancelled", null, core.clock.now());
      return;
    }
    // A take waits for its beat's grid; after 20 waits it goes on without one.
    if (
      take.beat_id !== null &&
      (await repo.findLatestReady(userId, "beat", take.beat_id)) === null
    ) {
      const beatRun = await repo.findActive(userId, "beat", take.beat_id);
      if (beatRun !== null && analysis.beat_wait_count < BEAT_WAITS_MAX) {
        await repo.countBeatWait(userId, analysisId);
        throw new JobDeferred(BEAT_WAIT_MS);
      }
    }
    const fail = async (error: unknown) => {
      const final =
        !(error instanceof JobDeferred) &&
        (error instanceof PermanentJobError || ctx.attempt >= JOB_ATTEMPTS);
      if (final) {
        const code = error instanceof PermanentJobError ? error.code : "analysis_failed";
        await repo.markEnded(
          userId,
          analysisId,
          "failed",
          { code, message: "The take couldn't be analysed." },
          core.clock.now(),
        );
        await adapter().setAnalysisStatus(userId, takeId, "failed");
      }
    };
    try {
      await analyse(userId, takeId, analysisId, analysis, take, ctx);
    } catch (error) {
      await fail(error);
      throw error;
    }
  }

  async function signalStage(
    userId: string,
    takeId: string,
    analysisId: string,
    take: TakeContext,
    beat: BeatInput,
    ctx: JobContext,
  ) {
    await repo.setProgress(userId, analysisId, "signal", 0);
    await ctx.progress(5);
    const signalKey = core.storage.newKey("analysis", "json");
    const signal = await callAudio(() =>
      core.audio.request(
        "/v1/analyze/take/signal",
        {
          analysis_id: analysisId,
          input_key: beat.inputKey,
          outputs: { data: signalKey },
          original_lossless: isLossless(take.original_codec),
          ...(beat.beat === null
            ? {}
            : {
                beat: {
                  processing_key: beat.beat.processingKey,
                  offset_ms: take.offset_ms,
                  contains_beat: take.timing_hint === "contains_beat",
                  ...(beat.keyHint === null ? {} : { key: beat.keyHint }),
                },
              }),
        },
        takeSignalResponse,
        { timeoutMs: SIGNAL_TIMEOUT_MS, jobId: ctx.job_id, userId },
      ),
    );
    const signalDataId = await recordOutput(core, userId, "analysis", signal.data_file, null);
    const measured = signal.bleed?.measured_offset_ms;
    if (take.timing_hint === "contains_beat" && measured !== undefined && measured !== null) {
      await adapter().applyMeasuredAnchor?.(
        userId,
        takeId,
        measured,
        signal.bleed?.confidence ?? 0,
      );
    }
    return { signal, signal_data_id: signalDataId, signal_data_key: signalKey };
  }

  async function alignStage(
    userId: string,
    analysisId: string,
    take: TakeContext,
    inputKey: string,
    ctx: JobContext,
  ) {
    if (take.role === "adlib" || take.lyric_version_id === null) {
      return { align: null, written_syllables: {} };
    }
    await repo.setProgress(userId, analysisId, "align", 35);
    await ctx.progress(35);
    const { draft } = await songs.getDraft(userId, take.song_id, {
      version_id: take.lyric_version_id,
    });
    const tokens = lyricTokens(await lyricEngine(), draft, take.section_indexes);
    if (tokens.bars.length === 0) {
      return { align: null, written_syllables: tokens.written_syllables };
    }
    const align = await callAudio(() =>
      core.audio.request(
        "/v1/analyze/take/align",
        { analysis_id: analysisId, input_key: inputKey, bars: tokens.bars },
        takeAlignResponse,
        { timeoutMs: ALIGN_TIMEOUT_MS, jobId: ctx.job_id, userId },
      ),
    );
    return { align, written_syllables: tokens.written_syllables };
  }

  async function deliveryStage(
    userId: string,
    analysisId: string,
    take: TakeContext,
    beat: BeatInput,
    stage: StageData,
    ctx: JobContext,
  ) {
    await repo.setProgress(userId, analysisId, "delivery", 85);
    await ctx.progress(85);
    const { signal, align } = stage;
    const estimated = signal.take_tempo;
    const grid =
      beat.grid ??
      (estimated === null
        ? null
        : {
            beats_ms: estimated.beats_ms,
            downbeats_ms: estimated.downbeats_ms,
            bpm: estimated.bpm,
            source: "estimated_from_take" as const,
          });
    return callAudio(() =>
      core.audio.request(
        "/v1/analyze/take/delivery",
        {
          analysis_id: analysisId,
          duration_ms: Math.max(1, signal.duration_ms),
          signal_data_key: stage.signal_data_key,
          offset_ms: take.offset_ms,
          role: take.role,
          take_source: take.source,
          grid: grid !== null && grid.beats_ms.length >= 2 ? grid : null,
          nuclei: signal.nuclei,
          activity: signal.activity,
          breaths: signal.breaths,
          alignment:
            align === null
              ? null
              : {
                  method: align.method,
                  mean_confidence: align.mean_confidence,
                  performed_bars: align.performed_bars,
                  unplaced: align.unplaced,
                },
          written_syllables: stage.written_syllables,
          bleed:
            signal.bleed === null
              ? null
              : {
                  detected: signal.bleed.detected,
                  measured_offset_ms: signal.bleed.measured_offset_ms,
                },
        },
        takeDeliveryResponse,
        { timeoutMs: DELIVERY_TIMEOUT_MS, jobId: ctx.job_id, userId },
      ),
    );
  }

  // A run re-does only what its requested stages need: a nudge re-times from the stored signal
  // and alignment, new lyrics or role re-align on the stored signal, a new beat re-does all.
  async function analyse(
    userId: string,
    takeId: string,
    analysisId: string,
    analysis: AnalysisRecord,
    initial: TakeContext,
    ctx: JobContext,
  ) {
    await repo.markRunning(userId, analysisId, core.clock.now());
    await adapter().setAnalysisStatus(userId, takeId, "running");
    const beat = await beatInput(userId, initial);
    const previous = await repo.findLatestReady(userId, "take", takeId);
    const stored = stageData.safeParse(previous?.stage_data);
    const reusable = stored.success ? stored.data : null;
    const requested = new Set(analysis.requested_stages);
    const all = requested.size === 0 || reusable === null;

    const signalPart =
      all || requested.has("signal")
        ? await signalStage(userId, takeId, analysisId, initial, beat, ctx)
        : reusable;
    // The signal can move a `contains_beat` take's anchor, so read the take again.
    const take = (await loadTake(userId, takeId)) ?? initial;
    const alignPart =
      all || requested.has("signal") || requested.has("align")
        ? await alignStage(userId, analysisId, take, beat.inputKey, ctx)
        : reusable;
    const stage: StageData = {
      signal: signalPart.signal,
      signal_data_id: signalPart.signal_data_id,
      signal_data_key: signalPart.signal_data_key,
      align: alignPart.align,
      written_syllables: alignPart.written_syllables,
    };
    const delivery = await deliveryStage(userId, analysisId, take, beat, stage, ctx);
    const { signal } = stage;
    await repo.saveTake(
      userId,
      analysisId,
      {
        take: {
          quality: signal.quality,
          breaths: signal.breaths,
          pitch: signal.pitch,
          bleed: signal.bleed,
          bleed_skipped_reason: signal.bleed_skipped_reason,
          take_tempo: signal.take_tempo,
          alignment: alignmentOf(stage.align, take.role),
          timing_unit: delivery.timing_unit,
          grid_source: delivery.grid_source,
          timing_skipped_reason: delivery.timing_skipped_reason,
          summary: delivery.summary,
          bars: delivery.bars,
          words: delivery.words,
          pauses: delivery.pauses,
          breath_plan: delivery.breath_plan,
          pronunciation: delivery.pronunciation,
          double_sync: delivery.double_sync,
        },
        stage_data: stage,
        analyzer_version: delivery.analyzer_version,
        params_hash: delivery.params_hash,
        duration_ms: signal.duration_ms,
        data_file_id: stage.signal_data_id,
        inputs: inputsOf(take, beat.beat?.beatAnalysisId ?? null),
      },
      core.clock.now(),
    );
    await adapter().setAnalysisStatus(userId, takeId, "ready");
    await ctx.progress(100);
    await deleteFiles(core, userId, await repo.prune(userId, "take", takeId));
    await requeueIfChanged(userId, takeId, analysisId);
  }

  // A take edited while its analysis ran gets one more run for what changed.
  async function requeueIfChanged(userId: string, takeId: string, analysisId: string) {
    const [saved, take] = await Promise.all([
      repo.find(userId, analysisId),
      loadTake(userId, takeId),
    ]);
    if (saved === null || take === null) {
      return;
    }
    const stages = stagesFor(await currentStaleReasons(userId, saved, take));
    if (stages.length > 0 || saved.rerun_requested) {
      await enqueue(userId, takeId, stages.length > 0 ? stages : ["delivery"]);
    }
  }

  function toTakeAnalysis(record: AnalysisRecord): TakeAnalysis | null {
    if (record.take === null || record.analyzer_version === null || record.data_file_id === null) {
      return null;
    }
    const parsed = takeAnalysis.safeParse({
      ...record.take,
      id: record.id,
      analyzer_version: record.analyzer_version,
      models: [],
      data_file_id: record.data_file_id,
      duration_ms: record.duration_ms ?? 0,
      created_at: record.created_at.toISOString(),
      completed_at: record.completed_at?.toISOString() ?? null,
    });
    if (!parsed.success) {
      core.logger.error(
        { analysis_id: record.id, issues: parsed.error.issues.length },
        "a stored take analysis failed its contract",
      );
    }
    return parsed.success ? parsed.data : null;
  }

  return {
    enqueue,

    register(): void {
      core.jobs.register("analyze_take", {
        payload_schema: analyzeTakeJobPayload,
        concurrency: 1,
        timeout_ms: JOB_TIMEOUT_MS,
        max_attempts: JOB_ATTEMPTS,
        async handler({ take_id, analysis_id }, ctx) {
          await run(take_id, analysis_id, ctx);
          return undefined;
        },
      });
    },

    async state(userId: string, takeId: string): Promise<TakeAnalysisState> {
      const take = await loadTake(userId, takeId);
      if (take === null) {
        throw new NotFoundError();
      }
      const [latest, ready] = await Promise.all([
        repo.findLatest(userId, "take", takeId),
        repo.findLatestReady(userId, "take", takeId),
      ]);
      const running =
        latest !== null && (latest.status === "queued" || latest.status === "running");
      const progressStage = latest?.progress?.stage;
      return {
        status: latest?.status ?? "none",
        job:
          running && latest.job_id !== null
            ? { id: latest.job_id, status: latest.status === "running" ? "running" : "queued" }
            : null,
        progress:
          running &&
          latest.progress !== null &&
          (progressStage === "waiting_for_beat" ||
            progressStage === "signal" ||
            progressStage === "align" ||
            progressStage === "delivery")
            ? { stage: progressStage, percent: latest.progress.percent }
            : null,
        analysis: ready === null ? null : toTakeAnalysis(ready),
        outdated: false,
        stale_reasons: ready === null ? [] : await currentStaleReasons(userId, ready, take),
      };
    },

    // After an edit: queue what the change makes out of date. A run in progress checks again
    // when it ends, and a queued one reads the take when it starts.
    async refresh(userId: string, takeId: string): Promise<void> {
      const [ready, take] = await Promise.all([
        repo.findLatestReady(userId, "take", takeId),
        loadTake(userId, takeId),
      ]);
      const stages =
        ready === null || take === null
          ? []
          : stagesFor(await currentStaleReasons(userId, ready, take));
      if (stages.length > 0) {
        await enqueue(userId, takeId, stages);
      }
    },

    async rerun(userId: string, takeId: string, stages: "all" | "delivery"): Promise<JobRef> {
      const take = await loadTake(userId, takeId);
      if (take === null) {
        throw new NotFoundError();
      }
      if (take.processing_id === null) {
        throw new ConflictError(
          "take_not_ready",
          "This take is still processing. Try again when it's ready.",
        );
      }
      return enqueue(
        userId,
        takeId,
        stages === "delivery" ? ["delivery"] : ["signal", "align", "delivery"],
      );
    },

    // Queues AI feedback on the newest ready analysis; one job per analysis at a time.
    async requestFeedback(userId: string, takeId: string): Promise<JobRef> {
      if ((await loadTake(userId, takeId)) === null) {
        throw new NotFoundError();
      }
      const ready = await repo.findLatestReady(userId, "take", takeId);
      if (ready === null || toTakeAnalysis(ready) === null) {
        throw new ConflictError(
          "analysis_not_ready",
          "Feedback needs a finished analysis. Wait for it, then ask again.",
        );
      }
      const current = feedbackOf(ready);
      if (
        current !== null &&
        current.job_id !== null &&
        (current.status === "queued" || current.status === "running")
      ) {
        return { id: current.job_id, status: current.status };
      }
      await feedbackGate(core)?.(userId);
      const job = await core.jobs.enqueue("delivery_feedback", { analysis_id: ready.id }, userId, {
        dedupe_key: `delivery_feedback:${ready.id}`,
      });
      await repo.setFeedback(userId, ready.id, {
        status: "queued",
        job_id: job.id,
        result: current?.result ?? null,
        created_at: current?.created_at ?? null,
      });
      return job;
    },

    async feedbackState(userId: string, takeId: string): Promise<FeedbackState> {
      if ((await loadTake(userId, takeId)) === null) {
        throw new NotFoundError();
      }
      const ready = await repo.findLatestReady(userId, "take", takeId);
      if (ready === null) {
        return NO_FEEDBACK;
      }
      const stored = feedbackOf(ready);
      if (stored === null) {
        return { ...NO_FEEDBACK, analysis_id: ready.id };
      }
      const result = stored.result;
      const active = stored.status === "queued" || stored.status === "running";
      return {
        status: stored.status,
        analysis_id: ready.id,
        job:
          active && stored.job_id !== null
            ? { id: stored.job_id, status: stored.status === "running" ? "running" : "queued" }
            : null,
        feedback: result?.status === "ready" ? result.feedback : null,
        model: result?.status === "ready" ? result.model : null,
        failure:
          stored.status === "failed" && result?.status === "failed"
            ? {
                code: result.code,
                ...(result.resets_at === undefined ? {} : { resets_at: result.resets_at }),
              }
            : null,
        created_at: stored.created_at,
      };
    },

    // What the feedback job sends the AI, or null when the analysis is gone or not ready.
    async feedbackInput(userId: string, analysisId: string): Promise<{ digest: string } | null> {
      const record = await repo.find(userId, analysisId);
      if (record?.status !== "ready" || record.subject.kind !== "take") {
        return null;
      }
      const analysis = toTakeAnalysis(record);
      const take = await loadTake(userId, record.subject.id);
      if (analysis === null || take === null) {
        return null;
      }
      const draft =
        take.lyric_version_id === null
          ? null
          : (await songs.getDraft(userId, take.song_id, { version_id: take.lyric_version_id }))
              .draft;
      return { digest: buildFeedbackDigest(analysis, take, draft) };
    },

    async markFeedbackRunning(userId: string, analysisId: string): Promise<void> {
      const record = await repo.find(userId, analysisId);
      const current = record === null ? null : feedbackOf(record);
      if (current !== null) {
        await repo.setFeedback(userId, analysisId, { ...current, status: "running" });
      }
    },

    // Saves the job's result; items pointing at bars the analysis lacks are dropped.
    async saveFeedback(userId: string, analysisId: string, result: FeedbackResult): Promise<void> {
      const record = await repo.find(userId, analysisId);
      const analysis = record === null ? null : toTakeAnalysis(record);
      if (analysis === null) {
        return;
      }
      const saved: FeedbackResult =
        result.status === "ready"
          ? { ...result, feedback: keepKnownBars(result.feedback, analysis) }
          : result;
      await repo.setFeedback(userId, analysisId, {
        status: saved.status,
        job_id: null,
        result: saved,
        created_at: core.clock.now().toISOString(),
      });
    },

    async compare(userId: string, takeId: string, withId: string): Promise<TakeComparison> {
      const [a, b] = await Promise.all([loadTake(userId, takeId), loadTake(userId, withId)]);
      if (a === null || b === null) {
        throw new NotFoundError();
      }
      if (a.song_id !== b.song_id) {
        throw new AppError("different_songs", "Compare two takes of the same song.");
      }
      const [left, right] = await Promise.all([
        repo.findLatestReady(userId, "take", takeId),
        repo.findLatestReady(userId, "take", withId),
      ]);
      const analysisA = left === null ? null : toTakeAnalysis(left);
      const analysisB = right === null ? null : toTakeAnalysis(right);
      if (analysisA === null || analysisB === null) {
        throw new ConflictError(
          "analysis_not_ready",
          "Both takes need a finished analysis. Wait for it, then compare again.",
        );
      }
      return {
        take_id: takeId,
        with_take_id: withId,
        ...compareTakes(
          { name: a.name, beat_id: a.beat_id, analysis: analysisA },
          { name: b.name, beat_id: b.beat_id, analysis: analysisB },
        ),
      };
    },

    // The artist's usual delivery from their newest 20 aligned main takes; null below 3.
    async deliveryProfile(userId: string): Promise<DeliveryProfile | null> {
      const summaries = (await repo.recentMainDeliveries(userId, PROFILE_TAKES)).flatMap((raw) => {
        const parsed = deliverySummary.safeParse(raw);
        return parsed.success ? [parsed.data] : [];
      });
      const rates = summaries.flatMap((summary) =>
        summary.delivered_rate === null ? [] : [summary.delivered_rate],
      );
      if (rates.length < PROFILE_TAKES_MIN) {
        return null;
      }
      const pockets = summaries.flatMap((summary) =>
        summary.pocket_ms === null ? [] : [summary.pocket_ms],
      );
      return {
        takes: rates.length,
        delivered_rate: medianOf(rates),
        pocket_ms: pockets.length === 0 ? null : medianOf(pockets),
      };
    },

    // The list's quick facts: status, pocket, tightness and quality warnings per take.
    async summaries(userId: string, takeIds: readonly string[]) {
      const latest = await repo.latestReadyForSubjects(userId, "take", takeIds);
      const summaries = new Map<
        string,
        { pocket_ms: number | null; tightness_ms: number | null; quality_warnings: number }
      >();
      for (const [takeId, record] of latest) {
        const analysis = toTakeAnalysis(record);
        if (analysis !== null) {
          summaries.set(takeId, {
            pocket_ms: analysis.summary.pocket_ms,
            tightness_ms: analysis.summary.tightness_ms,
            quality_warnings: Object.values(analysis.quality.statuses).filter(
              (status) => status !== "ok",
            ).length,
          });
        }
      }
      return summaries;
    },

    latestAnalysis: async (userId: string, takeId: string) => {
      const ready = await repo.findLatestReady(userId, "take", takeId);
      return ready === null ? null : toTakeAnalysis(ready);
    },
  };
}

export type TakeAnalysisService = ReturnType<typeof createTakeAnalysis>;

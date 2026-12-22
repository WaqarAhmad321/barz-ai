import { createHash } from "node:crypto";
import { z } from "zod";
import {
  render as renderContract,
  renderJobPayload,
  renderSweepJobPayload,
  type JobRef,
  type Render,
  type RenderRequest,
  type Take,
} from "@barz/shared";
import type { CoreServices } from "../../app.js";
import { AppError, ConflictError, NotFoundError, ValidationError } from "../../core/http/errors.js";
import { AudioBusyError, AudioRejectedError } from "../../core/integrations/audio-service.js";
import { JobDeferred, PermanentJobError } from "../../core/jobs/errors.js";
import type { JobContext } from "../../core/jobs/queue.js";
import { beatsModule } from "../beats/index.js";
import { createProfileService } from "../profile/profile.service.js";
import { recordingsModule } from "../recordings/index.js";
import { songsModule } from "../songs/index.js";
import {
  chainResponse,
  masterPlanResponse,
  masterResponse,
  mixPlanResponse,
  mixResponse,
} from "./dsp-client.js";
import type { DspInfo } from "./dsp-info.js";
import type { MixRecord, MixRepository, TrackRecord } from "./mix.repository.js";
import type {
  NewRender,
  OutputKeys,
  RenderFormat,
  RenderKind,
  RenderRange,
  RenderRecord,
  RendersRepository,
  RenderUpdate,
} from "./renders.repository.js";

const SECOND_MS = 1000;
const HOUR_MS = 60 * 60 * SECOND_MS;
const DAY_MS = 24 * HOUR_MS;
const PREVIEW_LIFETIME_MS = DAY_MS;
const WORK_LIFETIME_MS = 14 * DAY_MS;
const RANGE_MIN_MS = 5 * SECOND_MS;
const RANGE_MAX_MS = 60 * SECOND_MS;
const SONG_MAX_MS = 10 * 60 * SECOND_MS;
const CHAIN_TIMEOUT_MS = 180 * SECOND_MS;
const MIX_TIMEOUT_MS = 180 * SECOND_MS;
const MASTER_TIMEOUT_MS = 240 * SECOND_MS;
const PLAN_TIMEOUT_MS = 10 * SECOND_MS;
const RENDER_JOB_TIMEOUT_MS = 15 * 60 * SECOND_MS;
const RENDER_ATTEMPTS = 3;
const STEMS_AT_ONCE = 3;
const BPM_MIN = 40;
const BPM_MAX = 240;
const PERCENT = 100;

const FILE_TYPES = {
  flac: { mime: "audio/flac", ext: "flac" },
  wav: { mime: "audio/wav", ext: "wav" },
  mp3: { mime: "audio/mpeg", ext: "mp3" },
  json: { mime: "application/json", ext: "json" },
} as const;

const JOB_TYPES = { stem: "render_chain", mix: "render_mix", master: "render_master" } as const;
const SWEEP_BATCH = 200;
const MASTERS_KEPT = 5;
const MASTER_LIFETIME_MS = 30 * DAY_MS;
const PREVIEWS_KEPT = 40;

// Rough output size per second of audio, to check the quota before queueing (spec §5 sizes).
const BYTES_PER_SECOND: Record<RenderKind, number> = {
  stem: 160_000,
  mix: 560_000,
  master: 310_000,
};
const PREVIEW_BYTES_PER_SECOND = 170_000;

const MEASURED_TRACK_FIELDS: ReadonlySet<string> = new Set(["auto_gain_db", "auto_gain_stem_hash"]);

const stemIds = z.array(z.string()).catch([]);

function plainOrEmpty(value: unknown): object {
  return typeof value === "object" && value !== null ? value : {};
}

function settingsHash(parts: readonly unknown[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

// Settings only: a full mix writes the gains it measured onto the tracks, and those aren't edits.
export function sameSettings(
  a: Record<string, unknown> | null,
  b: Record<string, unknown> | null,
): boolean {
  const settings = (snapshot: Record<string, unknown> | null) =>
    JSON.stringify(snapshot, (key, value: unknown) =>
      MEASURED_TRACK_FIELDS.has(key) ? undefined : value,
    );
  return settings(a) === settings(b);
}

const invalidRange = () =>
  new AppError("invalid_range", "Pick 5 to 60 seconds inside the song, then try again.");

export interface RenderEvents {
  // A full mix or a master is ready: the engineer notes follow it.
  finished(userId: string, render: RenderRecord): Promise<void>;
}

export function createRenderService(
  core: CoreServices,
  mixes: MixRepository,
  renders: RendersRepository,
  dsp: DspInfo,
  events: RenderEvents,
) {
  const songs = songsModule(core);
  const takes = recordingsModule(core).takes;
  const beats = beatsModule(core).beats;
  const profiles = createProfileService(core);

  async function storageKeyOf(userId: string, fileId: string): Promise<string> {
    const file = await core.files.getFileForOwner(userId, fileId);
    if (file === null) {
      throw new PermanentJobError("input_not_found", "An input file of this render is gone.");
    }
    return file.storage_key;
  }

  function outputKeys(kind: RenderKind, full: boolean, format: RenderFormat): OutputKeys {
    const key = (ext: string) => core.storage.newKey("render", ext);
    if (kind === "stem") {
      return { audio: key("flac"), listen: null, peaks: key("json"), mp3: null };
    }
    if (kind === "mix") {
      return full
        ? { audio: key("wav"), listen: key("flac"), peaks: key("json"), mp3: null }
        : { audio: key("flac"), listen: null, peaks: key("json"), mp3: null };
    }
    return {
      audio: key("wav"),
      listen: null,
      peaks: key("json"),
      mp3: format === "mp3_320" ? key("mp3") : null,
    };
  }

  function expiresAt(kind: RenderKind, range: RenderRange | null, now: Date): Date | null {
    if (range !== null) return new Date(now.getTime() + PREVIEW_LIFETIME_MS);
    return kind === "master" ? null : new Date(now.getTime() + WORK_LIFETIME_MS);
  }

  async function beatOf(userId: string, beatId: string | null) {
    if (beatId === null) return null;
    const beat = await beats.get(userId, beatId);
    return beat.files.processing_id === null ? null : beat;
  }

  // How long the song runs: the beat, or the latest a track stops.
  function songLengthMs(
    mix: MixRecord,
    songTakes: ReadonlyMap<string, Take>,
    beatMs: number | null,
  ): number {
    const ends = mix.tracks.flatMap((track) => {
      const take = songTakes.get(track.take_id);
      if (take?.duration_ms === null || take?.duration_ms === undefined) return [];
      const length =
        track.clip === null ? take.duration_ms : track.clip.end_ms - track.clip.start_ms;
      return [Math.max(0, take.offset_ms + track.nudge_ms) + length];
    });
    return Math.max(beatMs ?? 0, ...ends);
  }

  function checkRange(range: RenderRange | null, lengthMs: number): void {
    if (range === null) return;
    const span = range.end_ms - range.start_ms;
    if (
      span < RANGE_MIN_MS ||
      span > RANGE_MAX_MS ||
      range.end_ms > Math.max(lengthMs, RANGE_MIN_MS)
    ) {
      throw invalidRange();
    }
  }

  function requireTakeReady(track: TrackRecord, take: Take | undefined): Take {
    if (take === undefined) {
      throw new AppError(
        "take_missing",
        "A track's take was deleted. Remove that track, then render again.",
        { extensions: { take_missing_track_ids: [track.id] } },
      );
    }
    if (take.status !== "ready" || take.files.processing_id === null) {
      throw new ConflictError(
        "take_not_ready",
        "A take is still processing. Wait for it, then render again.",
      );
    }
    return take;
  }

  async function findOrCreate(
    userId: string,
    render: Omit<
      NewRender,
      "output_keys" | "last_used_at" | "expires_at" | "created_at" | "updated_at"
    >,
  ): Promise<RenderRecord> {
    const existing = await renders.findByHash(userId, render.settings_hash);
    if (existing !== null) return existing;
    const now = core.clock.now();
    try {
      return await renders.insert(userId, {
        ...render,
        output_keys: outputKeys(render.kind, render.range === null, render.format),
        last_used_at: now,
        expires_at: expiresAt(render.kind, render.range, now),
        created_at: now,
        updated_at: now,
      });
    } catch (error) {
      const raced = await renders.findByHash(userId, render.settings_hash);
      if (raced !== null) return raced;
      throw error;
    }
  }

  async function stemFor(
    userId: string,
    mix: MixRecord,
    track: TrackRecord,
    take: Take,
    variant: "processed" | "bypass",
    range: RenderRange | null,
  ): Promise<RenderRecord> {
    const takeFileId = take.files.processing_id ?? "";
    return findOrCreate(userId, {
      song_id: mix.song_id,
      mix_id: mix.id,
      kind: "stem",
      track_id: track.id,
      take_id: take.id,
      variant,
      range,
      solo: [],
      format: "flac24",
      settings_hash: settingsHash(["stem", track.resolved.plan_hash, takeFileId, range, variant]),
      dsp_version: await dsp.version(),
      plan: { plan: track.resolved.plan, plan_hash: track.resolved.plan_hash },
      mix_snapshot: null,
      inputs: { take_file_id: takeFileId },
    });
  }

  async function mixRenderFor(
    userId: string,
    mix: MixRecord,
    options: { variant: "processed" | "bypass"; range: RenderRange | null; solo: string[] },
  ): Promise<RenderRecord> {
    const song = await songs.getSongForOwner(userId, mix.song_id);
    const songTakes = new Map((await takes.listForSong(userId, mix.song_id)).map((t) => [t.id, t]));
    const beat = await beatOf(userId, song.beat_id);
    const length = songLengthMs(mix, songTakes, beat?.duration_ms ?? null);
    if (length > SONG_MAX_MS) {
      throw new ConflictError("mix_too_long", "Mixes run up to 10 minutes. Trim the tracks first.");
    }
    checkRange(options.range, length);
    if (mix.tracks.length === 0 && beat === null) {
      throw new ConflictError("nothing_to_mix", "Add a beat or a take to the mix, then render.");
    }
    const stems = await Promise.all(
      mix.tracks.map(async (track) => ({
        track,
        stem: await stemFor(
          userId,
          mix,
          track,
          requireTakeReady(track, songTakes.get(track.take_id)),
          options.variant,
          null,
        ),
      })),
    );
    const bpm = beat?.bpm ?? null;
    const delay = plainOrEmpty(mix.buses.delay);
    const plan = {
      variant: options.variant,
      range: options.range,
      solo: options.solo,
      beat: {
        key: beat === null ? null : await storageKeyOf(userId, beat.files.processing_id ?? ""),
        ...mix.beat,
      },
      tracks: stems.map(({ track, stem }) => {
        const take = songTakes.get(track.take_id);
        return {
          id: track.id,
          role: track.role,
          stem_key: stem.output_keys.audio,
          offset_ms: take?.offset_ms ?? 0,
          nudge_ms: track.nudge_ms,
          clip: track.clip,
          gain_trim_db: track.gain_trim_db,
          auto_level: track.auto_level,
          level_offset_lu: track.resolved.level_offset_lu,
          pan: track.pan,
          mute: track.mute,
          sends: {
            reverb_db: track.sends.reverb_db ?? track.resolved.sends.reverb_db,
            delay_db: track.sends.delay_db ?? track.resolved.sends.delay_db,
          },
        };
      }),
      buses: {
        ...mix.buses,
        delay: { ...delay, bpm: bpm !== null && bpm >= BPM_MIN && bpm <= BPM_MAX ? bpm : null },
      },
      staging: options.range === null ? null : mix.staging,
    };
    const resolved = await resolveMixPlan(plan);
    return findOrCreate(userId, {
      song_id: mix.song_id,
      mix_id: mix.id,
      kind: "mix",
      track_id: null,
      take_id: null,
      variant: options.variant,
      range: options.range,
      solo: options.solo,
      format: options.range === null ? "wav_f32" : "flac24",
      settings_hash: settingsHash(["mix", resolved.plan_hash]),
      dsp_version: await dsp.version(),
      plan: resolved,
      mix_snapshot: null,
      inputs: {
        stem_render_ids: stems.map(({ stem }) => stem.id),
        beat_file_id: beat?.files.processing_id ?? null,
        beat_id: song.beat_id,
      },
    });
  }

  async function resolveMixPlan(plan: Record<string, unknown>) {
    const response = await core.audio.request(
      "/v1/dsp/plan",
      { kind: "mix", plan },
      mixPlanResponse,
      { timeoutMs: PLAN_TIMEOUT_MS },
    );
    return { plan: response.plan, plan_hash: response.plan_hash };
  }

  async function masterRenderFor(
    userId: string,
    mix: MixRecord,
    format: "wav24" | "mp3_320",
  ): Promise<RenderRecord> {
    const full = await mixRenderFor(userId, mix, { variant: "processed", range: null, solo: [] });
    const settings = mix.master;
    const mono = settings.mono_bass_hz;
    const plan = await core.audio.request(
      "/v1/dsp/plan",
      {
        kind: "master",
        settings: {
          target: settings.target,
          target_lufs: settings.lufs,
          ceiling_dbtp: settings.ceiling_dbtp,
          tilt_db: settings.tilt_db,
          low_db: settings.low_db,
          air_db: settings.air_db,
          glue: settings.glue,
          width: settings.width,
          mono_bass_hz: mono === "off" ? null : Number(mono),
          clipper: settings.clipper,
          output_rate: settings.output_rate,
        },
      },
      masterPlanResponse,
      { timeoutMs: PLAN_TIMEOUT_MS },
    );
    const snapshot = snapshotOf(mix);
    const render = await findOrCreate(userId, {
      song_id: mix.song_id,
      mix_id: mix.id,
      kind: "master",
      track_id: null,
      take_id: null,
      variant: "processed",
      range: null,
      solo: [],
      format,
      settings_hash: settingsHash(["master", plan.plan_hash, full.settings_hash, format]),
      dsp_version: await dsp.version(),
      plan: { plan: plan.plan, plan_hash: plan.plan_hash },
      mix_snapshot: snapshot,
      inputs: { mix_render_id: full.id },
    });
    // The same sound from settings stored differently (a preset named instead of inherited): this
    // render is the current master, so it must not read as out of date.
    if (sameSettings(snapshot, render.mix_snapshot)) return render;
    return (await renders.update(userId, render.id, { mix_snapshot: snapshot })) ?? render;
  }

  // Queues a render unless it is ready for the current DSP version or already queued.
  async function queue(
    userId: string,
    record: RenderRecord,
  ): Promise<{ render: RenderRecord; job: JobRef | null }> {
    const version = await dsp.version();
    const now = core.clock.now();
    if (record.status === "ready" && record.dsp_version === version) {
      const used = await renders.update(userId, record.id, {
        last_used_at: now,
        expires_at: expiresAt(record.kind, record.range, now),
      });
      return { render: used ?? record, job: null };
    }
    if ((record.status === "queued" || record.status === "running") && record.job_id !== null) {
      return {
        render: record,
        job: { id: record.job_id, status: record.status === "running" ? "running" : "queued" },
      };
    }
    return core.withTransaction(async (session) => {
      const job = await core.jobs.enqueue(
        JOB_TYPES[record.kind],
        { render_id: record.id },
        userId,
        {
          session,
          dedupe_key: `render:${record.id}:${String(record.attempts + 1)}`,
        },
      );
      const queued = await renders.update(
        userId,
        record.id,
        {
          status: "queued",
          job_id: job.id,
          error: null,
          progress: 0,
          stage: null,
          dsp_version: version,
          attempts: record.attempts + 1,
          updated_at: now,
        },
        session,
      );
      return { render: queued ?? record, job };
    });
  }

  function snapshotOf(mix: MixRecord): Record<string, unknown> {
    return {
      style: mix.style,
      beat: mix.beat,
      tracks: mix.tracks,
      buses: mix.buses,
      master: mix.master,
    };
  }

  async function requireMix(userId: string, songId: string): Promise<MixRecord> {
    await songs.getSongForOwner(userId, songId);
    const mix = await mixes.find(userId, songId);
    if (mix === null) {
      throw new NotFoundError("This song has no mix yet. Create one to start mixing.");
    }
    return mix;
  }

  async function updateMilestones(userId: string, songId: string): Promise<void> {
    const [hasMix, hasMaster] = await Promise.all([
      renders.hasReady(userId, songId, "mix"),
      renders.hasReady(userId, songId, "master"),
    ]);
    await songs.setSongMilestones(userId, songId, { has_mix: hasMix, has_master: hasMaster });
  }

  async function record(
    userId: string,
    key: string,
    type: keyof typeof FILE_TYPES,
    outputs: readonly { key: string; bytes: number; sha256: string }[],
    durationMs: number | null,
  ): Promise<string> {
    const output = outputs.find((item) => item.key === key);
    if (output === undefined) {
      throw new PermanentJobError("render_failed", "The audio service didn't write an output.");
    }
    const file = await core.files.createFileRecord(userId, {
      kind: "render",
      storage_key: output.key,
      ...FILE_TYPES[type],
      bytes: output.bytes,
      sha256: output.sha256,
      duration_ms: durationMs,
    });
    return file.id;
  }

  async function finish(userId: string, render: RenderRecord, update: RenderUpdate) {
    const now = core.clock.now();
    return renders.update(userId, render.id, {
      ...update,
      status: "ready",
      progress: PERCENT,
      stage: null,
      error: null,
      finished_at: now,
      last_used_at: now,
      updated_at: now,
    });
  }

  async function renderStem(userId: string, render: RenderRecord, ctx: JobContext) {
    const takeKey = await storageKeyOf(userId, String(render.inputs.take_file_id));
    const response = await core.audio.request(
      "/v1/dsp/chain",
      {
        take_key: takeKey,
        variant: render.variant,
        range: render.range,
        plan: render.plan.plan,
        plan_hash: render.plan.plan_hash,
        output: { audio_key: render.output_keys.audio, peaks_key: render.output_keys.peaks },
      },
      chainResponse,
      { timeoutMs: CHAIN_TIMEOUT_MS, jobId: ctx.job_id, userId },
    );
    const duration = Math.round(response.duration_ms);
    const audio = await record(
      userId,
      render.output_keys.audio,
      "flac",
      response.outputs,
      duration,
    );
    const peaks = await record(userId, render.output_keys.peaks, "json", response.outputs, null);
    return finish(userId, render, {
      files: { audio, listen: null, peaks },
      sample_rate: response.sample_rate,
      channels: response.channels,
      duration_ms: duration,
      measurements: response.measurements,
      input_measurements: response.input_measurements,
      stage_report: response.stage_report,
    });
  }

  async function renderMix(userId: string, render: RenderRecord, ctx: JobContext) {
    const ids = stemIds.parse(render.inputs.stem_render_ids);
    const stems = (await Promise.all(ids.map((id) => renders.find(userId, id)))).flatMap((stem) =>
      stem === null ? [] : [stem],
    );
    if (stems.length !== ids.length) {
      throw new PermanentJobError("take_missing", "A stem of this mix is gone. Render again.");
    }
    const total = stems.length;
    let done = stems.filter((stem) => stem.status === "ready").length;
    await renders.update(userId, render.id, {
      status: "running",
      stage: "stems",
      stems_done: done,
      stems_total: total,
      progress: total === 0 ? 0 : Math.round((done / (total + 1)) * PERCENT),
    });
    const missing = stems.filter((stem) => stem.status !== "ready");
    for (let start = 0; start < missing.length; start += STEMS_AT_ONCE) {
      await Promise.all(
        missing.slice(start, start + STEMS_AT_ONCE).map(async (stem) => {
          await renderStem(userId, stem, ctx);
          done += 1;
          await renders.update(userId, render.id, {
            stems_done: done,
            progress: Math.round((done / (total + 1)) * PERCENT),
          });
        }),
      );
    }
    await renders.update(userId, render.id, { stage: "mix" });
    const full = render.range === null;
    const call = (plan: { plan: Record<string, unknown>; plan_hash: string }) =>
      core.audio.request(
        "/v1/dsp/mix",
        {
          plan: plan.plan,
          plan_hash: plan.plan_hash,
          output: {
            audio_key: render.output_keys.audio,
            listen_key: render.output_keys.listen,
            peaks_key: render.output_keys.peaks,
          },
        },
        mixResponse,
        { timeoutMs: MIX_TIMEOUT_MS, jobId: ctx.job_id, userId },
      );
    let plan = render.plan;
    let response;
    try {
      response = await call(plan);
    } catch (error) {
      // Staging measured for other inputs: render the preview from full-length inputs instead.
      if (!(error instanceof AudioRejectedError && error.serviceCode === "staging_stale"))
        throw error;
      plan = await resolveMixPlan({ ...plan.plan, staging: null });
      await renders.update(userId, render.id, { plan });
      response = await call(plan);
    }
    const duration = Math.round(response.duration_ms);
    const audio = await record(
      userId,
      render.output_keys.audio,
      full ? "wav" : "flac",
      response.outputs,
      duration,
    );
    const listen =
      render.output_keys.listen === null
        ? null
        : await record(userId, render.output_keys.listen, "flac", response.outputs, duration);
    const peaks = await record(userId, render.output_keys.peaks, "json", response.outputs, null);
    const history = full && render.variant === "processed" && render.solo.length === 0;
    const finished = await finish(userId, render, {
      files: { audio, listen, peaks },
      sample_rate: response.sample_rate,
      channels: response.channels,
      duration_ms: duration,
      playback_gain_db: response.playback_gain_db,
      measurements: response.measurements,
      stage_report: response.stage_report,
      track_gains: response.track_gains,
      staging: response.staging,
      in_history: history,
      beat_id: typeof render.inputs.beat_id === "string" ? render.inputs.beat_id : null,
    });
    if (history && finished !== null) {
      await keepStaging(userId, render, response.staging, response.track_gains);
      await updateMilestones(userId, render.song_id);
      await events.finished(userId, finished);
    }
    return finished;
  }

  // A full mix's staging and auto gains, so later previews read only their window.
  async function keepStaging(
    userId: string,
    render: RenderRecord,
    staging: Record<string, unknown>,
    gains: readonly { track_id: string; auto_gain_db: number | null }[],
  ) {
    const mix = await mixes.find(userId, render.song_id);
    if (mix?.id !== render.mix_id) return;
    await mixes.setStaging(userId, render.song_id, staging, gains);
  }

  async function renderMaster(userId: string, render: RenderRecord, ctx: JobContext) {
    const mixId = String(render.inputs.mix_render_id);
    let full = await renders.find(userId, mixId);
    if (full === null) {
      throw new PermanentJobError("render_failed", "The mix under this master is gone.");
    }
    if (full.status !== "ready") {
      full = await renderMix(userId, full, ctx);
    }
    if (full?.files.audio === null || full?.files.audio === undefined) {
      throw new PermanentJobError("render_failed", "The mix under this master has no audio.");
    }
    await renders.update(userId, render.id, {
      status: "running",
      stage: render.format === "mp3_320" ? "encode" : "master",
      progress: 50,
    });
    const song = await songs.getSongForOwner(userId, render.song_id);
    const profile = await profiles.getProfile(userId);
    const response = await core.audio.request(
      "/v1/dsp/master",
      {
        mix_key: await storageKeyOf(userId, full.files.audio),
        plan: render.plan.plan,
        plan_hash: render.plan.plan_hash,
        tags: { title: song.title, artist: profile.artist_name },
        output: {
          wav_key: render.output_keys.audio,
          mp3_key: render.output_keys.mp3,
          peaks_key: render.output_keys.peaks,
        },
      },
      masterResponse,
      { timeoutMs: MASTER_TIMEOUT_MS, jobId: ctx.job_id, userId },
    );
    const duration = Math.round(response.duration_ms);
    const wav = await record(userId, render.output_keys.audio, "wav", response.outputs, duration);
    const mp3 =
      render.output_keys.mp3 === null
        ? null
        : await record(userId, render.output_keys.mp3, "mp3", response.outputs, duration);
    const peaks = await record(userId, render.output_keys.peaks, "json", response.outputs, null);
    const finished = await finish(userId, render, {
      files:
        mp3 === null ? { audio: wav, listen: null, peaks } : { audio: mp3, listen: wav, peaks },
      sample_rate: response.sample_rate,
      channels: response.channels,
      duration_ms: duration,
      measurements: response.measurements,
      stage_report: response.stage_report,
      master_result: response.master_result,
      in_history: true,
      beat_id: full.beat_id,
    });
    await updateMilestones(userId, render.song_id);
    if (finished !== null) await events.finished(userId, finished);
    return finished;
  }

  const runners = { stem: renderStem, mix: renderMix, master: renderMaster } as const;

  async function runJob(renderId: string, ctx: JobContext): Promise<void> {
    const userId = ctx.owner_id;
    if (userId === null) return;
    const render = await renders.find(userId, renderId);
    if (render === null || render.status === "superseded" || render.status === "ready") return;
    await renders.update(userId, render.id, { status: "running", updated_at: core.clock.now() });
    try {
      await runners[render.kind](userId, render, ctx);
    } catch (error) {
      if (error instanceof AudioBusyError) {
        await renders.update(userId, render.id, { status: "queued" });
        throw new JobDeferred(error.retryAfterMs);
      }
      const permanent = error instanceof AudioRejectedError || error instanceof PermanentJobError;
      if (permanent || ctx.attempt >= RENDER_ATTEMPTS) {
        const code = error instanceof PermanentJobError ? error.code : "render_failed";
        await renders.update(userId, render.id, {
          status: "failed",
          stage: null,
          error: {
            code,
            detail:
              error instanceof AudioRejectedError
                ? "The audio couldn't be rendered from these inputs. Check the takes and try again."
                : "The audio service didn't finish this render. Try again in a minute.",
          },
          updated_at: core.clock.now(),
        });
        if (permanent) throw new PermanentJobError(code, "The render failed.", { cause: error });
      }
      throw error;
    }
  }

  async function deleteRender(userId: string, render: RenderRecord): Promise<void> {
    const removed = await renders.remove(userId, render.id);
    if (removed === null) return;
    for (const fileId of [removed.files.audio, removed.files.listen, removed.files.peaks]) {
      if (fileId !== null) await core.files.deleteFileForOwner(userId, fileId);
    }
    if (removed.in_history) {
      await updateMilestones(userId, removed.song_id).catch(() => undefined);
    }
  }

  function estimateBytes(render: RenderRecord, lengthMs: number): number {
    const seconds =
      (render.range === null ? lengthMs : render.range.end_ms - render.range.start_ms) / SECOND_MS;
    const rate = render.range === null ? BYTES_PER_SECOND[render.kind] : PREVIEW_BYTES_PER_SECOND;
    return Math.ceil(seconds * rate);
  }

  // Frees space by deleting least-used previews, then stems and mixes, until the render fits;
  // a render that still doesn't fit is 413 and nothing is queued.
  async function makeRoom(userId: string, bytes: number): Promise<void> {
    try {
      await core.files.checkQuota(userId, bytes);
      return;
    } catch (error) {
      if (!(error instanceof AppError && error.code === "quota_exceeded")) throw error;
    }
    for (const victim of await renders.evictable(userId)) {
      await deleteRender(userId, victim);
      try {
        await core.files.checkQuota(userId, bytes);
        return;
      } catch (error) {
        if (!(error instanceof AppError && error.code === "quota_exceeded")) throw error;
      }
    }
    await core.files.checkQuota(userId, bytes);
  }

  async function lengthOf(userId: string, render: RenderRecord): Promise<number> {
    if (render.kind === "stem") {
      const take = render.take_id === null ? null : await takes.get(userId, render.take_id);
      return take?.duration_ms ?? 0;
    }
    const mix = await mixes.find(userId, render.song_id);
    if (mix === null) return 0;
    const song = await songs.getSongForOwner(userId, render.song_id);
    const songTakes = new Map(
      (await takes.listForSong(userId, render.song_id)).map((t) => [t.id, t]),
    );
    const beat = await beatOf(userId, song.beat_id);
    return songLengthMs(mix, songTakes, beat?.duration_ms ?? null);
  }

  async function sweep(): Promise<void> {
    const now = core.clock.now();
    const touched = new Set<string>();
    const drop = async (render: RenderRecord & { owner_id: string }) => {
      await deleteRender(render.owner_id, render);
      touched.add(`${render.owner_id}:${render.song_id}`);
    };
    for (const render of await renders.expired(now, SWEEP_BATCH)) {
      await drop(render);
    }
    const bySong = new Map<string, (RenderRecord & { owner_id: string })[]>();
    const group = (list: (RenderRecord & { owner_id: string })[]) => {
      bySong.clear();
      for (const render of list) {
        const key = `${render.owner_id}:${render.song_id}`;
        bySong.set(key, [...(bySong.get(key) ?? []), render]);
      }
      return [...bySong.values()];
    };
    for (const masters of group(await renders.retained("master"))) {
      for (const master of masters.slice(MASTERS_KEPT)) {
        const old =
          (master.finished_at?.getTime() ?? now.getTime()) < now.getTime() - MASTER_LIFETIME_MS;
        if (!master.keep && old) await drop(master);
      }
    }
    for (const previews of group(await renders.retained("preview"))) {
      for (const preview of previews.slice(PREVIEWS_KEPT)) {
        if (preview.status !== "queued" && preview.status !== "running") await drop(preview);
      }
    }
    for (const key of touched) {
      const [userId = "", songId = ""] = key.split(":");
      await updateMilestones(userId, songId).catch(() => undefined);
    }
  }

  function historyEvent(render: RenderRecord) {
    const result = render.master_result;
    const achieved = result === null ? null : result.achieved_lufs;
    return {
      type: "render" as const,
      id: render.id,
      at: (render.finished_at ?? render.updated_at).toISOString(),
      render_id: render.id,
      kind: render.kind === "master" ? ("master" as const) : ("mix" as const),
      target: render.kind === "master" ? renderDto(render, false).target : null,
      achieved_lufs:
        typeof achieved === "number"
          ? achieved
          : render.kind === "mix" && typeof render.measurements?.integrated_lufs === "number"
            ? render.measurements.integrated_lufs
            : null,
    };
  }

  return {
    registerJobs(): void {
      core.jobs.register("render_sweep", {
        payload_schema: renderSweepJobPayload,
        concurrency: 1,
        timeout_ms: 10 * 60 * SECOND_MS,
        max_attempts: 3,
        async handler() {
          await sweep();
          return undefined;
        },
      });
      core.onStart(() => core.jobs.schedule("render_sweep", { every_ms: HOUR_MS }));
      const group = { name: "render", limit: core.config.mix.renderConcurrency };
      for (const type of Object.values(JOB_TYPES)) {
        core.jobs.register(type, {
          payload_schema: renderJobPayload,
          concurrency: core.config.mix.renderConcurrency,
          concurrency_group: group,
          timeout_ms: RENDER_JOB_TIMEOUT_MS,
          max_attempts: RENDER_ATTEMPTS,
          async handler({ render_id }, ctx) {
            await runJob(render_id, ctx);
            return undefined;
          },
        });
      }
    },

    async request(
      userId: string,
      songId: string,
      body: RenderRequest,
    ): Promise<{ render: RenderRecord; job: JobRef | null }> {
      const mix = await requireMix(userId, songId);
      let render: RenderRecord;
      if (body.kind === "stem") {
        const track = mix.tracks.find((item) => item.id === body.track_id);
        if (track === undefined) throw new NotFoundError("That track isn't in this mix.");
        const songTakes = new Map((await takes.listForSong(userId, songId)).map((t) => [t.id, t]));
        const take = requireTakeReady(track, songTakes.get(track.take_id));
        checkRange(body.range, take.duration_ms ?? 0);
        render = await stemFor(userId, mix, track, take, body.variant, body.range);
      } else if (body.kind === "mix") {
        const known = new Set([...mix.tracks.map((track) => track.id), "beat"]);
        if (body.solo.some((id) => !known.has(id))) {
          throw new ValidationError({ solo: ["Solo names a track that isn't in this mix."] });
        }
        render = await mixRenderFor(userId, mix, {
          variant: body.variant,
          range: body.range,
          solo: body.solo,
        });
      } else {
        render = await masterRenderFor(userId, mix, body.format ?? "wav24");
      }
      if (render.status !== "ready" || render.dsp_version !== (await dsp.version())) {
        await makeRoom(userId, estimateBytes(render, await lengthOf(userId, render)));
      }
      const queued = await queue(userId, render);
      if (render.range !== null && queued.job !== null) {
        await renders.supersedeQueuedPreviews(queued.render, userId, core.clock.now());
      }
      return queued;
    },

    // Full stems for every ready track, queued when a mix is created so the first mix is quick.
    async queueStems(userId: string, mix: MixRecord): Promise<void> {
      const songTakes = new Map(
        (await takes.listForSong(userId, mix.song_id)).map((t) => [t.id, t]),
      );
      for (const track of mix.tracks) {
        const take = songTakes.get(track.take_id);
        if (take?.status === "ready" && take.files.processing_id !== null) {
          const stem = await stemFor(userId, mix, track, take, "processed", null);
          try {
            await queue(userId, stem);
          } catch (error) {
            // A head start only: the mix renders any stem still missing.
            if (error instanceof AppError && error.code === "job_limit_reached") return;
            throw error;
          }
        }
      }
    },

    async list(
      userId: string,
      songId: string,
      kind: RenderKind | undefined,
      before: { at: Date; id: string } | null,
      limit: number,
    ): Promise<RenderRecord[]> {
      await requireMix(userId, songId);
      return renders.listForSong(userId, songId, kind, before, limit);
    },

    async setKeep(userId: string, renderId: string, keep: boolean): Promise<RenderRecord> {
      const updated = await renders.update(userId, renderId, {
        keep,
        updated_at: core.clock.now(),
      });
      if (updated === null) throw new NotFoundError();
      return updated;
    },

    async remove(userId: string, renderId: string): Promise<void> {
      const render = await renders.find(userId, renderId);
      if (render !== null) await deleteRender(userId, render);
    },

    async removeTake(userId: string, takeId: string): Promise<void> {
      for (const render of await renders.listForTake(userId, takeId)) {
        await deleteRender(userId, render);
      }
    },

    async deleteAllForSong(userId: string, songId: string): Promise<void> {
      for (const render of await renders.listForSongAll(userId, songId)) {
        await deleteRender(userId, render);
      }
    },

    async deleteAllForUser(userId: string): Promise<void> {
      for (const render of await renders.listForUserAll(userId)) {
        await deleteRender(userId, render);
      }
    },

    async history(
      userId: string,
      songId: string,
      page: { before: { at: Date; id: string } | null; limit: number },
    ) {
      return (await renders.history(userId, songId, page.before, page.limit)).map(historyEvent);
    },

    async recent(userId: string, limit: number) {
      return (await renders.history(userId, null, null, limit)).map((render) => ({
        ...historyEvent(render),
        song_id: render.song_id,
      }));
    },

    countMixesUsingBeat: (userId: string, beatId: string) =>
      renders.countMixesUsingBeat(userId, beatId),

    sweep,

    async get(userId: string, renderId: string): Promise<RenderRecord> {
      const render = await renders.find(userId, renderId);
      if (render === null) throw new NotFoundError();
      return render;
    },

    async currentSnapshot(userId: string, songId: string) {
      const mix = await mixes.find(userId, songId);
      return mix === null ? null : snapshotOf(mix);
    },

    async downloadName(userId: string, render: RenderRecord): Promise<string> {
      const song = await songs.getSongForOwner(userId, render.song_id);
      if (render.kind === "master") {
        return `${song.title} (Master).${render.format === "mp3_320" ? "mp3" : "wav"}`;
      }
      if (render.kind === "stem") {
        const take = render.take_id === null ? null : await takes.get(userId, render.take_id);
        return `${song.title} (${take?.name ?? "Vocal"} stem).flac`;
      }
      return `${song.title} (Mix).${render.range === null ? "wav" : "flac"}`;
    },

    updateMilestones,
  };
}

export type RenderService = ReturnType<typeof createRenderService>;

export function renderDto(render: RenderRecord, settingsChanged: boolean): Render {
  const target = render.kind === "master" ? render.plan.plan.target : null;
  return renderContract.parse({
    id: render.id,
    song_id: render.song_id,
    kind: render.kind,
    track_id: render.track_id,
    variant: render.variant,
    target: target ?? null,
    range: render.range,
    solo: render.solo,
    format: render.format,
    status: render.status,
    progress: render.progress,
    stage: render.stage,
    stems_done: render.stems_done,
    stems_total: render.stems_total,
    job_id: render.job_id,
    error: render.error,
    files: render.files,
    sample_rate: render.sample_rate,
    channels: render.channels,
    duration_ms: render.duration_ms,
    playback_gain_db: render.playback_gain_db,
    measurements: render.measurements,
    input_measurements: render.input_measurements,
    stage_report: render.stage_report,
    master_result: render.master_result,
    dsp_version: render.dsp_version,
    keep: render.keep,
    settings_changed: settingsChanged,
    finished_at: render.finished_at?.toISOString() ?? null,
    created_at: render.created_at.toISOString(),
    updated_at: render.updated_at.toISOString(),
  });
}

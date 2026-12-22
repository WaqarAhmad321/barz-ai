import type { Mix, MixCreateRequest, MixPatch, MixPresets, Take, TrackPatch } from "@barz/shared";
import {
  CHAIN_BOUNDS,
  MACROS,
  MIX_BOUNDS,
  MIX_STYLES,
  MIX_TRACKS_MAX,
  PRESET_IDS,
  REORDERABLE_STAGES,
} from "@barz/shared";
import { z } from "zod";
import type { CoreServices } from "../../app.js";
import { AppError, ConflictError, NotFoundError, ValidationError } from "../../core/http/errors.js";
import { AudioRejectedError } from "../../core/integrations/audio-service.js";
import { analysisModule } from "../analysis/index.js";
import { recordingsModule } from "../recordings/index.js";
import { songsModule } from "../songs/index.js";
import { dspAnalysisInput } from "./analysis-input.js";
import {
  chainPlan,
  dspAction,
  trackPlanResponse,
  type DspTakeAnalysis,
  type TrackPlanRequest,
} from "./dsp-client.js";
import type { DspInfo } from "./dsp-info.js";
import {
  applyMasterPatch,
  busesFromStyle,
  changesPlan,
  DEFAULT_BEAT,
  definedOnly,
  DEFAULT_STYLE,
  masterFromCatalogue,
  mergeOverrides,
  mergeSettings,
  mixDto,
  NO_FEEDBACK,
} from "./mix-settings.js";
import {
  MixExistsError,
  type MixChanges,
  type MixRecord,
  type MixRepository,
  type MixStyle,
  type NewTrack,
  type TakeRole,
  type TrackAuto,
} from "./mix.repository.js";
import type { UserPresetsService } from "./user-presets.service.js";

const ROLES: readonly TakeRole[] = ["main", "double", "adlib"];

// A master's stored snapshot of the mix settings it was rendered with.
const restoredSettings = z.object({
  style: z.enum(MIX_STYLES),
  beat: z.record(z.string(), z.unknown()),
  buses: z.record(z.string(), z.unknown()),
  master: z.record(z.string(), z.unknown()),
  tracks: z.array(
    z.object({
      id: z.string(),
      take_id: z.string(),
      role: z.enum(["main", "double", "adlib"]),
      preset: z.enum(PRESET_IDS).nullable(),
      macros: z.record(z.string(), z.number()),
      overrides: z.record(z.string(), z.record(z.string(), z.unknown())),
      bypass: z.record(z.string(), z.boolean()),
      stage_order: z.array(z.enum(REORDERABLE_STAGES)).nullable().default(null),
      gain_trim_db: z.number(),
      auto_level: z.boolean(),
      pan: z.number(),
      mute: z.boolean(),
      nudge_ms: z.number(),
      clip: z.object({ start_ms: z.number(), end_ms: z.number() }).nullable(),
      sends: z.object({ reverb_db: z.number().nullable(), delay_db: z.number().nullable() }),
      auto: z.object({
        analysis_id: z.string().nullable(),
        analyzer_version: z.string().nullable(),
        actions: z.array(dspAction),
        status: z.enum(["ready", "waiting"]),
        input: z
          .custom<DspTakeAnalysis>((value) => value === null || typeof value === "object")
          .nullable(),
      }),
      auto_gain_db: z.number().nullable(),
      auto_gain_stem_hash: z.string().nullable(),
      resolved: z.object({
        preset: z.enum(PRESET_IDS),
        plan: chainPlan,
        plan_hash: z.string(),
        level_offset_lu: z.number(),
        macros: z.record(z.string(), z.number()),
        sends: z.object({ reverb_db: z.number().nullable(), delay_db: z.number().nullable() }),
        default_pan: z.number(),
        dsp_version: z.string(),
      }),
    }),
  ),
});
const PLAN_TIMEOUT_MS = 10_000;

const MACRO_TEXT: Record<(typeof MACROS)[number], { name: string; description: string }> = {
  clean: { name: "Clean", description: "Noise reduction, and the gate above 75." },
  presence: { name: "Presence", description: "Presence gain, ±4 dB." },
  warmth: { name: "Warmth", description: "Warmth gain ±3 dB and saturation drive ±6 dB." },
  air: { name: "Air", description: "The air shelf, ±4 dB." },
  de_ess: { name: "De-ess", description: "De-esser threshold and depth; 0 turns it off." },
  space: { name: "Space", description: "Reverb and delay sends together, ±15 dB; 0 is dry." },
  punch: { name: "Punch", description: "Peak threshold and parallel blend." },
  thicken: { name: "Thicken", description: "The doubler amount, from none to full." },
};

type TrackDraft = Omit<NewTrack, "resolved">;

// The take a new mix opens with for a role: the starred ready one, then the newest ready one,
// then one still processing. A take that failed can never render, so it is never picked.
function openingTake(takes: readonly Take[], role: TakeRole): Take | null {
  const [first] = takes
    .filter((take) => take.role === role && take.status !== "failed")
    .sort(
      (a, b) =>
        Number(b.status === "ready") - Number(a.status === "ready") ||
        Number(b.is_best) - Number(a.is_best) ||
        b.created_at.localeCompare(a.created_at),
    );
  return first ?? null;
}

function slotOf(roles: readonly TakeRole[], index: number) {
  const role = roles[index];
  const same = roles.flatMap((other, position) => (other === role ? [position] : []));
  return { index: same.indexOf(index), count: same.length };
}

export interface MixEvents {
  // A new mix: its stems start rendering at once, so the first full mix is quick.
  created(userId: string, mix: MixRecord): Promise<void>;
}

export function createMixService(
  core: CoreServices,
  repo: MixRepository,
  dsp: DspInfo,
  userPresets: UserPresetsService,
  events: MixEvents,
) {
  const songs = songsModule(core);
  const takes = recordingsModule(core).takes;
  const analysis = analysisModule(core).takes;

  async function songTakes(userId: string, songId: string): Promise<Map<string, Take>> {
    return new Map((await takes.listForSong(userId, songId)).map((take) => [take.id, take]));
  }

  async function autoFor(userId: string, takeId: string): Promise<TrackAuto> {
    const latest = await analysis.latestAnalysis(userId, takeId);
    return latest === null
      ? { analysis_id: null, analyzer_version: null, actions: [], status: "waiting", input: null }
      : {
          analysis_id: latest.id,
          analyzer_version: latest.analyzer_version,
          actions: [],
          status: "ready",
          input: dspAnalysisInput(latest),
        };
  }

  // Resolves one track's chain through the audio service; the only place plans come from.
  async function resolve(
    style: MixStyle,
    track: TrackDraft,
    slot: { index: number; count: number },
  ): Promise<NewTrack> {
    const request: TrackPlanRequest = {
      kind: "track",
      style,
      role: track.role,
      preset: track.preset,
      macros: track.macros,
      overrides: track.overrides,
      bypass: track.bypass,
      stage_order: track.stage_order ?? null,
      analysis: track.auto.input,
      slot,
    };
    try {
      const plan = await core.audio.request("/v1/dsp/plan", request, trackPlanResponse, {
        timeoutMs: PLAN_TIMEOUT_MS,
      });
      return {
        ...track,
        auto: { ...track.auto, actions: track.auto.input === null ? [] : plan.actions },
        resolved: {
          preset: plan.preset,
          plan: plan.plan,
          plan_hash: plan.plan_hash,
          level_offset_lu: plan.level_offset_lu,
          macros: plan.macros,
          sends: plan.sends,
          default_pan: plan.default_pan,
          dsp_version: plan.dsp_version,
        },
      };
    } catch (error) {
      if (error instanceof AudioRejectedError && error.serviceCode === "invalid_request") {
        throw new ValidationError(
          {
            overrides: ["These settings don't fit together. Reset the last change and try again."],
          },
          "The chain settings can't be resolved.",
        );
      }
      throw error;
    }
  }

  async function resolveAll(
    style: MixStyle,
    tracks: readonly NewTrack[],
    only: (track: NewTrack, index: number) => boolean = () => true,
  ): Promise<NewTrack[]> {
    const roles = tracks.map((track) => track.role);
    return Promise.all(
      tracks.map(async (track, index) =>
        only(track, index) ? resolve(style, track, slotOf(roles, index)) : track,
      ),
    );
  }

  async function newTrack(userId: string, take: Take): Promise<TrackDraft> {
    return {
      take_id: take.id,
      role: take.role,
      preset: null,
      macros: {},
      overrides: {},
      bypass: {},
      stage_order: null,
      gain_trim_db: 0,
      auto_level: true,
      pan: 0,
      mute: false,
      nudge_ms: 0,
      clip: null,
      sends: { reverb_db: null, delay_db: null },
      auto: await autoFor(userId, take.id),
      auto_gain_db: null,
      auto_gain_stem_hash: null,
    };
  }

  // A take of this song that isn't a track of its mix yet.
  async function requireUnusedTake(userId: string, mix: MixRecord, takeId: string): Promise<Take> {
    const take = (await songTakes(userId, mix.song_id)).get(takeId);
    if (take === undefined) {
      await takes.get(userId, takeId);
      throw new ConflictError(
        "take_not_in_song",
        "That take belongs to another song. Pick a take recorded for this one.",
      );
    }
    if (mix.tracks.some((track) => track.take_id === takeId)) {
      throw new ConflictError("track_exists", "That take is already a track in this mix.");
    }
    return take;
  }

  // The strip keeps its sound and level; what was measured or lined up on the old take starts over.
  async function swapTake(
    userId: string,
    mix: MixRecord,
    track: NewTrack,
    takeId: string,
  ): Promise<NewTrack> {
    const take = await requireUnusedTake(userId, mix, takeId);
    if (take.role !== track.role) {
      throw new ValidationError({ take_id: ["Pick a take with the same role as this track."] });
    }
    return {
      ...track,
      take_id: take.id,
      nudge_ms: 0,
      clip: null,
      auto: await autoFor(userId, take.id),
      auto_gain_db: null,
      auto_gain_stem_hash: null,
    };
  }

  async function requireMix(userId: string, songId: string): Promise<MixRecord> {
    await songs.getSongForOwner(userId, songId);
    const mix = await repo.find(userId, songId);
    if (mix === null) {
      throw new NotFoundError("This song has no mix yet. Create one to start mixing.");
    }
    return mix;
  }

  function conflict(current: number): AppError {
    return new AppError(
      "revision_conflict",
      "The mix changed since you loaded it. Reload it and make the change again.",
      { extensions: { current } },
    );
  }

  async function write(
    userId: string,
    mix: MixRecord,
    revision: number,
    changes: MixChanges,
  ): Promise<MixRecord> {
    if (mix.revision !== revision) {
      throw conflict(mix.revision);
    }
    const saved = await repo.update(userId, mix.song_id, revision, changes, core.clock.now());
    if (saved === null) {
      const current = await repo.find(userId, mix.song_id);
      if (current === null) throw new NotFoundError();
      throw conflict(current.revision);
    }
    return saved;
  }

  async function dto(userId: string, mix: MixRecord): Promise<Mix> {
    const song = await songs.getSongForOwner(userId, mix.song_id);
    return mixDto(mix, song.beat_id, await songTakes(userId, mix.song_id));
  }

  function requireTrack(mix: MixRecord, trackId: string) {
    const index = mix.tracks.findIndex((track) => track.id === trackId);
    if (index === -1) {
      throw new NotFoundError("That track isn't in this mix.");
    }
    return index;
  }

  return {
    async presets(): Promise<MixPresets> {
      const catalogue = await dsp.presets();
      return {
        presets: catalogue.presets.map((preset) => ({
          id: preset.id,
          name: preset.name,
          description: preset.description,
          kind: preset.kind,
          macro_defaults: {
            ...Object.fromEntries(MACROS.map((macro) => [macro, catalogue.macro_baseline])),
            ...preset.macro_defaults.main,
          },
        })),
        macros: catalogue.macros.map((id) => ({ id, ...MACRO_TEXT[id] })),
        targets: [
          ...catalogue.targets.map((target) => ({
            id: target.target,
            lufs: target.target_lufs,
            ceiling_dbtp: target.ceiling_dbtp,
          })),
          { id: "custom" as const, lufs: null, ceiling_dbtp: null },
        ],
        chain_bounds: CHAIN_BOUNDS,
        mix_bounds: MIX_BOUNDS,
      };
    },

    async create(userId: string, songId: string, body: MixCreateRequest): Promise<Mix> {
      const song = await songs.getSongForOwner(userId, songId);
      if ((await repo.find(userId, songId)) !== null) {
        throw new ConflictError("mix_exists", "This song already has a mix. Open it instead.");
      }
      const available = await songTakes(userId, songId);
      let chosen: Take[];
      if (body.take_ids === undefined) {
        chosen = ROLES.flatMap((role) => openingTake([...available.values()], role) ?? []);
      } else {
        chosen = body.take_ids.map((id) => {
          const take = available.get(id);
          if (take === undefined) {
            throw new ConflictError(
              "take_not_in_song",
              "One of those takes isn't part of this song. Pick takes recorded for it.",
            );
          }
          return take;
        });
      }
      if (song.beat_id === null && chosen.length === 0) {
        throw new ConflictError(
          "nothing_to_mix",
          "Add a beat or record a take first, then create the mix.",
        );
      }
      const catalogue = await dsp.presets();
      const style: MixStyle = DEFAULT_STYLE;
      const drafts = await Promise.all(chosen.map((take) => newTrack(userId, take)));
      const roles = drafts.map((track) => track.role);
      const withPans = (
        await Promise.all(drafts.map((track, index) => resolve(style, track, slotOf(roles, index))))
      ).map((track) => ({ ...track, pan: track.resolved.default_pan }));
      const now = core.clock.now();
      try {
        const mix = await repo.insert(userId, {
          song_id: songId,
          style,
          beat: DEFAULT_BEAT,
          tracks: withPans,
          buses: busesFromStyle(catalogue.style_buses[style]),
          master: masterFromCatalogue(catalogue),
          feedback: NO_FEEDBACK,
          staging: null,
          created_at: now,
          updated_at: now,
        });
        await events.created(userId, mix);
        return await dto(userId, mix);
      } catch (error) {
        if (error instanceof MixExistsError) {
          throw new ConflictError("mix_exists", "This song already has a mix. Open it instead.");
        }
        throw error;
      }
    },

    async get(userId: string, songId: string): Promise<Mix> {
      return dto(userId, await requireMix(userId, songId));
    },

    async patch(userId: string, songId: string, revision: number, patch: MixPatch): Promise<Mix> {
      const mix = await requireMix(userId, songId);
      const catalogue = await dsp.presets();
      const changes: MixChanges = {};
      if (patch.style !== undefined && patch.style !== mix.style) {
        changes.style = patch.style;
        changes.tracks = await resolveAll(patch.style, mix.tracks);
        if (patch.buses === undefined) {
          changes.buses = busesFromStyle(catalogue.style_buses[patch.style]);
        }
      }
      if (patch.beat !== undefined) {
        changes.beat = mergeSettings(mix.beat, patch.beat);
      }
      if (patch.buses !== undefined) {
        changes.buses = mergeSettings(changes.buses ?? mix.buses, patch.buses);
      }
      if (patch.master !== undefined) {
        changes.master = applyMasterPatch(mix.master, patch.master, catalogue);
      }
      return dto(userId, await write(userId, mix, revision, changes));
    },

    async addTrack(userId: string, songId: string, revision: number, takeId: string): Promise<Mix> {
      const mix = await requireMix(userId, songId);
      const take = await requireUnusedTake(userId, mix, takeId);
      if (mix.tracks.length >= MIX_TRACKS_MAX) {
        throw new ConflictError(
          "track_limit",
          `A mix holds up to ${String(MIX_TRACKS_MAX)} tracks. Remove one first.`,
        );
      }
      const roles = [...mix.tracks.map((track) => track.role), take.role];
      const added = await resolve(
        mix.style,
        await newTrack(userId, take),
        slotOf(roles, roles.length - 1),
      );
      const others = await resolveAll(
        mix.style,
        [...mix.tracks, added],
        (track, index) => track.role === take.role && index < mix.tracks.length,
      );
      const resolved = others.map((track, index) =>
        index === mix.tracks.length ? { ...track, pan: track.resolved.default_pan } : track,
      );
      return dto(userId, await write(userId, mix, revision, { tracks: resolved }));
    },

    async patchTrack(
      userId: string,
      songId: string,
      revision: number,
      trackId: string,
      patch: TrackPatch,
    ): Promise<Mix> {
      const mix = await requireMix(userId, songId);
      const index = requireTrack(mix, trackId);
      const stored = mix.tracks[index];
      if (stored === undefined) throw new NotFoundError();
      const current =
        patch.take_id === undefined || patch.take_id === stored.take_id
          ? stored
          : await swapTake(userId, mix, stored, patch.take_id);
      const updated: NewTrack = {
        ...current,
        ...(patch.gain_trim_db === undefined ? {} : { gain_trim_db: patch.gain_trim_db }),
        ...(patch.auto_level === undefined ? {} : { auto_level: patch.auto_level }),
        ...(patch.pan === undefined ? {} : { pan: patch.pan }),
        ...(patch.mute === undefined ? {} : { mute: patch.mute }),
        ...(patch.nudge_ms === undefined ? {} : { nudge_ms: patch.nudge_ms }),
        ...(patch.clip === undefined ? {} : { clip: patch.clip }),
        ...(patch.preset === undefined ? {} : { preset: patch.preset }),
        ...(patch.stage_order === undefined ? {} : { stage_order: patch.stage_order }),
        macros: { ...current.macros, ...definedOnly(patch.macros ?? {}) },
        overrides:
          patch.overrides === undefined
            ? current.overrides
            : mergeOverrides(current.overrides, patch.overrides),
        bypass: { ...current.bypass, ...patch.bypass },
        sends: {
          reverb_db:
            patch.sends?.reverb_db === undefined ? current.sends.reverb_db : patch.sends.reverb_db,
          delay_db:
            patch.sends?.delay_db === undefined ? current.sends.delay_db : patch.sends.delay_db,
        },
      };
      const tracks: NewTrack[] = [...mix.tracks];
      tracks[index] = changesPlan(patch)
        ? await resolve(
            mix.style,
            updated,
            slotOf(
              tracks.map((track) => track.role),
              index,
            ),
          )
        : updated;
      return dto(userId, await write(userId, mix, revision, { tracks }));
    },

    // A saved preset replaces the track's preset, macros, overrides and stage order.
    async applyUserPreset(
      userId: string,
      songId: string,
      revision: number,
      trackId: string,
      presetId: string,
    ): Promise<Mix> {
      const mix = await requireMix(userId, songId);
      const index = requireTrack(mix, trackId);
      const current = mix.tracks[index];
      if (current === undefined) throw new NotFoundError();
      const saved = await userPresets.require(userId, presetId);
      const tracks: NewTrack[] = [...mix.tracks];
      tracks[index] = await resolve(
        mix.style,
        {
          ...current,
          preset: saved.preset,
          macros: saved.macros,
          overrides: saved.overrides,
          stage_order: saved.stage_order,
        },
        slotOf(
          tracks.map((track) => track.role),
          index,
        ),
      );
      return dto(userId, await write(userId, mix, revision, { tracks }));
    },

    // Removing a track that isn't there is a no-op, so a retried delete succeeds.
    async removeTrack(
      userId: string,
      songId: string,
      revision: number,
      trackId: string,
    ): Promise<void> {
      const mix = await requireMix(userId, songId);
      const removed = mix.tracks.find((track) => track.id === trackId);
      if (removed === undefined) {
        return;
      }
      const remaining = mix.tracks.filter((track) => track.id !== trackId);
      const tracks = await resolveAll(mix.style, remaining, (track) => track.role === removed.role);
      await write(userId, mix, revision, { tracks });
    },

    // Runs the auto engineer on the take's newest analysis; macros and overrides start over.
    async rerunAuto(
      userId: string,
      songId: string,
      revision: number,
      trackId: string,
    ): Promise<Mix> {
      const mix = await requireMix(userId, songId);
      const index = requireTrack(mix, trackId);
      const current = mix.tracks[index];
      if (current === undefined) throw new NotFoundError();
      const auto = await autoFor(userId, current.take_id);
      if (auto.status === "waiting") {
        throw new ConflictError(
          "analysis_not_ready",
          "The take's analysis isn't ready yet. Wait for it, then run auto again.",
        );
      }
      const tracks: NewTrack[] = [...mix.tracks];
      tracks[index] = await resolve(
        mix.style,
        { ...current, auto, macros: {}, overrides: {} },
        slotOf(
          tracks.map((track) => track.role),
          index,
        ),
      );
      return dto(userId, await write(userId, mix, revision, { tracks }));
    },

    // Puts back the settings a master was rendered with; the revision goes up and nothing is deleted.
    async restore(
      userId: string,
      songId: string,
      revision: number,
      snapshot: Record<string, unknown> | null,
    ): Promise<Mix> {
      const mix = await requireMix(userId, songId);
      const parsed = restoredSettings.safeParse(snapshot);
      if (!parsed.success) {
        throw new ValidationError(
          { render_id: ["Pick a master of this song to restore."] },
          "That render has no settings to restore.",
        );
      }
      const available = await songTakes(userId, songId);
      const missing = parsed.data.tracks.filter((track) => !available.has(track.take_id));
      if (missing.length > 0) {
        throw new AppError(
          "take_missing",
          "A take this master used was deleted, so its settings can't come back as they were.",
          { extensions: { take_missing_track_ids: missing.map((track) => track.id) } },
        );
      }
      return dto(
        userId,
        await write(userId, mix, revision, {
          style: parsed.data.style,
          beat: parsed.data.beat,
          buses: parsed.data.buses,
          master: parsed.data.master,
          tracks: parsed.data.tracks,
        }),
      );
    },

    async deleteAllForSong(userId: string, songId: string): Promise<void> {
      await repo.deleteForSong(userId, songId);
    },

    async deleteAllForUser(userId: string): Promise<void> {
      await repo.deleteAllForUser(userId);
    },

    countMixesUsingTake: (userId: string, takeId: string) => repo.countUsingTake(userId, takeId),

    removeTakeFromMix: (userId: string, takeId: string) =>
      repo.pullTake(userId, takeId, core.clock.now()),
  };
}

export type MixService = ReturnType<typeof createMixService>;

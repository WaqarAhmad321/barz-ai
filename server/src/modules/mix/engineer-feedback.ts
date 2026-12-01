import {
  controlPatch,
  MACROS,
  mixFeedbackJobPayload,
  type JobRef,
  type mixFeedbackItem,
} from "@barz/shared";
import { z } from "zod";
import type { CoreServices } from "../../app.js";
import { ConflictError, NotFoundError } from "../../core/http/errors.js";
import { AiUnavailableError } from "../../core/integrations/ai.js";
import { aiModule } from "../ai/index.js";
import { AiBudgetExceededError, AiPausedError } from "../ai/budget.js";
import { AiInvalidOutputError, AiRefusedError } from "../ai/claude.js";
import type { MixRecord, MixRepository } from "./mix.repository.js";
import type { RenderRecord, RendersRepository } from "./renders.repository.js";

type Item = z.infer<typeof mixFeedbackItem>;

const FEEDBACK_JOB_TIMEOUT_MS = 2 * 60 * 1000;
const FEEDBACK_ATTEMPTS = 2;
const AUTO_QUEUE_GAP_MS = 2 * 60 * 1000;
const ITEMS_MAX = 30;
const SUGGESTIONS_MAX = 5;
const BURIED_BELOW_LU = -2;
const TOO_LOUD_ABOVE_LU = 6;
const HEAVY_LIMITING_DB = 6;
const OVER_COMPRESSED_PLR_DB = 6;
const HARSH_SIBILANCE_RATIO_DB = -6;
const PLOSIVES_PER_MINUTE = 4;

const measurements = z.looseObject({
  integrated_lufs: z.number().nullable(),
  true_peak_dbtp: z.number().nullable(),
  plr_db: z.number().nullable(),
  noise_floor_dbfs: z.number().nullable().optional(),
  sibilance_ratio_db: z.number().nullable().optional(),
});
const masterResult = z.looseObject({
  target_lufs: z.number(),
  achieved_lufs: z.number().nullable(),
  target_reached: z.boolean(),
  limiter_peak_reduction_db: z.number(),
});
const trackGains = z.array(
  z.looseObject({ track_id: z.string(), over_beat_lu: z.number().nullable() }),
);

// Problem codes from the auto engineer's own actions on each track.
const ACTION_PROBLEMS: Record<string, string> = {
  noisy_room: "noisy_room",
  input_clipped: "input_clipped",
  recorded_too_quiet: "recorded_too_quiet",
  eq_mud: "muddy",
  eq_harsh: "harsh_upper_mids",
  hum: "hum",
};

const PROBLEM_TEXT: Record<string, string> = {
  noisy_room: "The room noise is high on this take, so the cleanup works hard.",
  input_clipped: "This take clipped while recording; distortion from that can't be undone.",
  recorded_too_quiet:
    "This take was recorded very quietly, which lifts its noise along with the voice.",
  harsh_sibilance: "The S and SH sounds are sharp on this take.",
  plosives: "P and B pops hit the mic often on this take.",
  hum: "There is mains hum under this take.",
  muddy: "The low mids are thick, which can make the words less clear.",
  harsh_upper_mids: "The upper mids are harsh, which can tire the ear.",
  vocal_buried: "The vocal sits low under the beat.",
  vocal_too_loud: "The vocal sits far on top of the beat.",
  heavy_limiting: "The master leans on the limiter, which flattens the punch.",
  target_unreachable: "The master couldn't reach its loudness target cleanly, so it stopped short.",
  over_compressed: "The master has little room between peaks and average level.",
};

function measured(code: string, label: string, before: number | null): Item {
  return {
    group: "measured",
    code,
    text: `${label}: ${PROBLEM_TEXT[code] ?? code}`,
    before,
    after: null,
    control: null,
  };
}

function done(code: string, text: string, before: number | null, after: number | null): Item {
  return { group: "done", code, text, before, after, control: null };
}

export interface FeedbackInputs {
  readonly mix: MixRecord;
  readonly names: ReadonlyMap<string, string>;
  readonly stems: ReadonlyMap<string, RenderRecord>;
  readonly fullMix: RenderRecord | null;
  readonly master: RenderRecord | null;
}

const round = (value: number) => Math.round(value * 10) / 10;

// What was measured and what the chain did, from the renders' own numbers.
export function engineerItems(inputs: FeedbackInputs): Item[] {
  const { mix, names, stems, fullMix, master } = inputs;
  const items: Item[] = [];
  for (const track of mix.tracks) {
    const label = names.get(track.id) ?? "A track";
    for (const action of track.auto.actions) {
      const problem = ACTION_PROBLEMS[action.code];
      if (problem !== undefined) items.push(measured(problem, label, action.measured));
      if (action.code === "de_ess" && (action.measured ?? -Infinity) > HARSH_SIBILANCE_RATIO_DB) {
        items.push(measured("harsh_sibilance", label, action.measured));
      }
      if (action.code === "plosive" && (action.measured ?? 0) > PLOSIVES_PER_MINUTE) {
        items.push(measured("plosives", label, action.measured));
      }
    }
    const stem = stems.get(track.id);
    const before = measurements.safeParse(stem?.input_measurements);
    const after = measurements.safeParse(stem?.measurements);
    if (before.success && after.success) {
      const floorBefore = before.data.noise_floor_dbfs ?? null;
      const floorAfter = after.data.noise_floor_dbfs ?? null;
      if (floorBefore !== null && floorAfter !== null) {
        items.push(
          done(
            "denoise",
            `${label}: the room noise floor went from ${String(round(floorBefore))} to ${String(round(floorAfter))} dBFS.`,
            floorBefore,
            floorAfter,
          ),
        );
      }
      const sibBefore = before.data.sibilance_ratio_db ?? null;
      const sibAfter = after.data.sibilance_ratio_db ?? null;
      if (sibBefore !== null && sibAfter !== null) {
        items.push(
          done(
            "de_ess",
            `${label}: sibilance went from ${String(round(sibBefore))} to ${String(round(sibAfter))} dB against the voice.`,
            sibBefore,
            sibAfter,
          ),
        );
      }
    }
  }
  const gains = trackGains.safeParse(fullMix?.track_gains);
  if (gains.success) {
    for (const gain of gains.data) {
      const label = names.get(gain.track_id) ?? "A track";
      if (gain.over_beat_lu === null) continue;
      if (gain.over_beat_lu < BURIED_BELOW_LU)
        items.push(measured("vocal_buried", label, gain.over_beat_lu));
      if (gain.over_beat_lu > TOO_LOUD_ABOVE_LU)
        items.push(measured("vocal_too_loud", label, gain.over_beat_lu));
    }
  }
  const result = masterResult.safeParse(master?.master_result);
  const mixLoudness = measurements.safeParse(fullMix?.measurements);
  const masterLoudness = measurements.safeParse(master?.measurements);
  if (result.success) {
    if (!result.data.target_reached) {
      items.push(measured("target_unreachable", "Master", result.data.achieved_lufs));
    }
    if (result.data.limiter_peak_reduction_db > HEAVY_LIMITING_DB) {
      items.push(measured("heavy_limiting", "Master", result.data.limiter_peak_reduction_db));
    }
    const from = mixLoudness.success ? mixLoudness.data.integrated_lufs : null;
    items.push(
      done(
        "master_loudness",
        `Master: loudness went to ${String(round(result.data.achieved_lufs ?? result.data.target_lufs))} LUFS for a ${String(result.data.target_lufs)} LUFS target.`,
        from,
        result.data.achieved_lufs,
      ),
    );
  }
  if (masterLoudness.success && (masterLoudness.data.plr_db ?? Infinity) < OVER_COMPRESSED_PLR_DB) {
    items.push(measured("over_compressed", "Master", masterLoudness.data.plr_db));
  }
  return items.slice(0, ITEMS_MAX);
}

// What the AI reads: the items above and the controls it may suggest, with their ranges.
export function engineerFacts(inputs: FeedbackInputs, items: readonly Item[]): string {
  const trackLines = inputs.mix.tracks.map(
    (track) => `- ${inputs.names.get(track.id) ?? "Track"} (${track.role}): tracks.${track.id}`,
  );
  return [
    "<facts>",
    ...items.map(
      (item) =>
        `- ${item.group} ${item.code}: ${item.text}${item.before === null ? "" : ` (before ${String(item.before)}${item.after === null ? "" : `, after ${String(item.after)}`})`}`,
    ),
    "</facts>",
    "<controls>",
    ...trackLines,
    `- per track: .macros.<${MACROS.join("|")}> 0–100 (50 is the preset), .gain_trim_db −60–12, .pan −100–100, .sends.reverb_db and .sends.delay_db −60–0, .overrides.<stage>.<param> within the chain bounds`,
    "- beat.gain_trim_db −24–12, beat.duck.depth_db 0–9, beat.duck.mode off|presence|full",
    "- buses.vocal_glue 0–100, buses.reverb.size 0–1, buses.delay.feedback 0–0.5",
    "- master.target streaming|loud|club|apple, master.glue 0–100, master.width −100–50, master.air_db −3–3",
    "</controls>",
  ].join("\n");
}

const AI_FAILURES = [
  AiUnavailableError,
  AiBudgetExceededError,
  AiPausedError,
  AiRefusedError,
  AiInvalidOutputError,
];

export function createEngineerFeedback(
  core: CoreServices,
  mixes: MixRepository,
  renders: RendersRepository,
  takeNames: (userId: string, songId: string) => Promise<Map<string, string>>,
) {
  async function inputsFor(
    userId: string,
    mix: MixRecord,
    render: RenderRecord,
  ): Promise<FeedbackInputs> {
    const all = await renders.listForSongAll(userId, mix.song_id);
    const stems = new Map(
      all
        .filter(
          (item) =>
            item.kind === "stem" &&
            item.range === null &&
            item.variant === "processed" &&
            item.status === "ready",
        )
        .sort((a, b) => a.created_at.getTime() - b.created_at.getTime())
        .flatMap((item) => (item.track_id === null ? [] : [[item.track_id, item] as const])),
    );
    const fullMix =
      render.kind === "mix"
        ? render
        : (all.find((item) => item.id === render.inputs.mix_render_id) ?? null);
    const byTake = await takeNames(userId, mix.song_id);
    const names = new Map(
      mix.tracks.map((track) => [track.id, byTake.get(track.take_id) ?? "A take"]),
    );
    return { mix, names, stems, fullMix, master: render.kind === "master" ? render : null };
  }

  async function run(userId: string, songId: string, renderId: string): Promise<void> {
    const mix = await mixes.find(userId, songId);
    const render = await renders.find(userId, renderId);
    if (mix === null || render?.status !== "ready") return;
    const inputs = await inputsFor(userId, mix, render);
    const base = engineerItems(inputs);
    const trackIds = mix.tracks.map((track) => track.id);
    let items: Item[] = base;
    let aiNotes: "ok" | "unavailable" = "ok";
    try {
      const advice = await aiModule(core).mixAdvice(userId, engineerFacts(inputs, base));
      const notes = new Map(advice.notes.map((note) => [note.code, note.text]));
      const suggestions = advice.suggestions.flatMap((suggestion): Item[] =>
        controlPatch(suggestion.path, suggestion.value, trackIds) === null
          ? []
          : [
              {
                group: "suggestion",
                code: suggestion.code.slice(0, 32),
                text: suggestion.text,
                before: null,
                after: null,
                control: { path: suggestion.path, value: suggestion.value },
              },
            ],
      );
      items = [
        ...base.map((item) => ({ ...item, text: notes.get(item.code) ?? item.text })),
        ...suggestions.slice(0, SUGGESTIONS_MAX),
      ].slice(0, ITEMS_MAX);
    } catch (error) {
      if (!AI_FAILURES.some((failure) => error instanceof failure)) throw error;
      aiNotes = "unavailable";
    }
    await mixes.updateQuietly(userId, songId, {
      feedback: {
        ...mix.feedback,
        status: "ready",
        render_id: render.id,
        ai_notes: aiNotes,
        items,
        generated_at: core.clock.now(),
      },
    });
  }

  async function queue(userId: string, mix: MixRecord, render: RenderRecord): Promise<JobRef> {
    const job = await core.jobs.enqueue(
      "mix_feedback",
      { song_id: mix.song_id, render_id: render.id },
      userId,
      { dedupe_key: `mix_feedback:${mix.song_id}:${render.id}` },
    );
    const now = core.clock.now();
    await mixes.updateQuietly(userId, mix.song_id, {
      feedback: {
        ...mix.feedback,
        status: "generating",
        render_id: render.id,
        queued_at: now,
        mix_revision: mix.revision,
      },
    });
    return job;
  }

  return {
    register(): void {
      core.jobs.register("mix_feedback", {
        payload_schema: mixFeedbackJobPayload,
        concurrency: 2,
        timeout_ms: FEEDBACK_JOB_TIMEOUT_MS,
        max_attempts: FEEDBACK_ATTEMPTS,
        async handler({ song_id, render_id }, ctx) {
          if (ctx.owner_id !== null) await run(ctx.owner_id, song_id, render_id);
          return undefined;
        },
      });
    },

    // After a full mix (first of its revision) or any master, at most once every 2 minutes.
    async autoQueue(userId: string, render: RenderRecord): Promise<void> {
      const mix = await mixes.find(userId, render.song_id);
      if (mix === null) return;
      const last = mix.feedback.queued_at;
      const recent =
        last instanceof Date && core.clock.now().getTime() - last.getTime() < AUTO_QUEUE_GAP_MS;
      const sameRevision = render.kind === "mix" && mix.feedback.mix_revision === mix.revision;
      if (recent || sameRevision) return;
      await queue(userId, mix, render);
    },

    async request(userId: string, songId: string): Promise<JobRef> {
      const mix = await mixes.find(userId, songId);
      if (mix === null)
        throw new NotFoundError("This song has no mix yet. Create one to start mixing.");
      const [latest] = await renders.history(userId, songId, null, 1);
      if (latest === undefined) {
        throw new ConflictError(
          "no_full_render",
          "Feedback needs a full mix or a master. Render one, then ask again.",
        );
      }
      return queue(userId, mix, latest);
    },
  };
}

export type EngineerFeedback = ReturnType<typeof createEngineerFeedback>;

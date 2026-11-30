import { createHash } from "node:crypto";
import { z } from "zod";
import type { AuthTestApp } from "./auth.harness.js";

const SPECTRUM_BANDS = 31;
const FAKE_BPM = 90;
const FAKE_POCKET_MS = 12;
const MEASURED_ANCHOR_MS = 1250;
const WORD_MS = 300;
const BAR_MS = 2667;

const signalBody = z.object({
  analysis_id: z.string(),
  input_key: z.string(),
  outputs: z.object({ data: z.string() }),
  beat: z.object({ offset_ms: z.number(), contains_beat: z.boolean() }).optional(),
});

const alignBody = z.object({
  analysis_id: z.string(),
  bars: z.array(
    z.object({
      ref: z.string(),
      words: z.array(z.object({ pronunciations: z.array(z.array(z.string())) })),
    }),
  ),
});

const deliveryBody = z.object({
  analysis_id: z.string(),
  offset_ms: z.number(),
  role: z.enum(["main", "double", "adlib"]),
  grid: z.object({ source: z.enum(["beat", "estimated_from_take"]) }).nullable(),
  alignment: z
    .object({
      performed_bars: z.array(
        z.object({
          bar_ref: z.string(),
          occurrence: z.number(),
          start_ms: z.number(),
          end_ms: z.number(),
          words: z.array(z.object({ index: z.number(), start_ms: z.number().nullable() })),
        }),
      ),
    })
    .nullable(),
  written_syllables: z.record(z.string(), z.number()),
});

async function stored(ctx: AuthTestApp, key: string) {
  const data = Buffer.from(JSON.stringify({ contours: [] }));
  await ctx.core.storage.put(key, data);
  return {
    key,
    bytes: data.length,
    sha256: createHash("sha256").update(data).digest("hex"),
    mime: "application/json",
    ext: "json",
  };
}

const quality = {
  vocal_found: true,
  integrated_lufs: -18,
  active_level_dbfs: -16,
  noise_floor_dbfs: -62,
  snr_db: 46,
  true_peak_dbtp: -2.5,
  sample_peak_dbfs: -2.8,
  crest_factor_db: 14,
  clipped_sample_ratio: 0,
  dc_offset: 0,
  f0_median_hz: 140,
  f0_p10_hz: 112,
  bandwidth_hz: 16_000,
  room_decay_db_per_s: null,
  spectrum_third_octave_db: Array.from({ length: SPECTRUM_BANDS }, () => -20),
  clipping: { count: 0, events: [], clipped_sample_ratio: 0, status: "ok", note: null },
  hum: { freq_hz: null, level_dbfs: null, prominence_db: 0, status: "ok" },
  plosives: {
    count: 1,
    per_minute: 2,
    events: [{ time_ms: 900, low_band_peak_db: -12 }],
    status: "check",
  },
  sibilance: { ratio_p95_db: 4, peak_hz: 7000, count: 0, per_minute: 0, events: [], status: "ok" },
  level_consistency: { window_ms: 3000, hop_ms: 1000, drift_lu: 1.5, spans: [], status: "ok" },
  statuses: { true_peak: "ok", clipping: "ok", level: "ok", plosives: "check" },
  metrics: [],
  notes: [],
};

const pitch = {
  has_sung_parts: false,
  sung_s: 0,
  notes: [],
  stability_cents: null,
  range: null,
  in_key_pct: null,
};

function bleedFor(beat: z.infer<typeof signalBody>["beat"]) {
  if (beat === undefined) {
    return null;
  }
  const found = beat.contains_beat;
  return {
    detected: found,
    level_db: found ? -22 : null,
    measured_offset_ms: found ? MEASURED_ANCHOR_MS : null,
    offset_difference_ms: found ? MEASURED_ANCHOR_MS - beat.offset_ms : null,
    normalised_peak: found ? 0.92 : 0.1,
    peak_to_median: found ? 9 : 1.2,
    confidence: found ? 0.9 : 0.1,
    searched_ms: 4000,
    status: found ? "check" : "ok",
  };
}

function estimatedTempo() {
  const period = 60_000 / FAKE_BPM;
  const beats = Array.from({ length: 16 }, (_, index) => Math.round(index * period));
  return {
    source: "estimated_from_take",
    bpm: FAKE_BPM,
    confidence: 0.7,
    candidates: [{ bpm: FAKE_BPM, score: 0.7 }],
    beats_ms: beats,
    downbeats_ms: beats.filter((_, index) => index % 4 === 0),
  };
}

const header = (analysisId: string) => ({
  analysis_id: analysisId,
  analyzer_version: "1.0.0",
  params_hash: "b".repeat(64),
});

async function signalAnswer(ctx: AuthTestApp, body: unknown) {
  const request = signalBody.parse(body);
  return {
    ...header(request.analysis_id),
    duration_ms: 8000,
    quality,
    activity: [{ start_ms: 400, end_ms: 7600 }],
    nuclei: [600, 900, 1200, 1500].map((peak) => ({
      peak_ms: peak,
      vowel_onset_ms: peak - 30,
      intensity_db: -18,
    })),
    breaths: [{ start_ms: 4100, end_ms: 4400, level_db: -38 }],
    pitch,
    bleed: bleedFor(request.beat),
    bleed_skipped_reason: request.beat === undefined ? "no_beat" : null,
    take_tempo: request.beat === undefined ? estimatedTempo() : null,
    data_file: await stored(ctx, request.outputs.data),
  };
}

function alignAnswer(body: unknown) {
  const request = alignBody.parse(body);
  return {
    ...header(request.analysis_id),
    model: { name: "fake-ctc", revision: "1", variant: "base" },
    method: "ctc",
    failure_reason: null,
    coverage: 0.9,
    mean_confidence: 0.82,
    margin_per_frame: 1.1,
    performed_bars: request.bars.map((bar, b) => ({
      bar_ref: bar.ref,
      occurrence: 1,
      start_ms: b * BAR_MS,
      end_ms: (b + 1) * BAR_MS,
      words: bar.words.map((word, index) => ({
        index,
        start_ms: b * BAR_MS + index * WORD_MS,
        end_ms: b * BAR_MS + (index + 1) * WORD_MS,
        confidence: 0.82,
        status: word.pronunciations.length === 0 ? "wildcard" : "aligned",
        phones: [],
      })),
    })),
    unplaced: [],
    skipped_bar_refs: [],
    repeated: [],
  };
}

function deliveryAnswer(body: unknown) {
  const request = deliveryBody.parse(body);
  const timed = request.grid !== null;
  const performed = request.alignment?.performed_bars ?? [];
  const words = performed.flatMap((bar) =>
    bar.words.flatMap((word) =>
      word.start_ms === null
        ? []
        : [
            {
              bar_ref: bar.bar_ref,
              occurrence: bar.occurrence,
              index: word.index,
              timing_point_ms: word.start_ms,
              beat_time_ms: word.start_ms - request.offset_ms,
              timing_source: "aligned",
              deviation_ms: timed ? FAKE_POCKET_MS : null,
              confidence: 0.82,
              clarity_flags: [],
              clarity_ratio_db: null,
              pronunciation: null,
            },
          ],
    ),
  );
  const bars =
    performed.length > 0
      ? performed.map((bar, index) => ({
          ref: bar.bar_ref,
          occurrence: bar.occurrence,
          measure: index + 1,
          start_ms: bar.start_ms,
          end_ms: bar.end_ms,
          subdivision: timed ? "straight" : null,
          grid_step_ms: timed ? 166 : null,
          mean_rel_ms: timed ? FAKE_POCKET_MS : null,
          spread_ms: timed ? 18 : null,
          drift_ms_per_beat: timed ? 0 : null,
          bar_class: timed ? "in_pocket" : "unknown",
          confident_words: bar.words.length,
          written: request.written_syllables[bar.bar_ref] ?? null,
          delivered: bar.words.length,
          rate_per_s: 4,
          syllable_flag: false,
          mid_bar_breaths: 0,
        }))
      : [];
  return {
    ...header(request.analysis_id),
    timing_unit: performed.length > 0 ? "bars" : "measures",
    grid_source: request.grid?.source ?? null,
    timing_skipped_reason: timed ? null : "no_beat",
    summary: {
      pocket_ms: timed ? FAKE_POCKET_MS : null,
      pocket_label: timed ? "laid_back" : null,
      tightness_ms: timed ? 18 : null,
      on_grid_pct: timed ? 86 : null,
      tolerance_ms: timed ? 30 : null,
      delivered_rate: 4,
      confident_words: words.length,
      suggested_nudge_ms: null,
      nudge_reason: null,
    },
    bars,
    words,
    pauses: [
      {
        start_ms: 4100,
        duration_ms: 300,
        measure: timed ? 2 : null,
        beat_position: timed ? 3.5 : null,
        after_ref: performed[0]?.bar_ref ?? null,
        kind: "breath",
      },
    ],
    breath_plan: {
      breaths_per_minute: 7.5,
      longest_run_s: 3.7,
      longest_run_flagged: false,
      mid_bar_breaths: 0,
    },
    pronunciation: {
      available: performed.length > 0,
      reason: performed.length > 0 ? null : "no_alignment",
      flagged_words: 0,
    },
    double_sync:
      request.role === "double"
        ? {
            available: false,
            reason: "no_best_main",
            median_abs_ms: null,
            within_30ms_pct: null,
            loose_bar_refs: [],
          }
        : null,
  };
}

// Standing answers for the three take-analysis calls, worked out from each request.
export function installTakeAnalysisFakes(ctx: AuthTestApp): void {
  ctx.fakes.audio.always("/v1/analyze/take/signal", (body: unknown) => signalAnswer(ctx, body));
  ctx.fakes.audio.always("/v1/analyze/take/align", alignAnswer);
  ctx.fakes.audio.always("/v1/analyze/take/delivery", deliveryAnswer);
}

export const FAKE_TAKE = {
  pocketMs: FAKE_POCKET_MS,
  measuredAnchorMs: MEASURED_ANCHOR_MS,
  bpm: FAKE_BPM,
};

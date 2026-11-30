import { takeAnalysis, type TakeAnalysis } from "@barz/shared";

const SPECTRUM_BANDS = 31;

// A valid take's signal results, shared by the audio fakes and unit tests.
export const QUALITY = {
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

export const PITCH = {
  has_sung_parts: false,
  sung_s: 0,
  notes: [],
  stability_cents: null,
  range: null,
  in_key_pct: null,
};

type Bar = TakeAnalysis["bars"][number];

export function barFixture(ref: string, overrides: Partial<Bar> = {}): Bar {
  return {
    ref,
    occurrence: 1,
    measure: null,
    start_ms: 0,
    end_ms: 2000,
    subdivision: "straight",
    grid_step_ms: 166,
    mean_rel_ms: 0,
    spread_ms: 20,
    drift_ms_per_beat: 0,
    bar_class: "in_pocket",
    confident_words: 4,
    written: 8,
    delivered: 8,
    rate_per_s: 4,
    syllable_flag: false,
    mid_bar_breaths: 0,
    ...overrides,
  };
}

export function takeAnalysisFixture(overrides: Partial<TakeAnalysis> = {}): TakeAnalysis {
  return takeAnalysis.parse({
    id: "65f1c0ffee0123456789abcd",
    analyzer_version: "1.0.0",
    models: [],
    data_file_id: "65f1c0ffee0123456789abce",
    duration_ms: 8000,
    created_at: "2026-11-30T10:00:00.000Z",
    completed_at: "2026-11-30T10:00:05.000Z",
    quality: QUALITY,
    breaths: [],
    pitch: PITCH,
    bleed: null,
    bleed_skipped_reason: null,
    take_tempo: null,
    alignment: {
      method: "ctc",
      model: null,
      coverage: 0.9,
      mean_confidence: 0.8,
      margin_per_frame: 1,
      failure_reason: null,
      skipped_bar_refs: [],
      repeated: [],
      unplaced: [],
    },
    timing_unit: "bars",
    grid_source: "beat",
    timing_skipped_reason: null,
    summary: {
      pocket_ms: 10,
      pocket_label: "laid_back",
      tightness_ms: 20,
      on_grid_pct: 80,
      tolerance_ms: 30,
      delivered_rate: 4,
      confident_words: 10,
      suggested_nudge_ms: null,
      nudge_reason: null,
    },
    bars: [],
    words: [],
    pauses: [],
    breath_plan: {
      breaths_per_minute: 6,
      longest_run_s: 4,
      longest_run_flagged: false,
      mid_bar_breaths: 0,
    },
    pronunciation: { available: true, reason: null, flagged_words: 0 },
    double_sync: null,
    ...overrides,
  });
}

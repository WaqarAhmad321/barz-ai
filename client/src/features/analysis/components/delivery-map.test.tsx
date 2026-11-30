import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { takeAnalysis } from "@barz/shared";
import { DeliveryMap } from "./delivery-map";
import { MetricCards } from "./metric-cards";

const BAR_REFS = ["verse-bar-01", "verse-bar-02"];

const analysis = takeAnalysis.parse({
  id: "65f1c0ffee0123456789abcd",
  analyzer_version: "1.0.0",
  models: [],
  data_file_id: "65f1c0ffee0123456789abce",
  duration_ms: 8000,
  created_at: "2026-11-30T10:00:00.000Z",
  completed_at: "2026-11-30T10:00:05.000Z",
  quality: {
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
    spectrum_third_octave_db: Array.from({ length: 31 }, () => -20),
    clipping: { count: 0, events: [], clipped_sample_ratio: 0, status: "ok", note: null },
    hum: { freq_hz: null, level_dbfs: null, prominence_db: 0, status: "ok" },
    plosives: { count: 1, per_minute: 2, events: [], status: "check" },
    sibilance: {
      ratio_p95_db: 4,
      peak_hz: 7000,
      count: 0,
      per_minute: 0,
      events: [],
      status: "ok",
    },
    level_consistency: { window_ms: 3000, hop_ms: 1000, drift_lu: 1.5, spans: [], status: "ok" },
    statuses: { plosives: "check" },
    metrics: [],
    notes: [],
  },
  breaths: [],
  pitch: {
    has_sung_parts: false,
    sung_s: 0,
    notes: [],
    stability_cents: null,
    range: null,
    in_key_pct: null,
  },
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
    pocket_ms: 12,
    pocket_label: "laid_back",
    tightness_ms: 18,
    on_grid_pct: 86,
    tolerance_ms: 30,
    delivered_rate: 4,
    confident_words: 2,
    suggested_nudge_ms: null,
    nudge_reason: null,
  },
  bars: BAR_REFS.map((ref, index) => ({
    ref,
    occurrence: 1,
    measure: index + 1,
    start_ms: index * 2000,
    end_ms: index * 2000 + 1800,
    subdivision: "straight",
    grid_step_ms: 125,
    mean_rel_ms: index === 0 ? 0 : -80,
    spread_ms: 15,
    drift_ms_per_beat: 0,
    bar_class: index === 0 ? "in_pocket" : "rushed",
    confident_words: 3,
    written: 8,
    delivered: 8,
    rate_per_s: 4,
    syllable_flag: false,
    mid_bar_breaths: 0,
  })),
  words: [
    {
      bar_ref: "verse-bar-02",
      occurrence: 1,
      index: 0,
      timing_point_ms: 2100,
      beat_time_ms: 2100,
      timing_source: "aligned",
      deviation_ms: -70,
      confidence: 0.8,
      clarity_flags: ["muffled"],
      clarity_ratio_db: null,
      pronunciation: null,
    },
  ],
  pauses: [],
  breath_plan: {
    breaths_per_minute: 7.5,
    longest_run_s: 3.7,
    longest_run_flagged: false,
    mid_bar_breaths: 0,
  },
  pronunciation: { available: true, reason: null, flagged_words: 1 },
  double_sync: null,
});

const beats = Array.from({ length: 10 }, (_, index) => index * 500);

describe("delivery map", () => {
  it("names each bar's timing in words and moves between bars with the arrow keys", () => {
    const onSelect = vi.fn();
    const onOpen = vi.fn();
    render(
      <DeliveryMap
        analysis={analysis}
        beats={beats}
        offsetMs={0}
        selected={0}
        onSelect={onSelect}
        onOpen={onOpen}
      />,
    );
    const first = screen.getByRole("button", { name: "Bar 1: In the pocket. In the pocket." });
    const second = screen.getByRole("button", {
      name: "Bar 2: Rushed. Rushed, about 80 ms early.",
    });
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(onSelect).toHaveBeenCalledWith(1);
    fireEvent.click(second);
    expect(onOpen).toHaveBeenCalledWith(1);
  });
});

describe("metric cards", () => {
  it("explains each number with what it measures and its limits", () => {
    render(<MetricCards analysis={analysis} />);
    expect(
      screen.getByText(
        "You sit laid back, about 12 ms behind the grid, with 86% of words in your pocket.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("1 of 2 bars drift from your pocket.")).toBeInTheDocument();
    expect(screen.getByText("1 word may be hard for a listener to catch.")).toBeInTheDocument();
    expect(screen.getByText("Worth a look: plosives.")).toBeInTheDocument();
    expect(screen.getAllByText("What this measures").length).toBeGreaterThan(5);
    expect(screen.getAllByText("Limits").length).toBeGreaterThan(5);
  });
});

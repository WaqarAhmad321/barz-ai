import { describe, expect, it } from "vitest";
import type { Take } from "@barz/shared";
import { editedName, savePlan } from "./save-metadata";
import { measuredClock, snapSeconds } from "./snap";
import { formatPlace, formatShift, gridLines } from "./view";

const CLOCK = { bpm: 120, origin_seconds: 0.25 };

const recorded: Take = {
  id: "65f1c0ffee0123456789abc1",
  song_id: "65f1c0ffee0123456789abc3",
  lyric_version_id: null,
  timing_hint: null,
  take_number: 3,
  notes: "",
  is_best: false,
  status: "ready",
  failure_code: null,
  analysis_status: "ready",
  files: {
    original_id: "65f1c0ffee0123456789abc4",
    processing_id: null,
    sync_id: null,
    stream_id: null,
    peaks_id: null,
  },
  duration_ms: 10_000,
  original: null,
  cleaned_from: null,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  beat_id: "65f1c0ffee0123456789abc2",
  source: "recorded",
  name: "Take 3",
  role: "double",
  lyric_scope: null,
  timing: {
    beat_anchor_ms: 4000,
    latency_ms: 60,
    latency_source: "calibrated",
    nudge_ms: 15,
    start_measure: 2,
  },
  offset_ms: 3955,
  capture: {
    browser_family: "Chrome",
    context_sample_rate_hz: 48_000,
    input_kind: "usb",
    applied: {
      echo_cancellation: false,
      noise_suppression: false,
      auto_gain_control: false,
      channel_count: 1,
    },
    count_in_measures: 1,
    click: false,
  },
};

describe("snapping", () => {
  it("snaps to the beat's own grid", () => {
    expect(snapSeconds(1.32, CLOCK, "1/4")).toBeCloseTo(1.25);
    expect(snapSeconds(1.4, CLOCK, "1/8")).toBeCloseTo(1.5);
    expect(snapSeconds(1.32, CLOCK, "1/16")).toBeCloseTo(1.375);
  });

  it("leaves the time alone when off or without a grid", () => {
    expect(snapSeconds(1.32, CLOCK, "off")).toBe(1.32);
    expect(snapSeconds(1.32, null, "1/8")).toBe(1.32);
  });

  it("goes back to where the audio was recorded when that is nearest", () => {
    expect(snapSeconds(1.33, CLOCK, "1/4", 1.34)).toBe(1.34);
  });
});

describe("the measured grid", () => {
  it("follows the tempo the downbeats measure when it agrees with the beat's BPM", () => {
    const downbeats = [250, 2254, 4258, 6262];
    expect(measuredClock(120, downbeats)?.bpm).toBeCloseTo(240_000 / 2004);
    expect(measuredClock(120, downbeats)?.origin_seconds).toBe(0.25);
  });

  it("keeps the BPM when the downbeats don't measure one bar each", () => {
    expect(measuredClock(120, [250, 4250, 8250])?.bpm).toBe(120);
    expect(measuredClock(120, null)).toEqual({ bpm: 120, origin_seconds: 0 });
    expect(measuredClock(null, [250])).toBeNull();
  });
});

describe("saving", () => {
  it("names each edit after the take", () => {
    expect(editedName("Take 3")).toBe("Take 3 (edited)");
    expect(editedName("Take 3 (edited)")).toBe("Take 3 (edited 2)");
    expect(editedName("Take 3 (edited 9)")).toBe("Take 3 (edited 10)");
    expect(editedName("x".repeat(80))).toHaveLength(80);
  });

  it("places a recorded take's edit where the original starts, nudge included", () => {
    const { metadata, nudge_ms } = savePlan(recorded, recorded.offset_ms);
    expect(nudge_ms).toBe(0);
    expect(metadata).toMatchObject({
      source: "recorded",
      role: "double",
      timing: { beat_anchor_ms: 4015, latency_ms: 60, latency_source: "calibrated" },
    });
  });

  it("starts an uploaded take's edit with the beat", () => {
    const uploaded = { ...recorded, source: "uploaded" as const, capture: null };
    expect(savePlan(uploaded, 0)).toMatchObject({
      metadata: { source: "uploaded", timing_hint: "starts_with_beat" },
      nudge_ms: 0,
    });
    expect(savePlan({ ...uploaded, beat_id: null }, 0).metadata).toMatchObject({
      timing_hint: "no_beat",
      beat_id: null,
    });
  });
});

describe("the timeline view", () => {
  it("draws bar, beat and step lines from the beat's first downbeat", () => {
    const view = { origin_seconds: 0, pixels_per_second: 100, scroll_px: 0, width_px: 100 };
    expect(gridLines(CLOCK, view, 0.25)).toEqual([
      { seconds: 0, kind: "step" },
      { seconds: 0.25, kind: "bar" },
      { seconds: 0.5, kind: "step" },
      { seconds: 0.75, kind: "beat" },
      { seconds: 1, kind: "step" },
    ]);
  });

  it("reads out places and shifts", () => {
    expect(formatPlace(2.75, CLOCK)).toBe("Bar 2, beat 2 · 00:02.7");
    expect(formatPlace(-1, CLOCK)).toBe("−00:01.0");
    expect(formatShift(0.0384)).toBe("+38 ms");
    expect(formatShift(-0.1)).toBe("−100 ms");
  });
});

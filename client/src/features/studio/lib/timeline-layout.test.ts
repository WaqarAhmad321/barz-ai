import { describe, expect, it } from "vitest";
import type { Take } from "@barz/shared";
import { clampDockHeight, pixelsPerSecond, takeLanes, timelineSeconds } from "./timeline-layout";
import { barClock } from "@/shared/studio/draft-bars";
import { lanePlayback } from "@/shared/studio/lane-playback";

const NOW = "2026-12-21T00:00:00Z";

function take(partial: Partial<Take> & Pick<Take, "id" | "role">): Take {
  return {
    song_id: "s",
    beat_id: null,
    lyric_version_id: null,
    lyric_scope: null,
    source: "recorded",
    timing_hint: null,
    take_number: 1,
    name: `Take ${partial.id}`,
    notes: "",
    is_best: false,
    status: "ready",
    failure_code: null,
    analysis_status: "pending",
    files: {
      original_id: "o",
      processing_id: null,
      sync_id: null,
      stream_id: null,
      peaks_id: `p-${partial.id}`,
    },
    duration_ms: 8000,
    original: null,
    timing: {
      beat_anchor_ms: 0,
      latency_ms: 0,
      latency_source: "none",
      nudge_ms: 0,
      start_measure: null,
    },
    offset_ms: 0,
    capture: null,
    cleaned_from: null,
    created_at: NOW,
    updated_at: NOW,
    ...partial,
  };
}

describe("scale", () => {
  it("makes a 4/4 bar at 120 BPM two seconds", () => {
    expect(pixelsPerSecond(120, 30)).toBe(15);
  });

  it("falls back to a seconds scale without a BPM", () => {
    expect(pixelsPerSecond(null, 30)).toBe(10);
  });
});

describe("takeLanes", () => {
  it("puts ready takes with peaks on their role's lane at their beat time, earliest first", () => {
    const lanes = takeLanes([
      take({ id: "3", role: "main", offset_ms: 16_000 }),
      take({ id: "1", role: "main", offset_ms: 2000 }),
      take({ id: "2", role: "adlib", offset_ms: 4500 }),
    ]);
    expect(lanes.main.map((clip) => [clip.id, clip.start_seconds])).toEqual([
      ["1", 2],
      ["3", 16],
    ]);
    expect(lanes.adlib.map((clip) => clip.id)).toEqual(["2"]);
    expect(lanes.double).toEqual([]);
  });

  it("leaves out takes still processing, failed or without peaks", () => {
    const lanes = takeLanes([
      take({ id: "1", role: "main", status: "processing" }),
      take({ id: "2", role: "main", status: "failed" }),
      take({
        id: "3",
        role: "main",
        files: {
          original_id: "o",
          processing_id: null,
          sync_id: null,
          stream_id: null,
          peaks_id: null,
        },
      }),
    ]);
    expect(lanes.main).toEqual([]);
  });

  it("starts a count-in take (negative offset) at zero", () => {
    expect(
      takeLanes([take({ id: "1", role: "double", offset_ms: -1500 })]).double[0],
    ).toMatchObject({ start_seconds: 0 });
  });
});

describe("timelineSeconds", () => {
  it("is the longest of the beat, the sections and the takes", () => {
    const lanes = takeLanes([
      take({ id: "1", role: "main", offset_ms: 50_000, duration_ms: 20_000 }),
    ]);
    const clips = Object.values(lanes).flat();
    const at120 = barClock(120, null);
    expect(timelineSeconds({ beat_seconds: 60, section_bars: 10, clock: at120, clips })).toBe(70);
    expect(timelineSeconds({ beat_seconds: 10, section_bars: 40, clock: at120, clips: [] })).toBe(
      80,
    );
    expect(timelineSeconds({ beat_seconds: 0, section_bars: 4, clock: null, clips: [] })).toBe(0);
  });

  it("ends the sections after the first downbeat's offset", () => {
    expect(
      timelineSeconds({
        beat_seconds: 10,
        section_bars: 40,
        clock: barClock(120, [500]),
        clips: [],
      }),
    ).toBe(80.5);
  });
});

describe("clampDockHeight", () => {
  it("keeps the dock between 160px and 60% of the window", () => {
    expect(clampDockHeight(100, 900)).toBe(160);
    expect(clampDockHeight(300, 900)).toBe(300);
    expect(clampDockHeight(800, 900)).toBe(540);
    expect(clampDockHeight(300, 200)).toBe(160);
  });
});

describe("lanePlayback", () => {
  const files = (id: string) => ({
    original_id: "o",
    processing_id: null,
    sync_id: `sync-${id}`,
    stream_id: null,
    peaks_id: `p-${id}`,
  });

  it("plays each lane's best take, else its newest ready one, at its beat time", () => {
    const playing = lanePlayback([
      take({ id: "1", role: "main", files: files("1"), created_at: "2026-12-01T00:00:00Z" }),
      take({ id: "2", role: "main", files: files("2"), created_at: "2026-12-02T00:00:00Z" }),
      take({ id: "3", role: "double", files: files("3"), offset_ms: -250, is_best: true }),
      take({ id: "4", role: "double", files: files("4"), created_at: "2026-12-30T00:00:00Z" }),
    ]);
    expect(playing).toEqual([
      { take_id: "2", role: "main", file_id: "sync-2", offset_seconds: 0 },
      { take_id: "3", role: "double", file_id: "sync-3", offset_seconds: -0.25 },
    ]);
  });

  it("skips takes that are not ready or have no sync copy yet", () => {
    expect(
      lanePlayback([
        take({ id: "1", role: "main", status: "processing", files: files("1") }),
        take({ id: "2", role: "adlib" }),
      ]),
    ).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import type { StemSplit, Take } from "@barz/shared";
import { splitLayout } from "./split-layout";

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

function split(partial: Partial<StemSplit>): StemSplit {
  const stem = (name: string) => ({
    file_id: `f-${name}`,
    peaks_file_id: `p-${name}`,
    duration_ms: 6000,
  });
  return {
    id: "sp",
    title: "Naukri",
    status: "ready",
    failure_code: null,
    source: { kind: "upload", file_id: "src", take_id: null, song_id: null },
    duration_ms: 6000,
    stems: {
      vocals: stem("vocals"),
      drums: stem("drums"),
      bass: stem("bass"),
      other: stem("other"),
    },
    flow: null,
    beat_id: null,
    cleaned_take_id: null,
    rights_note: "",
    created_at: NOW,
    updated_at: NOW,
    ...partial,
  };
}

describe("splitLayout", () => {
  it("lays an upload's four stems from 0 s and quiets the beat and the take lanes", () => {
    const layout = splitLayout(split({}), "s", []);
    expect(layout?.stems.map((stem) => [stem.lane, stem.start_seconds, stem.peaks_id])).toEqual([
      ["stem-vocals", 0, "p-vocals"],
      ["stem-drums", 0, "p-drums"],
      ["stem-bass", 0, "p-bass"],
      ["stem-other", 0, "p-other"],
    ]);
    expect(layout?.quiet_lanes).toEqual(["beat", "main", "double", "adlib"]);
  });

  it("puts a split of this song's take where the take sits and quiets only its lane", () => {
    const source = { kind: "take" as const, file_id: "o", take_id: "t1", song_id: "s" };
    const takes = [take({ id: "t1", role: "double", offset_ms: 4500 })];
    const layout = splitLayout(split({ source }), "s", takes);
    expect(layout?.stems[0]?.start_seconds).toBe(4.5);
    expect(layout?.quiet_lanes).toEqual(["double"]);
  });

  it("treats another song's take like an upload", () => {
    const source = { kind: "take" as const, file_id: "o", take_id: "t1", song_id: "other" };
    const layout = splitLayout(split({ source }), "s", [take({ id: "t1", role: "main" })]);
    expect(layout?.stems[0]?.start_seconds).toBe(0);
    expect(layout?.quiet_lanes).toContain("beat");
  });

  it("has nothing to lay out before the split is ready", () => {
    expect(splitLayout(split({ status: "running", stems: null }), "s", [])).toBeNull();
  });
});

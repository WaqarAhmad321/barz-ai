import { describe, expect, it } from "vitest";
import type { FlowStudy, StemSplit } from "@barz/shared";
import { ApiError } from "@/shared/api/api-error";
import {
  JobFailedError,
  contextLine,
  deleteErrorMessage,
  errorMessage,
  failureMessage,
  fileProblem,
  flowLines,
  requestMessage,
  splitStage,
  stemsHeading,
} from "./stems";

const NOW = "2026-12-21T10:00:00Z";
const NOW_MS = Date.parse(NOW);

function split(partial: Partial<StemSplit>): StemSplit {
  return {
    id: "sp",
    title: "Naukri",
    status: "ready",
    failure_code: null,
    source: { kind: "upload", file_id: "src", take_id: null, song_id: null },
    duration_ms: 6000,
    stems: null,
    flow: null,
    beat_id: null,
    cleaned_take_id: null,
    rights_note: "",
    created_at: NOW,
    updated_at: NOW,
    ...partial,
  };
}

const stem = { file_id: "f", peaks_file_id: "p", duration_ms: 6000 };
const stems = { vocals: stem, drums: stem, bass: stem, other: stem };

describe("splitStage", () => {
  it("waits, then separates, then studies the flow once the stems are stored", () => {
    expect(splitStage(split({ status: "queued" }))).toBe("queued");
    expect(splitStage(split({ status: "running" }))).toBe("separating");
    expect(splitStage(split({ status: "running", stems }))).toBe("flow");
  });
});

describe("flowLines", () => {
  const flow: FlowStudy = {
    status: "ready",
    tempo_source: "drums",
    bpm: 92.04,
    syllable_count: 61,
    syllables_per_beat: 2.46,
    pocket_ms: -12,
    tightness_ms: 18,
  };

  it("says each number in plain words", () => {
    expect(flowLines(flow)).toEqual([
      { label: "Tempo", value: "92.0 BPM, from the drums" },
      { label: "Density", value: "2.5 syllables a beat (61 in all)" },
      { label: "Pocket", value: "12 ms ahead of the beat" },
      { label: "Tightness", value: "syllables land within 18 ms of that pocket" },
    ]);
  });

  it("says behind for a laid-back pocket and names a vocal tempo", () => {
    const lines = flowLines({ ...flow, pocket_ms: 20, tempo_source: "vocals" });
    expect(lines?.[0]?.value).toBe("92.0 BPM, from the vocal (no drums to follow)");
    expect(lines?.[2]?.value).toBe("20 ms behind the beat");
    expect(flowLines({ ...flow, pocket_ms: 0 })?.[2]?.value).toBe("right on the grid");
  });

  it("has nothing to show for a failed or missing study", () => {
    expect(flowLines(null)).toBeNull();
    expect(flowLines({ ...flow, status: "failed" })).toBeNull();
  });
});

describe("messages", () => {
  it("puts the stems problem codes in plain words", () => {
    expect(requestMessage("stems_unavailable")).toMatch(/switched off/);
    expect(requestMessage("audio_too_long")).toMatch(/6 minutes/);
    expect(requestMessage("split_in_progress")).toMatch(/already running/);
    expect(requestMessage("split_limit_reached")).toMatch(/50 splits/);
    expect(requestMessage("something_else")).toBeNull();
    expect(requestMessage(undefined)).toBeNull();
  });

  it("reads the code off a failed request, and a 503 stems_unavailable isn't a generic error", () => {
    const unavailable = new ApiError({
      kind: "http",
      status: 503,
      title: "Unavailable",
      detail: "Stem splitting is turned off.",
      code: "stems_unavailable",
    });
    expect(errorMessage(unavailable)).toMatch(/switched off/);
    const other = new ApiError({
      kind: "http",
      status: 409,
      title: "Conflict",
      detail: "Something specific.",
      code: "other_code",
    });
    expect(errorMessage(other)).toBe("Something went wrong on our side. Try again.");
  });

  it("says a running split can't be deleted yet", () => {
    const running = new ApiError({
      kind: "http",
      status: 409,
      title: "Conflict",
      detail: "The split is still running.",
      code: "split_in_progress",
    });
    expect(deleteErrorMessage(running)).toMatch(/still running/);
    expect(errorMessage(running)).toMatch(/already running/);
  });

  it("names a failed job's code in plain words", () => {
    expect(errorMessage(new JobFailedError("duplicate_beat"))).toMatch(/already in your beat/);
    expect(errorMessage(new JobFailedError("job_timeout"))).toMatch(/didn't finish/);
  });

  it("explains every failed split, an unknown failure as a plain retry", () => {
    expect(failureMessage("too_long")).toMatch(/longer than 6 minutes/);
    expect(failureMessage(null)).toMatch(/didn't finish/);
  });

  it("refuses a file by type or size before it uploads", () => {
    expect(fileProblem({ name: "song.mp3", size: 1000 })).toBeNull();
    expect(fileProblem({ name: "SONG.WAV", size: 1000 })).toBeNull();
    expect(fileProblem({ name: "notes.txt", size: 10 })).toMatch(/can't be split/);
    expect(fileProblem({ name: "big.wav", size: 121 * 1024 * 1024 })).toMatch(/120 MB/);
  });
});

describe("page words", () => {
  it("counts splits and the running one in the context line", () => {
    const older = split({ created_at: "2026-12-21T09:56:00Z", status: "running" });
    expect(contextLine([older, split({})], NOW_MS)).toBe("2 splits · newest 4 min ago · 1 running");
    expect(contextLine([], NOW_MS)).toBe("Optional · split a song or one of your takes");
  });

  it("heads the page by what is happening", () => {
    expect(stemsHeading({ working: true, open: true })).toBe("Stems ban rahe hain.");
    expect(stemsHeading({ working: false, open: true })).toBe("Har awaaz alag suno.");
    expect(stemsHeading({ working: false, open: false })).toBe("Gaana chaar hisson mein todo.");
  });
});

import { describe, expect, it } from "vitest";
import type { Render } from "@barz/shared";
import {
  currentMaster,
  exportFileName,
  exportReady,
  latestFullMix,
  masterInFlight,
  masterLoudnessWords,
  releaseContextLine,
  summaryRows,
  summaryText,
} from "./release";

type Fixture = Pick<
  Render,
  "id" | "kind" | "status" | "variant" | "range" | "solo" | "format" | "target" | "settings_changed"
>;

function render(patch: Partial<Fixture>): Fixture {
  return {
    id: "r",
    kind: "master",
    status: "ready",
    variant: "processed",
    range: null,
    solo: [],
    format: "wav24",
    target: "streaming",
    settings_changed: false,
    ...patch,
  };
}

const RESULT = {
  target_lufs: -14,
  ceiling_dbtp: -1,
  true_peak_dbtp: -1.24,
  achieved_lufs: -14.12,
  target_reached: true,
  gain_db: 6,
  limiter_peak_reduction_db: 2,
  clipper_db: 0,
  passes: 1,
};

describe("picking renders", () => {
  it("takes the newest ready full processed mix, never a preview or a bypass", () => {
    const preview = render({ id: "p", kind: "mix", range: { start_ms: 0, end_ms: 20_000 } });
    const bypass = render({ id: "b", kind: "mix", variant: "bypass" });
    const soloed = render({ id: "s", kind: "mix", solo: ["t1"] });
    const running = render({ id: "q", kind: "mix", status: "running" });
    const full = render({ id: "f", kind: "mix" });
    expect(latestFullMix([preview, bypass, soloed, running, full])?.id).toBe("f");
    expect(latestFullMix([preview])).toBeNull();
  });

  it("hears a ready master and sees one still rendering per format", () => {
    const running = render({ id: "new", status: "running" });
    const ready = render({ id: "old" });
    expect(currentMaster([running, ready], "streaming")?.id).toBe("old");
    expect(masterInFlight([running, ready], "wav24")?.id).toBe("new");
    expect(masterInFlight([ready], "wav24")).toBeNull();
    expect(masterInFlight([running], "mp3_320")).toBeNull();
  });

  it("hears the master for the chosen target, not the newest one", () => {
    const loud = render({ id: "loud", target: "loud", settings_changed: true });
    const streaming = render({ id: "streaming" });
    expect(currentMaster([loud, streaming], "streaming")?.id).toBe("streaming");
    expect(exportReady([loud, streaming], "wav24")?.id).toBe("streaming");

    // After the mix itself changed no master is current: the target still decides.
    const older = render({ id: "older", settings_changed: true });
    expect(currentMaster([loud, older], "streaming")?.id).toBe("older");
    expect(currentMaster([loud, older], "club")?.id).toBe("loud");
    expect(currentMaster([], "club")).toBeNull();
  });

  it("offers a download only for a ready master that still matches the settings", () => {
    const mp3 = render({ id: "mp3", format: "mp3_320" });
    const stale = render({ id: "wav", settings_changed: true });
    expect(exportReady([mp3, stale], "mp3_320")?.id).toBe("mp3");
    expect(exportReady([mp3, stale], "wav24")).toBeNull();
  });

  it("names the file after the song", () => {
    expect(exportFileName("Naukri", "wav24")).toBe("Naukri (Master).wav");
    expect(exportFileName("Naukri", "mp3_320")).toBe("Naukri (Master).mp3");
  });
});

describe("masterLoudnessWords", () => {
  it("says a master within half a LU is on target, under the ceiling", () => {
    const words = masterLoudnessWords(RESULT);
    expect(words.loudness).toBe("−14.1 LUFS");
    expect(words.verdict).toBe("On target: −14.1 LUFS against −14.0 LUFS.");
    expect(words.peak).toMatch(/^Peaks at −1\.2 dBTP, under the −1\.0 dBTP ceiling/u);
    expect(words.ok).toBe(true);
  });

  it("explains a master the limiter held back", () => {
    const words = masterLoudnessWords({ ...RESULT, achieved_lufs: -10.4, target_lufs: -9 });
    expect(words.verdict).toMatch(/^1\.4 LU quieter than the −9\.0 LUFS target/u);
    expect(words.ok).toBe(false);
  });

  it("says when the peak is over the ceiling or the master is silent", () => {
    expect(masterLoudnessWords({ ...RESULT, true_peak_dbtp: -0.5 }).peak).toMatch(/over the/u);
    const silent = masterLoudnessWords({ ...RESULT, achieved_lufs: null, true_peak_dbtp: null });
    expect(silent.loudness).toBe("Silent");
    expect(silent.ok).toBe(false);
  });
});

describe("releaseContextLine", () => {
  it("says how far the song is", () => {
    expect(releaseContextLine({ lastMix: null, master: null, finished: false })).toBe(
      "Not mixed yet · not mastered yet",
    );
    expect(
      releaseContextLine({
        lastMix: { measurements: null },
        master: { target: "club" },
        finished: true,
      }),
    ).toBe("Mixed · mastered for Club · finished");
  });
});

describe("the summary card", () => {
  it("lists what the song has and leaves out what it doesn't", () => {
    const facts = {
      title: "Naukri",
      artist: "Waqar",
      bpm: 88.2,
      key: "F minor",
      length: "3:12",
      lufs: -14.12,
    };
    expect(summaryRows(facts)).toEqual([
      ["Artist", "Waqar"],
      ["BPM", "88"],
      ["Key", "F minor"],
      ["Length", "3:12"],
      ["Loudness", "−14.1 LUFS"],
    ]);
    expect(summaryText(facts)).toBe("Naukri · Waqar · 88 BPM · F minor · 3:12 · −14.1 LUFS");
    expect(
      summaryText({ ...facts, artist: null, bpm: null, key: null, length: null, lufs: null }),
    ).toBe("Naukri");
  });
});

import { describe, expect, it } from "vitest";
import { levelMatchGainDb, levelMatchText, playedLoudness } from "./level-match";
import { faderText } from "./fader";
import { renderStageText } from "./render-status";

describe("level match", () => {
  it("turns the louder side down by the loudness difference", () => {
    const match = levelMatchGainDb({ lufs: -18 }, { lufs: -14.8 });
    expect(match).toEqual({ a_db: 0, b_db: -3.2, matched: true });
    expect(levelMatchText(match, { a: "Before", b: "After" })).toBe(
      "Level matched: -3.2 dB on After",
    );
  });

  it("counts the playback gain baked into a listen copy", () => {
    expect(playedLoudness({ measurements: null, playback_gain_db: -2 }).lufs).toBeNull();
    const loudness = playedLoudness({
      measurements: {
        integrated_lufs: -12,
        short_term_max_lufs: null,
        lra_lu: null,
        true_peak_dbtp: null,
        sample_peak_dbfs: null,
        plr_db: null,
        correlation: null,
        silent: false,
      },
      playback_gain_db: -3,
    });
    expect(loudness.lufs).toBe(-15);
  });

  it("leaves a silent side unmatched and says so", () => {
    const match = levelMatchGainDb({ lufs: null }, { lufs: -14 });
    expect(match).toEqual({ a_db: 0, b_db: 0, matched: false });
    expect(levelMatchText(match, { a: "A", b: "B" })).toBe("Silent: not level matched");
  });
});

describe("render stage text", () => {
  it("counts stems as it cleans them", () => {
    expect(
      renderStageText({
        status: "running",
        stage: "stems",
        stems_done: 1,
        stems_total: 5,
        kind: "mix",
      }),
    ).toBe("Cleaning vocals 2 of 5");
    expect(
      renderStageText({
        status: "running",
        stage: "encode",
        stems_done: null,
        stems_total: null,
        kind: "master",
      }),
    ).toBe("Encoding MP3");
  });
});

describe("fader text", () => {
  it("shows the auto gain and the trim", () => {
    expect(faderText({ auto_level: true, auto_gain_db: -7.3, gain_trim_db: 1 })).toBe(
      "Auto -7.3 dB · Trim +1.0 dB",
    );
    expect(faderText({ auto_level: true, auto_gain_db: null, gain_trim_db: 0 })).toBe(
      "Auto (after first mix) · Trim 0.0 dB",
    );
    expect(faderText({ auto_level: false, auto_gain_db: -7.3, gain_trim_db: -2 })).toBe(
      "Gain -2.0 dB",
    );
  });
});

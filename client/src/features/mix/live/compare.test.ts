import { describe, expect, it } from "vitest";
import { mixFixture, mixTrackFixture } from "../../../../test/mix-sample";
import { matchText, skippedLive } from "../lib/live-text";
import { matchGainDb, powerSumDb } from "./compare";
import { browserMakeupDb } from "./dsp-math";
import { liveTrackParams } from "./live-params";

const settings = { loudnessDb: new Map(), bpm: 90, solo: new Set<string>(), master: true };

describe("matchGainDb", () => {
  it("turns a louder original down to the mix", () => {
    expect(matchGainDb({ originalDb: -9, mixedDb: -15, peak: 1 })).toEqual({
      db: -6,
      capped: false,
    });
  });

  it("lifts a quiet original only as far as its peaks allow", () => {
    expect(matchGainDb({ originalDb: -30, mixedDb: -15, peak: 0.1 }).db).toBe(15);
    const loudPeaks = matchGainDb({ originalDb: -30, mixedDb: -15, peak: 1 });
    expect(loudPeaks).toEqual({ db: -1, capped: true });
  });

  it("leaves silence alone", () => {
    expect(matchGainDb({ originalDb: null, mixedDb: -15, peak: 0 }).db).toBe(0);
    expect(powerSumDb([null, null])).toBeNull();
    expect(powerSumDb([-20, -20])).toBeCloseTo(-17, 1);
  });
});

describe("live sound of an unsaved edit", () => {
  it("hears an override and a bypass before the server's plan has them", () => {
    const track = mixTrackFixture({
      overrides: { compressor: { peak_threshold_db: -30 } },
      bypass: { eq_tone: true },
    });
    const params = liveTrackParams(track, settings);
    expect(params.compressor.peak.thresholdDb).toBe(-30);
    expect(params.eqTone.active).toBe(false);
  });
});

describe("a track no render has measured yet", () => {
  it("sits at a typical auto gain, then at the measured one", () => {
    expect(liveTrackParams(mixTrackFixture({ gain_trim_db: 2 }), settings).faderDb).toBe(2);
    expect(liveTrackParams(mixTrackFixture({ auto_gain_db: -9 }), settings).faderDb).toBe(-9);
    expect(liveTrackParams(mixTrackFixture({ auto_level: false }), settings).faderDb).toBe(0);
  });
});

describe("browserMakeupDb", () => {
  it("is what the browser's compressor adds by itself: 0.6 of its cut at full scale", () => {
    expect(browserMakeupDb(-20, 2, 0)).toBeCloseTo(6);
    expect(browserMakeupDb(0, 4, 0)).toBeCloseTo(0);
    expect(browserMakeupDb(-20, 2, 6)).toBeLessThan(6);
  });
});

describe("what the player says", () => {
  it("names the effects that are on but only the render applies", () => {
    const track = mixTrackFixture({ bypass: { plosive: true, rider: true, multiband: true } });
    expect(skippedLive(mixFixture({ tracks: [track] }))).toContain("Noise reduction");
    expect(skippedLive(mixFixture({ tracks: [track] }))).not.toContain("Plosive control");
  });

  it("says how the original was matched, and when it can't get there", () => {
    const base = {
      side: "original",
      matchLoudness: true,
      matchDb: -6.3,
      matchCapped: false,
    } as const;
    expect(matchText(base)).toBe("Level matched: −6.3 dB on Original");
    expect(matchText({ ...base, matchCapped: true })).toMatch(/without clipping/u);
    expect(matchText({ ...base, matchLoudness: false })).toMatch(/^Unmatched/u);
  });
});

import { describe, expect, it } from "vitest";
import {
  dbToGain,
  HEADPHONE_OFF_DB,
  headphoneDb,
  headphoneText,
  reverbImpulse,
} from "./headphone-mix";
import { loadProSettings, saveProSettings } from "./pro-settings";

describe("headphone levels", () => {
  it("turns dB into gain, with the lowest step fully off", () => {
    expect(dbToGain(headphoneDb(0))).toBe(1);
    expect(dbToGain(headphoneDb(-6))).toBeCloseTo(0.501, 3);
    expect(dbToGain(headphoneDb(HEADPHONE_OFF_DB))).toBe(0);
  });

  it("says the level", () => {
    expect(headphoneText(3)).toBe("+3 dB");
    expect(headphoneText(-3)).toBe("−3 dB");
    expect(headphoneText(HEADPHONE_OFF_DB)).toBe("Off");
  });

  it("makes a room that dies away and differs between the ears", () => {
    const [left, right] = reverbImpulse(8000, 1);
    const peak = (part: Float32Array) =>
      part.reduce((top, value) => Math.max(top, Math.abs(value)), 0);
    expect(left).toHaveLength(8000);
    expect(peak(left.subarray(0, 800))).toBeGreaterThan(0.5);
    expect(peak(left.subarray(7200))).toBeLessThan(0.01);
    expect(left[10]).not.toBe(right[10]);
  });
});

describe("pro settings", () => {
  it("starts closed and level, and comes back as it was left", () => {
    localStorage.clear();
    const fresh = loadProSettings();
    expect(fresh).toMatchObject({ open: false, headphones: { beat_db: 0, voice_db: 0 } });
    saveProSettings({ ...fresh, open: true, punch: { from: 5, to: 8, pre_roll: 2 } });
    expect(loadProSettings()).toMatchObject({ open: true, punch: { from: 5, to: 8, pre_roll: 2 } });
  });

  it("falls back for a part it can't read and keeps the rest", () => {
    localStorage.setItem("barz:record-pro", '{"open":true,"punch":{"from":-2}}');
    expect(loadProSettings()).toMatchObject({ open: true, punch: { from: 1, to: 4 } });
    localStorage.setItem("barz:record-pro", "not json");
    expect(loadProSettings().open).toBe(false);
  });
});

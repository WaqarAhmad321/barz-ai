import { describe, expect, it } from "vitest";
import { EMPTY_LANE_MIX, toggleMute, toggleSolo } from "@/shared/studio/lane-mix";
import { mixFixture, mixTrackFixture } from "../../../../test/mix-sample";
import {
  chainChips,
  consoleStrips,
  laneTrims,
  monitoredMix,
  previewSolo,
  runsRenderMix,
} from "./console-strips";

const main = mixTrackFixture({ id: "t-main", role: "main", gain_trim_db: -2 });
const double = mixTrackFixture({ id: "t-double", role: "double", gain_trim_db: -6 });
const adlib = mixTrackFixture({ id: "t-adlib", role: "adlib" });

describe("consoleStrips", () => {
  it("lists the beat, the vocal tracks by role, then the open stems", () => {
    const mix = mixFixture({ beat_id: "b1", tracks: [adlib, double, main] });
    const strips = consoleStrips(mix, ["drums", "vocals"]);
    expect(strips.map((strip) => strip.label)).toEqual([
      "Beat",
      "Main",
      "Double",
      "Ad-lib",
      "Vocals",
      "Drums",
    ]);
    expect(strips.map((strip) => strip.lane)).toEqual([
      "beat",
      "main",
      "double",
      "adlib",
      "stem-vocals",
      "stem-drums",
    ]);
  });

  it("numbers two tracks of one role and leaves out a missing beat", () => {
    const second = mixTrackFixture({ id: "t-main-2", role: "main" });
    const strips = consoleStrips(mixFixture({ beat_id: null, tracks: [main, second] }), []);
    expect(strips.map((strip) => strip.label)).toEqual(["Main 1", "Main 2"]);
  });
});

describe("laneTrims", () => {
  it("takes the beat's trim and the first track of each role", () => {
    const mix = mixFixture({
      tracks: [main, mixTrackFixture({ id: "t-main-2", role: "main", gain_trim_db: 4 }), double],
    });
    expect(laneTrims(mix)).toEqual({ beat: mix.beat.gain_trim_db, main: -2, double: -6 });
  });
});

describe("monitoredMix", () => {
  it("silences what the lanes silence and keeps the mix's own mutes", () => {
    const mix = mixFixture({ tracks: [main, { ...double, mute: true }, adlib] });
    const lanes = toggleSolo(toggleMute(EMPTY_LANE_MIX, "adlib"), "main");
    const heard = monitoredMix(mix, lanes);
    expect(heard.tracks.map((track) => track.mute)).toEqual([false, true, true]);
    expect(heard.beat.mute).toBe(true);
  });

  it("changes nothing with no mute or solo", () => {
    const mix = mixFixture({ tracks: [main] });
    expect(monitoredMix(mix, EMPTY_LANE_MIX).tracks[0]?.mute).toBe(false);
  });
});

describe("previewSolo", () => {
  it("renders the tracks on soloed lanes and the beat when it is soloed", () => {
    const mix = mixFixture({ tracks: [main, double] });
    expect(previewSolo(mix, toggleSolo(EMPTY_LANE_MIX, "double"))).toEqual(["t-double"]);
    expect(previewSolo(mix, toggleSolo(EMPTY_LANE_MIX, "beat"))).toEqual(["beat"]);
    expect(previewSolo(mix, EMPTY_LANE_MIX)).toEqual([]);
  });
});

describe("chainChips", () => {
  it("shows the stages that are on, in chain order, and counts the rest", () => {
    const all = chainChips(main, 99);
    expect(all.more).toBe(0);
    expect(all.shown.some((entry) => entry.toggle === "locked")).toBe(false);
    expect(all.shown.map((entry) => entry.id)).not.toContain("input");
    const few = chainChips(main, 2);
    expect(few.shown).toEqual(all.shown.slice(0, 2));
    expect(few.more).toBe(all.shown.length - 2);
  });

  it("drops a bypassed stage", () => {
    const first = chainChips(main, 1).shown[0];
    if (first === undefined) throw new Error("no stage on");
    const bypassed = mixTrackFixture({ bypass: { [first.id]: true } });
    expect(chainChips(bypassed, 99).shown.map((entry) => entry.id)).not.toContain(first.id);
  });
});

describe("runsRenderMix", () => {
  it("takes the Next button's Render the mix row only", () => {
    expect(runsRenderMix("5b")).toBe(true);
    expect(runsRenderMix("6b")).toBe(false);
    expect(runsRenderMix("5")).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import {
  EMPTY_LANE_MIX,
  dropLanes,
  laneAudible,
  laneGain,
  laneVolume,
  muteLanes,
  setLaneVolume,
  stemLaneId,
  toggleMute,
  toggleSolo,
  unmuteLanes,
} from "./lane-mix";

describe("lane mix", () => {
  it("plays every lane until something is muted or soloed", () => {
    expect(laneAudible(EMPTY_LANE_MIX, "beat")).toBe(true);
    expect(laneAudible(EMPTY_LANE_MIX, "adlib")).toBe(true);
  });

  it("silences a muted lane and brings it back on a second press", () => {
    const muted = toggleMute(EMPTY_LANE_MIX, "main");
    expect(laneAudible(muted, "main")).toBe(false);
    expect(laneAudible(muted, "beat")).toBe(true);
    expect(laneAudible(toggleMute(muted, "main"), "main")).toBe(true);
  });

  it("plays only soloed lanes while any lane is soloed", () => {
    const soloed = toggleSolo(toggleSolo(EMPTY_LANE_MIX, "main"), "beat");
    expect(laneAudible(soloed, "main")).toBe(true);
    expect(laneAudible(soloed, "beat")).toBe(true);
    expect(laneAudible(soloed, "double")).toBe(false);
  });

  it("lets mute win over solo on the same lane", () => {
    const both = toggleMute(toggleSolo(EMPTY_LANE_MIX, "main"), "main");
    expect(laneAudible(both, "main")).toBe(false);
    expect(laneAudible(both, "beat")).toBe(false);
  });
});

describe("stem lanes in the lane mix", () => {
  const vocals = stemLaneId("vocals");

  it("names a stem's lane after the stem", () => {
    expect(vocals).toBe("stem-vocals");
  });

  it("solos a stem against the song's other lanes", () => {
    const soloed = toggleSolo(EMPTY_LANE_MIX, vocals);
    expect(laneAudible(soloed, vocals)).toBe(true);
    expect(laneAudible(soloed, "beat")).toBe(false);
    expect(laneAudible(soloed, stemLaneId("drums"))).toBe(false);
  });

  it("mutes and unmutes a set of lanes without touching the others", () => {
    const muted = muteLanes(toggleMute(EMPTY_LANE_MIX, "main"), ["beat", "main"]);
    expect(muted.muted).toEqual(["main", "beat"]);
    expect(unmuteLanes(muted, ["beat"]).muted).toEqual(["main"]);
  });

  it("drops a closed split's lanes with their mute, solo and volume", () => {
    const mix = setLaneVolume(toggleSolo(toggleMute(EMPTY_LANE_MIX, vocals), vocals), vocals, 0.5);
    const dropped = dropLanes(toggleMute(mix, "beat"), [vocals]);
    expect(dropped).toEqual({ muted: ["beat"], soloed: [], volumes: {} });
  });

  it("keeps a lane's volume between silence and 150%, full by default", () => {
    expect(laneVolume(EMPTY_LANE_MIX, vocals)).toBe(1);
    expect(laneVolume(setLaneVolume(EMPTY_LANE_MIX, vocals, 0.4), vocals)).toBe(0.4);
    expect(laneVolume(setLaneVolume(EMPTY_LANE_MIX, vocals, 3), vocals)).toBe(1.5);
    expect(laneVolume(setLaneVolume(EMPTY_LANE_MIX, vocals, -1), vocals)).toBe(0);
  });
});

describe("laneGain", () => {
  it("is the lane's volume without trims", () => {
    expect(laneGain(setLaneVolume(EMPTY_LANE_MIX, "beat", 0.5), null, "beat")).toBe(0.5);
  });

  it("multiplies the volume by the trim's gain", () => {
    expect(laneGain(EMPTY_LANE_MIX, { main: -6 }, "main")).toBeCloseTo(0.501, 3);
    expect(laneGain(EMPTY_LANE_MIX, { main: -6 }, "double")).toBe(1);
  });
});

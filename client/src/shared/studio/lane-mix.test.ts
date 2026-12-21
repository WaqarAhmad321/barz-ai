import { describe, expect, it } from "vitest";
import { EMPTY_LANE_MIX, laneAudible, toggleMute, toggleSolo } from "./lane-mix";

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

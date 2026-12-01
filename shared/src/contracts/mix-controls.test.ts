import { describe, expect, it } from "vitest";
import { controlPatch } from "./mix-controls.js";

const TRACK = "65f1c0ffee0123456789abcd";

describe("feedback controls", () => {
  it("turns a track control into its track patch", () => {
    expect(controlPatch(`tracks.${TRACK}.macros.de_ess`, 70, [TRACK])).toEqual({
      scope: "track",
      track_id: TRACK,
      patch: { macros: { de_ess: 70 } },
    });
    expect(controlPatch(`tracks.${TRACK}.overrides.de_ess.depth_db`, 8, [TRACK])).toEqual({
      scope: "track",
      track_id: TRACK,
      patch: { overrides: { de_ess: { depth_db: 8 } } },
    });
    expect(controlPatch(`tracks.${TRACK}.mute`, true, [TRACK])?.patch).toEqual({ mute: true });
  });

  it("turns a mix control into its mix patch", () => {
    expect(controlPatch("beat.duck.depth_db", 4, [])).toEqual({
      scope: "mix",
      patch: { beat: { duck: { depth_db: 4 } } },
    });
    expect(controlPatch("master.target", "loud", [])).toEqual({
      scope: "mix",
      patch: { master: { target: "loud" } },
    });
  });

  it("refuses unknown paths, unknown tracks and out-of-range values", () => {
    expect(controlPatch(`tracks.${TRACK}.macros.de_ess`, 150, [TRACK])).toBeNull();
    expect(controlPatch(`tracks.${TRACK}.macros.de_ess`, 55.5, [TRACK])).toBeNull();
    expect(controlPatch(`tracks.other.macros.de_ess`, 50, [TRACK])).toBeNull();
    expect(controlPatch(`tracks.${TRACK}.overrides.de_ess.unknown`, 1, [TRACK])).toBeNull();
    expect(controlPatch("master.lufs", -30, [])).toBeNull();
    expect(controlPatch("master.target", "huge", [])).toBeNull();
    expect(controlPatch("style", "trap", [])).toBeNull();
  });
});

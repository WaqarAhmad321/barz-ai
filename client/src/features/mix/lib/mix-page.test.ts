import { describe, expect, it } from "vitest";
import { mixContextLine, mixLoudnessText } from "./mix-page";

const measured = (integrated_lufs: number | null) => ({
  measurements: { integrated_lufs },
});

describe("mix page text", () => {
  it("says what the mix is and whether it has rendered", () => {
    expect(mixContextLine({ tracks: 1, style: "Trap", lastMix: null })).toBe(
      "1 vocal track · Trap · not rendered yet",
    );
    expect(mixContextLine({ tracks: 3, style: "Clean", lastMix: measured(-14.24) })).toBe(
      "3 vocal tracks · Clean · mixed at −14.2 LUFS",
    );
  });

  it("reads the last mix's loudness", () => {
    expect(mixLoudnessText(null)).toBe("Not rendered yet");
    expect(mixLoudnessText(measured(-9))).toBe("Mix −9.0 LUFS");
  });
});

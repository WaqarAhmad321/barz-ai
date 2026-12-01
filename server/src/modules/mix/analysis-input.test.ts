import { describe, expect, it } from "vitest";
import { takeAnalysisFixture } from "../../../test/support/take-analysis.js";
import { dspAnalysisInput, THIRD_OCTAVE_HZ } from "./analysis-input.js";

describe("auto engineer input", () => {
  it("names each spectrum band by its centre and keeps the measurements", () => {
    const base = takeAnalysisFixture();
    const input = dspAnalysisInput({
      ...base,
      quality: {
        ...base.quality,
        hum: { ...base.quality.hum, freq_hz: 50, level_dbfs: -62 },
        crest_factor_db: 130,
      },
      breaths: [{ start_ms: 100, end_ms: 400, level_db: -40 }],
    });
    expect(THIRD_OCTAVE_HZ).toHaveLength(31);
    expect(input.spectrum_third_octave_db[17]).toEqual({ hz: 1000, db: -20 });
    expect(input.hum).toEqual({ fundamental_hz: 50, level_dbfs: -62 });
    expect(input.sibilance).toEqual({ ratio_p95_db: 4, peak_hz: 7000 });
    expect(input.crest_factor_db).toBe(100);
    expect(input.breaths).toEqual([{ start_ms: 100, end_ms: 400 }]);
    expect(input.plosives).toEqual({ per_minute: 2 });
  });

  it("leaves out hum and sibilance that weren't measured", () => {
    const base = takeAnalysisFixture();
    const input = dspAnalysisInput({
      ...base,
      quality: {
        ...base.quality,
        sibilance: { ...base.quality.sibilance, ratio_p95_db: null },
      },
    });
    expect(input.hum).toBeNull();
    expect(input.sibilance).toBeNull();
  });
});

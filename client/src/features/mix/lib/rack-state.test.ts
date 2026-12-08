import { describe, expect, it } from "vitest";
import { mixTrackFixture } from "../../../../test/mix-sample";
import {
  bells,
  bellsSource,
  formatParam,
  overridePatch,
  paramSource,
  paramValue,
  stageIsOn,
  togglePatch,
} from "./rack-state";
import { VOCAL_CHAIN } from "./stage-registry";

function entry(id: string) {
  const found = VOCAL_CHAIN.find((stage) => stage.id === id);
  if (found === undefined) throw new Error(id);
  return found;
}

function spec(stage: string, key: string) {
  const found = entry(stage).params.find((param) => param.key === key);
  if (found === undefined) throw new Error(key);
  return found;
}

describe("rack state", () => {
  it("shows an override over the resolved plan", () => {
    const track = mixTrackFixture({ overrides: { compressor: { peak_threshold_db: -10 } } });
    expect(paramValue(track, "compressor", "peak_threshold_db")).toBe(-10);
    expect(paramValue(track, "compressor", "peak_ratio")).toBe(4);
  });

  it("marks who set a value: override, then macro, then auto", () => {
    const threshold = spec("compressor", "peak_threshold_db");
    const auto = mixTrackFixture({
      auto: {
        analysis_id: null,
        analyzer_version: null,
        status: "ready",
        actions: [{ code: "dynamics", measured: 14, unit: "dB", setting: "peak threshold" }],
      },
    });
    expect(paramSource(auto, "compressor", threshold)).toBe("auto");
    const macro = { ...auto, macros: { ...auto.macros, punch: 70 } };
    expect(paramSource(macro, "compressor", threshold)).toBe("macro");
    const override = { ...macro, overrides: { compressor: { peak_threshold_db: -12 } } };
    expect(paramSource(override, "compressor", threshold)).toBe("override");
    expect(paramSource(mixTrackFixture(), "compressor", threshold)).toBeNull();
  });

  it("reads on and off from the bypass, an enabled override and the plan", () => {
    const track = mixTrackFixture();
    expect(stageIsOn(track, entry("de_ess"))).toBe(true);
    expect(stageIsOn(track, entry("gate"))).toBe(false);
    expect(stageIsOn({ ...track, bypass: { de_ess: true } }, entry("de_ess"))).toBe(false);
    expect(stageIsOn({ ...track, overrides: { gate: { enabled: true } } }, entry("gate"))).toBe(
      true,
    );
    expect(stageIsOn({ ...track, bypass: {} }, entry("output"))).toBe(true);
  });

  it("switches a stage off with the bypass and on with its enabled flag", () => {
    expect(togglePatch(entry("de_ess"), false)).toEqual({ bypass: { de_ess: true } });
    expect(togglePatch(entry("gate"), true)).toEqual({
      bypass: { gate: false },
      overrides: { gate: { enabled: true } },
    });
    expect(togglePatch(entry("input"), true)).toEqual({ bypass: { input: false } });
    expect(togglePatch(entry("output"), false)).toBeNull();
  });

  it("refuses an override outside the contract's bounds", () => {
    expect(overridePatch("compressor", "peak_threshold_db", -12)).toEqual({
      overrides: { compressor: { peak_threshold_db: -12 } },
    });
    expect(overridePatch("compressor", "peak_threshold_db", 6)).toBeNull();
    expect(overridePatch("de_ess", "depth_db", null)).toEqual({
      overrides: { de_ess: { depth_db: null } },
    });
  });

  it("lists the bells from the override, else from the plan", () => {
    const planBell = { freq_hz: 300, gain_db: -3, q: 1.4 };
    const track = mixTrackFixture();
    expect(bells(track)).toEqual([planBell]);
    expect(bellsSource(track)).toBeNull();
    const edited = { ...track, overrides: { eq_corrective: { bells: [] } } };
    expect(bells(edited)).toEqual([]);
    expect(bellsSource(edited)).toBe("override");
  });

  it("formats values with their units", () => {
    expect(formatParam({ display: "db", step: 0.5 }, -14)).toBe("−14.0 dB");
    expect(formatParam({ display: "db", step: 0.5 }, 2)).toBe("+2.0 dB");
    expect(formatParam({ display: "hz", step: 5 }, 80)).toBe("80 Hz");
    expect(formatParam({ display: "hz", step: 100 }, 4500)).toBe("4.5 kHz");
    expect(formatParam({ display: "percent", step: 0.01 }, 0.45)).toBe("45%");
    expect(formatParam({ display: "ratio", step: 0.1 }, 4)).toBe("4.0:1");
  });
});

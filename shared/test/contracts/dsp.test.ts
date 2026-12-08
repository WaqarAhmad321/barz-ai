import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  chainOverrides,
  loudnessMeasurements,
  masterResult,
  render,
  stageReport,
  stemMeasurements,
} from "../../src/contracts/mix.js";
import chainGolden from "../../../audio/tests/golden/dsp_chain.json" with { type: "json" };
import masterGolden from "../../../audio/tests/golden/dsp_master.json" with { type: "json" };
import mixGolden from "../../../audio/tests/golden/dsp_mix.json" with { type: "json" };
import plansGolden from "../../../audio/tests/golden/dsp_plans.json" with { type: "json" };

const goldenSchema = z.record(z.string(), z.unknown());

function record(value: unknown): Record<string, unknown> {
  return goldenSchema.parse(value);
}

function keysOf(schema: z.ZodObject): string[] {
  return Object.keys(schema.shape).sort();
}

const chain = record(chainGolden);
const master = record(masterGolden);
const mix = record(mixGolden);

describe("dsp results parse as the audio service returns them", () => {
  it.each([
    ["chain", chain],
    ["mix", mix],
  ])("parses the %s stage report", (_name, golden) => {
    const reports = z.array(z.unknown()).min(1).parse(golden.stage_report);
    for (const report of reports) {
      expect(stageReport.safeParse(report).error?.issues ?? []).toEqual([]);
      expect(keysOf(stageReport)).toEqual(Object.keys(record(report)).sort());
    }
  });

  it("keeps the noise floor and sibilance on a stem's measurements", () => {
    expect(stemMeasurements.safeParse(chain.measurements).error?.issues ?? []).toEqual([]);
    expect(keysOf(stemMeasurements)).toEqual(Object.keys(record(chain.measurements)).sort());
    expect(stemMeasurements.safeParse(chain.input_measurements).success).toBe(true);
  });

  it("names the loudness measurements exactly as a mix and a master do", () => {
    for (const golden of [mix, master]) {
      expect(loudnessMeasurements.safeParse(golden.measurements).success).toBe(true);
      expect(keysOf(loudnessMeasurements)).toEqual(Object.keys(record(golden.measurements)).sort());
    }
  });

  it("names every master result field exactly as the golden does", () => {
    expect(masterResult.safeParse(master.master_result).error?.issues ?? []).toEqual([]);
    expect(keysOf(masterResult)).toEqual(Object.keys(record(master.master_result)).sort());
  });

  it("keeps a stem's noise floor when a render is parsed", () => {
    const parsed = z.union([stemMeasurements, loudnessMeasurements]).parse(chain.measurements);
    expect(parsed).toHaveProperty("noise_floor_dbfs");
    expect(render.shape.stage_report.safeParse(chain.stage_report).success).toBe(true);
  });
});

describe("chain overrides name what the audio service's plan holds", () => {
  const plan = record(
    record(record(z.array(z.unknown()).min(1).parse(plansGolden.tracks)[0]).response).plan,
  );

  it.each(Object.entries(chainOverrides.shape))(
    "every %s override is a parameter of that stage's plan",
    (stage, schema) => {
      const stagePlan = record(plan[stage]);
      const params = Object.keys(schema.unwrap().shape);
      expect(params.filter((param) => !(param in stagePlan))).toEqual([]);
    },
  );

  it("switches on a stage the preset leaves off and edits the bells", () => {
    const parsed = chainOverrides.parse({
      gate: { enabled: true },
      eq_corrective: { bells: [{ freq_hz: 300, gain_db: -3, q: 1.4 }] },
    });
    expect(record(plan.gate).enabled).toBe(false);
    expect(parsed.gate?.enabled).toBe(true);
    expect(parsed.eq_corrective?.bells).toHaveLength(1);
  });
});

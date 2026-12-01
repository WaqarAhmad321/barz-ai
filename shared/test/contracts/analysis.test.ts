import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  alignment,
  beatAnalysis,
  beatAnalysisState,
  beatBleed,
  breathPlan,
  deliveryFeedback,
  deliverySummary,
  performedBar,
  pronunciationSummary,
  takeAnalysis,
  takeAnalysisState,
  takePitch,
  takeQuality,
  takeTempo,
  wordTiming,
} from "../../src/contracts/analysis.js";
import alignGolden from "../../../audio/tests/golden/analyze_take_align.json" with { type: "json" };
import beatGolden from "../../../audio/tests/golden/analyze_beat.json" with { type: "json" };
import deliveryGolden from "../../../audio/tests/golden/analyze_take_delivery.json" with { type: "json" };
import signalGolden from "../../../audio/tests/golden/analyze_take_signal.json" with { type: "json" };

const ID = "65f1c0ffee0123456789abcd";
const DATA_FILE_ID = "65f1c0ffee0123456789abce";
const GOLDEN_BAR_REF = '"bar-1"';
const DRAFT_BAR_ID = '"bar_aaaa0001"';
const GOLDEN_OUTPUT_ONLY = ["analysis_id", "params_hash", "data_file"];

const goldenSchema = z.record(z.string(), z.unknown());
type Golden = z.infer<typeof goldenSchema>;

function withDraftRefs(golden: unknown): Golden {
  return goldenSchema.parse(
    JSON.parse(JSON.stringify(golden).replaceAll(GOLDEN_BAR_REF, DRAFT_BAR_ID)),
  );
}

function record(value: unknown): Golden {
  return goldenSchema.parse(value);
}

function firstItem(value: unknown): Golden {
  return record(z.array(z.unknown()).min(1).parse(value)[0]);
}

function withoutOutputFields(golden: Golden): Golden {
  return Object.fromEntries(
    Object.entries(golden).filter(([key]) => !GOLDEN_OUTPUT_ONLY.includes(key)),
  );
}

function keysOf(schema: z.ZodObject): string[] {
  return Object.keys(schema.shape).sort();
}

function unwrap(schema: unknown): unknown {
  if (schema instanceof z.ZodNullable || schema instanceof z.ZodOptional) {
    return unwrap(schema.unwrap());
  }
  return schema;
}

function expectSameKeys(path: string, schema: z.ZodObject, golden: Golden): void {
  expect(keysOf(schema), path).toEqual(Object.keys(golden).sort());
  for (const [key, field] of Object.entries(schema.shape)) {
    const inner = unwrap(field);
    const value = golden[key];
    if (inner instanceof z.ZodObject && value !== null && typeof value === "object") {
      expectSameKeys(`${path}.${key}`, inner, record(value));
    }
    if (inner instanceof z.ZodArray && Array.isArray(value) && value.length > 0) {
      const element = unwrap(inner.element);
      if (element instanceof z.ZodObject) {
        expectSameKeys(`${path}.${key}[]`, element, record(value[0]));
      }
    }
  }
}

const signal = withDraftRefs(signalGolden);
const align = withDraftRefs(alignGolden);
const delivery = withDraftRefs(deliveryGolden);
const beat = withDraftRefs(beatGolden);

const meta = {
  id: ID,
  analyzer_version: "1.0.0",
  models: [],
  data_file_id: DATA_FILE_ID,
  created_at: "2026-11-26T10:15:00.000Z",
  completed_at: "2026-11-26T10:16:00.000Z",
};

const stored = {
  ...meta,
  duration_ms: signal.duration_ms,
  quality: signal.quality,
  breaths: signal.breaths,
  pitch: signal.pitch,
  bleed: signal.bleed,
  bleed_skipped_reason: signal.bleed_skipped_reason,
  take_tempo: signal.take_tempo,
  alignment: Object.fromEntries(Object.keys(alignment.shape).map((key) => [key, align[key]])),
  timing_unit: delivery.timing_unit,
  grid_source: delivery.grid_source,
  timing_skipped_reason: delivery.timing_skipped_reason,
  summary: delivery.summary,
  bars: delivery.bars,
  words: delivery.words,
  pauses: delivery.pauses,
  breath_plan: delivery.breath_plan,
  pronunciation: delivery.pronunciation,
  double_sync: delivery.double_sync,
};

function envelope(analysis: unknown) {
  return {
    status: "ready",
    job: null,
    progress: null,
    analysis,
    outdated: false,
    stale_reasons: [],
  };
}

describe("analysis results parse as the audio service returns them", () => {
  it("parses a take analysis built from the signal, align and delivery goldens", () => {
    const result = takeAnalysisState.safeParse(envelope(stored));
    expect(result.error?.issues ?? []).toEqual([]);
  });

  it("parses a beat analysis built from the beat golden", () => {
    const result = beatAnalysisState.safeParse(envelope({ ...meta, ...withoutOutputFields(beat) }));
    expect(result.error?.issues ?? []).toEqual([]);
  });

  it("names every take field exactly as the goldens do", () => {
    const pairs: [string, z.ZodObject, Golden][] = [
      ["quality", takeQuality, record(signal.quality)],
      ["pitch", takePitch, record(signal.pitch)],
      ["take_tempo", takeTempo, record(signal.take_tempo)],
      ["summary", deliverySummary, record(delivery.summary)],
      ["breath_plan", breathPlan, record(delivery.breath_plan)],
      ["pronunciation", pronunciationSummary, record(delivery.pronunciation)],
      ["bars[]", performedBar, firstItem(delivery.bars)],
      ["words[]", wordTiming, firstItem(delivery.words)],
    ];
    for (const [name, schema, golden] of pairs) {
      expectSameKeys(name, schema, golden);
    }
    expect(Object.keys(align)).toEqual(expect.arrayContaining(keysOf(alignment)));
  });

  it("names every beat field exactly as the golden does", () => {
    const pairs: [string, z.ZodType, unknown][] = [
      ["tempo", beatAnalysis.shape.tempo, beat.tempo],
      ["grid", beatAnalysis.shape.grid, beat.grid],
      ["key", beatAnalysis.shape.key, beat.key],
      ["loudness", beatAnalysis.shape.loudness, beat.loudness],
    ];
    for (const [name, schema, golden] of pairs) {
      expect(schema instanceof z.ZodObject ? keysOf(schema) : [], name).toEqual(
        Object.keys(record(golden)).sort(),
      );
    }
    const results = (keys: string[]) => keys.filter((key) => !Object.hasOwn(meta, key)).sort();
    expect(results(keysOf(beatAnalysis))).toEqual(results(Object.keys(withoutOutputFields(beat))));
  });

  it("keeps take-level keys to the stored results", () => {
    expect(keysOf(takeAnalysis)).toEqual(Object.keys(stored).sort());
  });

  it("reads level consistency and the comparable metrics", () => {
    const quality = takeQuality.parse(signal.quality);
    expect(quality.level_consistency.window_ms).toBe(3000);
    expect(quality.metrics.map((metric) => metric.metric)).toContain("level_drift_lu");
  });

  it("takes null peaks for a silent signal and refuses infinities", () => {
    const silent = { ...record(signal.quality), true_peak_dbtp: null, sample_peak_dbfs: null };
    expect(takeQuality.safeParse(silent).success).toBe(true);
    expect(
      takeQuality.safeParse({ ...silent, true_peak_dbtp: Number.NEGATIVE_INFINITY }).success,
    ).toBe(false);
    const loudness = beatAnalysis.shape.loudness;
    expect(
      loudness.safeParse({
        integrated_lufs: null,
        true_peak_dbtp: null,
        sample_peak_dbfs: null,
        lra_lu: null,
      }).success,
    ).toBe(true);
  });

  it("accepts measure refs in the fallback and bleed with its status", () => {
    expect(performedBar.shape.ref.safeParse("measure-12").success).toBe(true);
    expect(
      beatBleed.safeParse({
        detected: true,
        level_db: -24,
        measured_offset_ms: 1250,
        offset_difference_ms: 3,
        normalised_peak: 0.4,
        peak_to_median: 9,
        confidence: 0.9,
        searched_ms: 6000,
        status: "check",
      }).success,
    ).toBe(true);
  });
});

describe("delivery feedback", () => {
  const item = {
    bar_ref: "bar_aaaa0001",
    occurrence: 1,
    kind: "timing",
    severity: "focus",
    text: "Bar 4 rushes the last two words.",
  };
  const feedback = {
    summary: "Tight verse.",
    strengths: ["Steady pocket"],
    items: [item],
    drills: [],
  };

  it("points items at a performed bar and bounds the lists", () => {
    expect(deliveryFeedback.safeParse(feedback).success).toBe(true);
    expect(
      deliveryFeedback.safeParse({ ...feedback, items: Array.from({ length: 13 }, () => item) })
        .success,
    ).toBe(false);
    expect(deliveryFeedback.safeParse({ ...feedback, summary: "x".repeat(401) }).success).toBe(
      false,
    );
  });
});

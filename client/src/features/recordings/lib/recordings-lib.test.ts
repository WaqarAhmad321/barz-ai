import { describe, expect, it } from "vitest";
import { takeOffsetMs } from "@barz/shared";
import { CHIRP_COUNT, CHIRP_SPACING_MS, chirpTrain, detectDelays, summarize } from "./calibration";
import { beatAnchorMs, estimateLatencyMs, inputKind, pickChannel } from "./capture-math";
import { planCues } from "./cues";
import { encodeWav24, readSample24 } from "@/shared/audio/wav";

const RATE = 48_000;

describe("timing", () => {
  it("offsets a take by anchor, latency and nudge", () => {
    expect(takeOffsetMs({ beat_anchor_ms: 2667, latency_ms: 38, nudge_ms: -10 })).toBe(2619);
  });

  it("anchors the first captured sample to beat time from frame numbers", () => {
    expect(
      beatAnchorMs({
        firstCaptureFrame: 48_000,
        beatStartFrame: 96_000,
        beatStartMs: 2000,
        sampleRate: RATE,
      }),
    ).toBe(1000);
  });

  it("estimates latency from output latency, else base plus 20 ms", () => {
    expect(estimateLatencyMs(0.01, 0.02)).toBe(50);
    expect(estimateLatencyMs(0.01, undefined)).toBe(30);
  });

  it("names the input kind from its label", () => {
    expect(inputKind("AirPods Pro")).toBe("bluetooth");
    expect(inputKind("Focusrite USB Audio")).toBe("usb");
    expect(inputKind("Built-in Microphone")).toBe("builtin");
    expect(inputKind("")).toBe("unknown");
  });
});

describe("capture", () => {
  it("keeps the live channel when the other is dead, else averages", () => {
    const live = Float32Array.from({ length: 100 }, (_, i) => Math.sin(i / 3) * 0.5);
    const dead = new Float32Array(100).fill(0.0000001);
    expect(pickChannel(live, dead)).toBe(live);
    const mixed = pickChannel(Float32Array.from([0.5, 0.5]), Float32Array.from([0.3, 0.3]));
    expect(mixed[0]).toBeCloseTo(0.4);
  });

  it("encodes 24-bit mono WAV that reads back", () => {
    const samples = Float32Array.from([0, 0.5, -0.5, 1, -1]);
    const wav = encodeWav24(samples, RATE);
    const view = new DataView(wav);
    expect(wav.byteLength).toBe(44 + 5 * 3);
    expect(view.getUint16(34, true)).toBe(24);
    expect(view.getUint32(24, true)).toBe(RATE);
    expect(readSample24(view, 1)).toBeCloseTo(0.5, 5);
    expect(readSample24(view, 2)).toBeCloseTo(-0.5, 5);
  });
});

describe("cues", () => {
  const grid = { beats_ms: [0, 500, 1000, 1500, 2000, 2500, 3000, 3500], downbeats_ms: [0, 2000] };

  it("counts in before the start measure and clicks on the grid after it", () => {
    const plan = planCues(grid, 2000, 1, true);
    expect(plan.countInMs).toBe(2000);
    expect(plan.clicksMs.slice(0, 4)).toEqual([0, 500, 1000, 1500]);
    expect(plan.clicksMs.slice(4)).toEqual([2000, 2500, 3000, 3500]);
    expect(plan.accentsMs).toEqual([0, 2000]);
  });

  it("has no clicks after the count-in with the click off", () => {
    expect(planCues(grid, 0, 0, false).clicksMs).toEqual([]);
  });
});

describe("calibration", () => {
  it("finds a known 41 ms round trip through noise", () => {
    const train = chirpTrain(RATE);
    const delay = Math.round(0.041 * RATE);
    const recorded = new Float32Array(train.length + delay + RATE);
    let seed = 7;
    for (let index = 0; index < recorded.length; index += 1) {
      seed = (seed * 16_807) % 2_147_483_647;
      recorded[index] = (seed / 2_147_483_647 - 0.5) * 0.02;
    }
    for (let index = 0; index < train.length; index += 1) {
      recorded[index + delay] = (recorded[index + delay] ?? 0) + (train[index] ?? 0) * 0.3;
    }
    const result = summarize(detectDelays(recorded, RATE, 0));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Math.abs(result.latency_ms - 41)).toBeLessThanOrEqual(1);
    }
    expect(CHIRP_COUNT * CHIRP_SPACING_MS).toBe(4000);
  });

  it("fails when detections disagree", () => {
    expect(summarize([10, 20, 30, 40, 50, 60, 70, null, null, null]).ok).toBe(false);
    expect(summarize([41, 41, 42, 40, 41, null, null, null, null, null]).ok).toBe(false);
  });
});

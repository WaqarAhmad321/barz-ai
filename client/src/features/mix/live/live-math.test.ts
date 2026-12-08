import { describe, expect, it } from "vitest";
import { REORDERABLE_STAGES, type Mix, type MixTrack } from "@barz/shared";
import { approximateLoudnessDb, reverbImpulse, reverbSeconds, saturationCurve } from "./dsp-math";
import {
  delaySeconds,
  liveMixParams,
  liveSupported,
  liveTrackParams,
  type LiveSettings,
} from "./live-params";
import { scheduleClip, trackPlacement } from "./placement";
import { frequencyToX, smoothLevels, spectrumLevels, xToFrequency } from "./spectrum-math";

const RATE = 48_000;
const ID_A = "a".repeat(24);
const ID_B = "b".repeat(24);
const TIME = "2026-01-01T00:00:00Z";

function track(overrides: Partial<MixTrack> = {}): MixTrack {
  return {
    id: ID_A,
    take_id: ID_B,
    role: "main",
    take_missing: false,
    preset: null,
    macros: {
      clean: 50,
      presence: 50,
      warmth: 50,
      air: 50,
      de_ess: 50,
      space: 50,
      punch: 50,
      thicken: 0,
    },
    overrides: {},
    bypass: {},
    stage_order: [...REORDERABLE_STAGES],
    gain_trim_db: 1,
    auto_level: true,
    pan: -50,
    mute: false,
    nudge_ms: 0,
    clip: null,
    sends: { reverb_db: -12, delay_db: null },
    auto: { analysis_id: null, analyzer_version: null, actions: [], status: "ready" },
    auto_gain_db: -7.5,
    plan: {
      input: { bypass: false, params: { trim_db: 2 } },
      gate: { bypass: false, params: { enabled: true, threshold_db: -48.5, ratio: 3 } },
      de_ess: {
        bypass: false,
        params: {
          enabled: true,
          low_hz: 4340,
          high_hz: 9920,
          threshold_rel_db: -9,
          ratio: 5,
          depth_db: 10,
        },
      },
      eq_corrective: {
        bypass: false,
        params: { enabled: true, bells: [{ freq_hz: 315, gain_db: -2.9, q: 1.4 }] },
      },
      color: { bypass: false, params: { enabled: true, low_pass_hz: null, bit_depth: null } },
      saturation: { bypass: true, params: { enabled: true, drive_db: 6, bias: 0, mix: 0.3 } },
      double: { bypass: false, params: { enabled: false, amount: 0 } },
      output: { bypass: false, params: { ceiling_db: -1 } },
    },
    ...overrides,
  };
}

function mix(tracks: MixTrack[] = [track()]): Mix {
  return {
    id: ID_A,
    song_id: ID_B,
    revision: 3,
    style: "trap",
    beat_id: ID_B,
    beat: { gain_trim_db: -2, auto_level: true, mute: false, duck: { mode: "off", depth_db: 3 } },
    tracks,
    buses: {
      vocal_glue: 50,
      reverb: {
        type: "room",
        predelay_ms: 20,
        size: 0.45,
        damping: 0.55,
        tone_hz: 8000,
        duck_db: 0,
      },
      delay: {
        note: "1/8d",
        ms: 250,
        slap_ms: 100,
        feedback: 0.3,
        tone_hz: 6000,
        wide: true,
        duck: 60,
      },
    },
    master: {
      target: "streaming",
      lufs: -14,
      ceiling_dbtp: -1,
      tilt_db: 0,
      low_db: 1,
      air_db: 1.5,
      glue: 30,
      width: -100,
      mono_bass_hz: "120",
      clipper: "auto",
      output_rate: 44_100,
    },
    feedback: { status: "none", render_id: null, ai_notes: null, items: [], generated_at: null },
    created_at: TIME,
    updated_at: TIME,
  };
}

const settings: LiveSettings = {
  loudnessDb: new Map([
    [ID_A, -26],
    ["beat", -12],
  ]),
  bpm: 90,
  solo: new Set(),
  master: false,
};

describe("live stage support", () => {
  it("passes the analysis-based stages through live and runs the rest", () => {
    expect(liveSupported("denoise")).toBe(false);
    expect(liveSupported("plosive")).toBe(false);
    expect(liveSupported("breath")).toBe(false);
    expect(liveSupported("gate")).toBe(true);
    expect(liveSupported("de_ess")).toBe(true);
    expect(liveSupported("saturation")).toBe(true);
  });
});

describe("mix → live parameters", () => {
  const params = liveTrackParams(track(), settings);

  it("reads the resolved plan, honouring bypass and disabled stages", () => {
    expect(params.gate).toEqual({ active: true, thresholdDb: -48.5, ratio: 3 });
    expect(params.deEss).toMatchObject({
      active: true,
      lowHz: 4340,
      highHz: 9920,
      thresholdRelDb: -9,
    });
    expect(params.eqCorrective.bells).toEqual([{ freq_hz: 315, gain_db: -2.9, q: 1.4 }]);
    expect(params.saturation.active).toBe(false);
    expect(params.double.active).toBe(false);
    expect(params.color.active).toBe(false);
    expect(params.highPass.active).toBe(false);
  });

  it("normalises the input to −20 and adds the trim, and sets the fader from auto plus trim", () => {
    expect(params.inputGainDb).toBeCloseTo(8);
    expect(params.faderDb).toBeCloseTo(-6.5);
    expect(liveTrackParams(track({ auto_level: false }), settings).faderDb).toBe(1);
    expect(params.pan).toBe(-0.5);
    expect(params.ceilingDb).toBe(-1);
  });

  it("uses set sends, the live preset level for null ones, and silences muted or unsoloed tracks", () => {
    expect(params.reverbSendDb).toBe(-12);
    expect(params.delaySendDb).toBe(-24);
    const muted = liveTrackParams(track({ mute: true }), settings);
    expect(muted.audible).toBe(false);
    expect(muted.reverbSendDb).toBe(Number.NEGATIVE_INFINITY);
    const soloedOut = liveTrackParams(track(), { ...settings, solo: new Set([ID_B]) });
    expect(soloedOut.audible).toBe(false);
  });

  it("times the delay from the BPM and note, else from its milliseconds", () => {
    const delay = mix().buses.delay;
    expect(delaySeconds(delay, 90)).toBeCloseTo(0.5, 9);
    expect(delaySeconds(delay, null)).toBe(0.25);
    expect(delaySeconds({ ...delay, note: null }, 90)).toBe(0.25);
  });

  it("maps the beat, buses and master", () => {
    const live = liveMixParams(mix(), settings);
    expect(live.beat).toEqual({ gainDb: -10, audible: true, duckMode: "off", duckDepthDb: 0 });
    expect(live.buses.glueThresholdDb).toBe(-12);
    expect(live.buses.delay.duckDepthDb).toBeCloseTo(7.2);
    expect(live.master).toMatchObject({ active: false, sideGain: 1, ceilingDb: -1 });
    const mastered = liveMixParams(mix(), { ...settings, master: true, solo: new Set([ID_A]) });
    expect(mastered.master).toMatchObject({ active: true, sideGain: 0, lowDb: 1, airDb: 1.5 });
    expect(mastered.beat.audible).toBe(false);
  });
});

describe("placement", () => {
  it("starts a track at offset + nudge + clip start and plays the clip only", () => {
    const placement = trackPlacement({
      offsetMs: 1000,
      nudgeMs: -5,
      clip: { start_ms: 2000, end_ms: 6000 },
      bufferSeconds: 10,
    });
    expect(placement.startSeconds).toBeCloseTo(2.995);
    expect(placement.bufferOffsetSeconds).toBeCloseTo(2);
    expect(placement.durationSeconds).toBeCloseTo(4);
  });

  it("skips the part of a take that falls before the beat's start", () => {
    const placement = trackPlacement({ offsetMs: -300, nudgeMs: 0, clip: null, bufferSeconds: 5 });
    expect(placement).toEqual({ startSeconds: 0, bufferOffsetSeconds: 0.3, durationSeconds: 4.7 });
  });

  it("schedules from any playhead position and within a loop's end", () => {
    const placement = { startSeconds: 2, bufferOffsetSeconds: 1, durationSeconds: 4 };
    expect(scheduleClip(placement, 0, 10)).toEqual({ when: 12, offset: 1, duration: 4 });
    expect(scheduleClip(placement, 3, 10)).toEqual({ when: 10, offset: 2, duration: 3 });
    expect(scheduleClip(placement, 3, 10, 5)).toEqual({ when: 10, offset: 2, duration: 2 });
    expect(scheduleClip(placement, 6, 10)).toBeNull();
    expect(scheduleClip(placement, 0, 10, 2)).toBeNull();
  });
});

describe("live DSP maths", () => {
  it("measures a full-scale sine near −3 dB and silence as unknown", () => {
    const sine = new Float32Array(RATE * 2).map((_, index) =>
      Math.sin((2 * Math.PI * 440 * index) / RATE),
    );
    expect(approximateLoudnessDb([sine], RATE)).toBeCloseTo(-3.01, 1);
    expect(approximateLoudnessDb([new Float32Array(RATE)], RATE)).toBeNull();
  });

  it("builds a saturation curve with unity small-signal gain, asymmetric under bias", () => {
    const curve = saturationCurve(12, 0.2, 2001);
    const centre = 1000;
    expect(curve[centre]).toBeCloseTo(0, 6);
    const slope = ((curve[centre + 1] ?? 0) - (curve[centre - 1] ?? 0)) / (2 / 1000);
    expect(slope).toBeCloseTo(1, 2);
    expect(Math.abs(curve[2000] ?? 0)).not.toBeCloseTo(Math.abs(curve[0] ?? 0), 2);
    const symmetric = saturationCurve(12, 0, 2001);
    expect(symmetric[2000]).toBeCloseTo(-(symmetric[0] ?? 0), 6);
    expect(curve.every((value, index) => index === 0 || value >= (curve[index - 1] ?? 0))).toBe(
      true,
    );
  });

  it("generates a seeded, unit-energy stereo impulse that decays and darkens", () => {
    const shape = { type: "hall", size: 0.75, damping: 0.45 } as const;
    const [left, right] = reverbImpulse(shape, RATE);
    expect(left?.length).toBe(Math.round(reverbSeconds(shape) * RATE));
    expect(right).not.toEqual(left);
    expect(reverbImpulse(shape, RATE)[0]).toEqual(left);
    const energy = (data: Float32Array, from: number, to: number) =>
      data.slice(from, to).reduce((sum, value) => sum + value * value, 0);
    const data = left ?? new Float32Array();
    const tenth = Math.floor(data.length / 10);
    expect(energy(data, 0, data.length)).toBeCloseTo(1, 4);
    expect(energy(data, data.length - tenth, data.length)).toBeLessThan(
      energy(data, 0, tenth) * 1e-3,
    );
    const roughness = (damping: number) => {
      const [channel] = reverbImpulse({ type: "room", size: 0.5, damping }, RATE);
      const samples = channel ?? new Float32Array();
      return samples.reduce(
        (sum, value, index) => sum + (value - (samples[index - 1] ?? 0)) ** 2,
        0,
      );
    };
    expect(roughness(1)).toBeLessThan(roughness(0));
  });
});

describe("spectrum axis", () => {
  it("maps 20 Hz–20 kHz onto the width on a log scale", () => {
    expect(frequencyToX(20, 600)).toBe(0);
    expect(frequencyToX(20_000, 600)).toBeCloseTo(600);
    expect(frequencyToX(Math.sqrt(20 * 20_000), 600)).toBeCloseTo(300);
    expect(frequencyToX(1000, 600)).toBeCloseTo((Math.log10(50) / 3) * 600);
    expect(frequencyToX(5, 600)).toBe(0);
    expect(xToFrequency(frequencyToX(1000, 600), 600)).toBeCloseTo(1000);
  });

  it("puts a 1 kHz bin peak in the 1 kHz column and smooths falls", () => {
    const bins = new Float32Array(1024).fill(-100);
    const binHz = RATE / 2048;
    const peakBin = Math.round(1000 / binHz);
    bins[peakBin] = -10;
    const levels = spectrumLevels(bins, RATE, 300, { minDb: -90, maxDb: -10 });
    const column = Math.floor(frequencyToX(peakBin * binHz, 300));
    expect(levels[column]).toBe(1);
    expect(levels[10]).toBe(0);
    const smoothed = smoothLevels(new Float32Array([1, 0]), new Float32Array([0, 0.5]), 0.1);
    expect(smoothed[0]).toBeCloseTo(0.9);
    expect(smoothed[1]).toBeCloseTo(0.5);
  });
});

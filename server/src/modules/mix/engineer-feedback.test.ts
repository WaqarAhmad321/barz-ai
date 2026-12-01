import { describe, expect, it } from "vitest";
import { engineerItems } from "./engineer-feedback.js";
import type { MixRecord, TrackRecord } from "./mix.repository.js";
import type { RenderRecord } from "./renders.repository.js";

const NOW = new Date("2026-12-01T10:00:00.000Z");

function track(actions: TrackRecord["auto"]["actions"]): TrackRecord {
  return {
    id: "track-a",
    take_id: "take-a",
    role: "main",
    preset: null,
    macros: {},
    overrides: {},
    bypass: {},
    gain_trim_db: 0,
    auto_level: true,
    pan: 0,
    mute: false,
    nudge_ms: 0,
    clip: null,
    sends: { reverb_db: null, delay_db: null },
    auto: { analysis_id: null, analyzer_version: null, actions, status: "ready", input: null },
    auto_gain_db: null,
    auto_gain_stem_hash: null,
    resolved: {
      preset: "clean",
      plan: {
        input: {},
        hum: {},
        denoise: {},
        high_pass: {},
        plosive: {},
        breath: {},
        gate: {},
        eq_corrective: {},
        compressor: {},
        parallel: {},
        eq_tone: {},
        de_ess: {},
        color: {},
        saturation: {},
        double: {},
        output: {},
      },
      plan_hash: "hash",
      level_offset_lu: 0,
      macros: {},
      sends: { reverb_db: null, delay_db: null },
      default_pan: 0,
      dsp_version: "dsp=1",
    },
  };
}

function mixOf(tracks: TrackRecord[]): MixRecord {
  return {
    id: "mix-a",
    song_id: "song-a",
    revision: 0,
    style: "clean",
    beat: {},
    tracks,
    buses: {},
    master: {},
    feedback: {},
    staging: null,
    created_at: NOW,
    updated_at: NOW,
  };
}

function renderWith(fields: Partial<RenderRecord>): RenderRecord {
  return {
    id: "render-a",
    song_id: "song-a",
    mix_id: "mix-a",
    kind: "mix",
    track_id: null,
    take_id: null,
    variant: "processed",
    range: null,
    solo: [],
    format: "wav_f32",
    settings_hash: "hash",
    dsp_version: "dsp=1",
    plan: { plan: {}, plan_hash: "hash" },
    mix_snapshot: null,
    inputs: {},
    output_keys: { audio: "a", listen: null, peaks: "p", mp3: null },
    status: "ready",
    progress: 100,
    stage: null,
    stems_done: null,
    stems_total: null,
    job_id: null,
    attempts: 1,
    error: null,
    files: { audio: null, listen: null, peaks: null },
    sample_rate: 48_000,
    channels: 2,
    duration_ms: 1000,
    playback_gain_db: 0,
    measurements: null,
    input_measurements: null,
    stage_report: null,
    master_result: null,
    track_gains: null,
    staging: null,
    beat_id: null,
    in_history: true,
    finished_at: NOW,
    keep: false,
    last_used_at: NOW,
    expires_at: null,
    created_at: NOW,
    updated_at: NOW,
    ...fields,
  };
}

const action = (code: string, measured: number) => ({
  code,
  measured,
  unit: "dB",
  setting: null,
  value: null,
});

describe("engineer items", () => {
  it("names the problems the auto engineer and the mix measured", () => {
    const mix = mixOf([track([action("eq_mud", 4), action("de_ess", -3), action("plosive", 6)])]);
    const items = engineerItems({
      mix,
      names: new Map([["track-a", "Verse take"]]),
      stems: new Map(),
      fullMix: renderWith({ track_gains: [{ track_id: "track-a", over_beat_lu: -4 }] }),
      master: renderWith({
        kind: "master",
        master_result: {
          target_lufs: -9,
          achieved_lufs: -10.4,
          target_reached: false,
          limiter_peak_reduction_db: 7.5,
        },
        measurements: { integrated_lufs: -10.4, true_peak_dbtp: -2, plr_db: 5 },
      }),
    });
    expect(items.filter((item) => item.group === "measured").map((item) => item.code)).toEqual([
      "muddy",
      "harsh_sibilance",
      "plosives",
      "vocal_buried",
      "target_unreachable",
      "heavy_limiting",
      "over_compressed",
    ]);
    expect(items.find((item) => item.code === "muddy")?.text).toMatch(/^Verse take: /u);
    expect(items.find((item) => item.code === "master_loudness")).toMatchObject({
      group: "done",
      after: -10.4,
    });
  });

  it("reports what the chain did from a stem's before and after numbers", () => {
    const stem = renderWith({
      kind: "stem",
      track_id: "track-a",
      input_measurements: {
        integrated_lufs: -28,
        true_peak_dbtp: -12,
        plr_db: 14,
        noise_floor_dbfs: -55,
        sibilance_ratio_db: -2,
      },
      measurements: {
        integrated_lufs: -20,
        true_peak_dbtp: -6,
        plr_db: 12,
        noise_floor_dbfs: -70,
        sibilance_ratio_db: -8,
      },
    });
    const items = engineerItems({
      mix: mixOf([track([])]),
      names: new Map([["track-a", "Hook"]]),
      stems: new Map([["track-a", stem]]),
      fullMix: null,
      master: null,
    });
    expect(items).toEqual([
      expect.objectContaining({ group: "done", code: "denoise", before: -55, after: -70 }),
      expect.objectContaining({ group: "done", code: "de_ess", before: -2, after: -8 }),
    ]);
  });
});

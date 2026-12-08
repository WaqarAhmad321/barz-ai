import { REORDERABLE_STAGES, mix, mixTrack, type Mix, type MixTrack } from "@barz/shared";

// A resolved Clean-preset main track, shaped like the audio service's plan, with one auto bell.
const PLAN = {
  input: { trim_db: 0 },
  hum: { enabled: false, fundamental_hz: 50, depth_db: -30 },
  denoise: { enabled: true, amount: 0.5 },
  high_pass: { enabled: true, cutoff_hz: 80 },
  plosive: { enabled: true, depth_db: 6 },
  breath: { enabled: false, depth_db: 6, regions: [] },
  gate: { enabled: false, threshold_db: -50, ratio: 2 },
  eq_corrective: { enabled: true, bells: [{ freq_hz: 300, gain_db: -3, q: 1.4 }] },
  compressor: {
    enabled: true,
    peak_threshold_db: -14,
    peak_ratio: 4,
    peak_attack_ms: 2,
    peak_release_ms: 60,
    leveler_threshold_db: -26,
    leveler_ratio: 2,
    leveler_attack_ms: 20,
    leveler_release_ms: 200,
    makeup_db: 6.4,
  },
  parallel: { enabled: true, threshold_db: -30, blend_db: -24 },
  eq_tone: {
    enabled: true,
    warmth_db: 0.5,
    warmth_hz: 200,
    presence_db: 2,
    presence_hz: 4000,
    air_db: 2,
    air_hz: 10_000,
  },
  de_ess: {
    enabled: true,
    low_hz: 5000,
    high_hz: 10_000,
    threshold_rel_db: -16,
    ratio: 5,
    depth_db: 10,
  },
  color: { enabled: false, low_pass_hz: null, bit_depth: null },
  saturation: { enabled: true, drive_db: 3, bias: 0, mix: 0.2 },
  double: { enabled: false, amount: 0 },
  output: { ceiling_db: -1 },
};

export function mixTrackFixture(changes: Partial<MixTrack> = {}): MixTrack {
  const base = mixTrack.parse({
    id: "65f1c0ffee0123456789ab01",
    take_id: "65f1c0ffee0123456789ab02",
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
    gain_trim_db: 0,
    auto_level: true,
    pan: 0,
    mute: false,
    nudge_ms: 0,
    clip: null,
    sends: { reverb_db: null, delay_db: null },
    auto: { analysis_id: null, analyzer_version: null, actions: [], status: "ready" },
    auto_gain_db: null,
    plan: Object.fromEntries(
      Object.entries(PLAN).map(([stage, params]) => [stage, { bypass: false, params }]),
    ),
  });
  return { ...base, ...changes };
}

export function mixFixture(changes: Partial<Mix> = {}): Mix {
  const base = mix.parse({
    id: "65f1c0ffee0123456789ab10",
    song_id: "65f1c0ffee0123456789ab11",
    revision: 3,
    style: "clean",
    beat_id: null,
    beat: {
      gain_trim_db: 0,
      auto_level: true,
      mute: false,
      duck: { mode: "presence", depth_db: 3 },
    },
    tracks: [mixTrackFixture()],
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
        note: "1/4",
        ms: 500,
        slap_ms: 100,
        feedback: 0.25,
        tone_hz: 6000,
        wide: false,
        duck: 50,
      },
    },
    master: {
      target: "streaming",
      lufs: -14,
      ceiling_dbtp: -1,
      tilt_db: 0,
      low_db: 0,
      air_db: 0,
      glue: 30,
      width: 0,
      mono_bass_hz: "120",
      clipper: "auto",
      output_rate: 44_100,
    },
    feedback: { status: "none", render_id: null, ai_notes: null, items: [], generated_at: null },
    created_at: "2026-11-30T10:00:00.000Z",
    updated_at: "2026-11-30T10:00:00.000Z",
  });
  return { ...base, ...changes };
}

import { z } from "zod";
import {
  eqBand,
  type BYPASSABLE_STAGES,
  type DELAY_NOTES,
  type DUCK_MODES,
  type Mix,
  type MixTrack,
} from "@barz/shared";
import { clamp, type ReverbShape } from "./dsp-math";

export type BypassableStage = (typeof BYPASSABLE_STAGES)[number];
type ChainStageName = keyof MixTrack["plan"];
type DelayNote = (typeof DELAY_NOTES)[number];
export type DuckMode = (typeof DUCK_MODES)[number];

// These need offline analysis (the noise profile, pop detection, breath regions), so live mode
// passes audio through them and the final render applies them.
// Analysis-based or newer render-only stages; live sound passes audio through them.
export const OFFLINE_ONLY_STAGES: readonly BypassableStage[] = [
  "denoise",
  "plosive",
  "breath",
  "rider",
  "multiband",
];

export function liveSupported(stage: BypassableStage): boolean {
  return !OFFLINE_ONLY_STAGES.includes(stage);
}

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const PERCENT = 100;
const INPUT_TARGET_DB = -20;
const AUTO_GAIN_LIMIT_DB = 40;
const PAN_RANGE = 100;
const SEND_OFF_DB = Number.NEGATIVE_INFINITY;
const LIVE_REVERB_SEND_DB = -18;
const LIVE_DELAY_SEND_DB = -24;
const GLUE_RANGE_DB = 24;
const DELAY_DUCK_MAX_DB = 12;
const LIVE_MIX_CEILING_DB = -1;

// Until a first render has measured a track: the chain keeps a vocal near the beat's −20, and
// doubles and ad-libs sit under the main (§6.6).
const FIRST_AUTO_GAIN_DB: Readonly<Record<MixTrack["role"], number>> = {
  main: 0,
  double: -6,
  adlib: -4,
};
const SLAP_FEEDBACK_MAX = 0.2;

const NOTE_BEATS: Readonly<Record<Exclude<DelayNote, "slap">, number>> = {
  "1/4": 1,
  "1/8": 0.5,
  "1/8d": 0.75,
  "1/4t": 2 / 3,
  "1/16": 0.25,
};

export interface Toggle {
  readonly active: boolean;
}

export type Bell = z.infer<typeof eqBand>;

export interface Dynamics {
  readonly thresholdDb: number;
  readonly ratio: number;
  readonly attackSeconds: number;
  readonly releaseSeconds: number;
}

export interface LiveTrackParams {
  readonly id: string;
  readonly isMain: boolean;
  readonly inputGainDb: number;
  readonly hum: Toggle & { readonly fundamentalHz: number; readonly depthDb: number };
  readonly highPass: Toggle & { readonly cutoffHz: number };
  readonly gate: Toggle & { readonly thresholdDb: number; readonly ratio: number };
  readonly eqCorrective: Toggle & { readonly bells: readonly Bell[] };
  readonly compressor: Toggle & {
    readonly peak: Dynamics;
    readonly leveler: Dynamics;
    readonly makeupDb: number;
  };
  readonly parallel: Toggle & { readonly thresholdDb: number; readonly blendDb: number };
  readonly eqTone: Toggle & {
    readonly warmthDb: number;
    readonly warmthHz: number;
    readonly presenceDb: number;
    readonly presenceHz: number;
    readonly airDb: number;
    readonly airHz: number;
  };
  readonly deEss: Toggle & {
    readonly lowHz: number;
    readonly highHz: number;
    readonly thresholdRelDb: number;
    readonly ratio: number;
    readonly depthDb: number;
  };
  readonly color: Toggle & { readonly lowPassHz: number };
  readonly saturation: Toggle & {
    readonly driveDb: number;
    readonly bias: number;
    readonly mix: number;
  };
  readonly double: Toggle & { readonly amount: number };
  readonly ceilingDb: number;
  readonly faderDb: number;
  readonly audible: boolean;
  readonly pan: number;
  readonly reverbSendDb: number;
  readonly delaySendDb: number;
}

export interface LiveBeatParams {
  readonly gainDb: number;
  readonly audible: boolean;
  readonly duckMode: DuckMode;
  readonly duckDepthDb: number;
}

export interface LiveBusParams {
  readonly glueThresholdDb: number;
  readonly reverb: ReverbShape & {
    readonly predelaySeconds: number;
    readonly toneHz: number;
    readonly duckDepthDb: number;
  };
  readonly delay: {
    readonly seconds: number;
    readonly feedback: number;
    readonly toneHz: number;
    readonly wide: boolean;
    readonly duckDepthDb: number;
  };
}

export interface LiveMasterParams {
  readonly active: boolean;
  readonly sideGain: number;
  readonly tiltDb: number;
  readonly lowDb: number;
  readonly airDb: number;
  readonly ceilingDb: number;
}

export interface LiveMixParams {
  readonly tracks: readonly LiveTrackParams[];
  readonly beat: LiveBeatParams;
  readonly buses: LiveBusParams;
  readonly master: LiveMasterParams;
}

// What live mode needs besides the mix: measured input loudness (by track id, and `beat`), the
// beat's BPM, the solo set and whether the master section is heard.
export interface LiveSettings {
  readonly loudnessDb: ReadonlyMap<string, number | null>;
  readonly bpm: number | null;
  readonly solo: ReadonlySet<string>;
  readonly master: boolean;
}

export const BEAT_ID = "beat";

type Params = Readonly<Record<string, unknown>>;

interface StageView {
  readonly active: boolean;
  readonly params: Params;
}

// The resolved plan with the artist's own values on top: an override or a bypass still on its way
// to the server is heard at once. A cleared override keeps the old value until the plan returns.
function stageOf(track: MixTrack, stage: ChainStageName): StageView {
  const resolved = track.plan[stage];
  if (resolved === undefined) {
    return { active: false, params: {} };
  }
  const overrides: Readonly<Record<string, Params | null | undefined>> = track.overrides;
  const bypass: Readonly<Record<string, boolean | undefined>> = track.bypass;
  const own = Object.entries(overrides[stage] ?? {}).filter(([, value]) => value !== null);
  const params: Params = { ...resolved.params, ...Object.fromEntries(own) };
  const bypassed = bypass[stage] ?? resolved.bypass;
  return { active: !bypassed && params.enabled !== false, params };
}

function read(params: Params, key: string, fallback: number): number {
  const value = params[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

const bells = z.array(eqBand).max(3);

function dynamics(params: Params, prefix: string, fallback: Dynamics): Dynamics {
  return {
    thresholdDb: read(params, `${prefix}_threshold_db`, fallback.thresholdDb),
    ratio: read(params, `${prefix}_ratio`, fallback.ratio),
    attackSeconds:
      read(params, `${prefix}_attack_ms`, fallback.attackSeconds * MS_PER_SECOND) / MS_PER_SECOND,
    releaseSeconds:
      read(params, `${prefix}_release_ms`, fallback.releaseSeconds * MS_PER_SECOND) / MS_PER_SECOND,
  };
}

function inputGainDb(track: MixTrack, loudnessDb: number | null | undefined): number {
  const input = stageOf(track, "input");
  if (!input.active) {
    return 0;
  }
  const normalise =
    loudnessDb === null || loudnessDb === undefined
      ? 0
      : clamp(INPUT_TARGET_DB - loudnessDb, -AUTO_GAIN_LIMIT_DB, AUTO_GAIN_LIMIT_DB);
  return normalise + read(input.params, "trim_db", 0);
}

export function audibleUnderSolo(id: string, solo: ReadonlySet<string>): boolean {
  return solo.size === 0 || solo.has(id);
}

function sendDb(level: number | null, preset: number, audible: boolean): number {
  return audible ? (level ?? preset) : SEND_OFF_DB;
}

export function liveTrackParams(track: MixTrack, settings: LiveSettings): LiveTrackParams {
  const hum = stageOf(track, "hum");
  const highPass = stageOf(track, "high_pass");
  const gate = stageOf(track, "gate");
  const eq = stageOf(track, "eq_corrective");
  const compressor = stageOf(track, "compressor");
  const parallel = stageOf(track, "parallel");
  const tone = stageOf(track, "eq_tone");
  const deEss = stageOf(track, "de_ess");
  const color = stageOf(track, "color");
  const saturation = stageOf(track, "saturation");
  const double = stageOf(track, "double");
  const lowPass = color.params.low_pass_hz;
  const audible = !track.mute && !track.take_missing && audibleUnderSolo(track.id, settings.solo);
  const autoDb = track.auto_level ? (track.auto_gain_db ?? FIRST_AUTO_GAIN_DB[track.role]) : 0;
  return {
    id: track.id,
    isMain: track.role === "main",
    inputGainDb: inputGainDb(track, settings.loudnessDb.get(track.id)),
    hum: {
      active: hum.active,
      fundamentalHz: read(hum.params, "fundamental_hz", 50),
      depthDb: read(hum.params, "depth_db", -30),
    },
    highPass: { active: highPass.active, cutoffHz: read(highPass.params, "cutoff_hz", 80) },
    gate: {
      active: gate.active,
      thresholdDb: read(gate.params, "threshold_db", -50),
      ratio: read(gate.params, "ratio", 2),
    },
    eqCorrective: {
      active: eq.active,
      bells: bells.safeParse(eq.params.bells).data ?? [],
    },
    compressor: {
      active: compressor.active,
      peak: dynamics(compressor.params, "peak", {
        thresholdDb: -11,
        ratio: 5,
        attackSeconds: 0.002,
        releaseSeconds: 0.06,
      }),
      leveler: dynamics(compressor.params, "leveler", {
        thresholdDb: -26,
        ratio: 2.5,
        attackSeconds: 0.02,
        releaseSeconds: 0.2,
      }),
      makeupDb: read(compressor.params, "makeup_db", 0),
    },
    parallel: {
      active: parallel.active,
      thresholdDb: read(parallel.params, "threshold_db", -30),
      blendDb: read(parallel.params, "blend_db", -18),
    },
    eqTone: {
      active: tone.active,
      warmthDb: read(tone.params, "warmth_db", 0),
      warmthHz: read(tone.params, "warmth_hz", 200),
      presenceDb: read(tone.params, "presence_db", 0),
      presenceHz: read(tone.params, "presence_hz", 4500),
      airDb: read(tone.params, "air_db", 0),
      airHz: read(tone.params, "air_hz", 10_000),
    },
    deEss: {
      active: deEss.active,
      lowHz: read(deEss.params, "low_hz", 5000),
      highHz: read(deEss.params, "high_hz", 10_000),
      thresholdRelDb: read(deEss.params, "threshold_rel_db", -16),
      ratio: read(deEss.params, "ratio", 5),
      depthDb: read(deEss.params, "depth_db", 10),
    },
    color: {
      active: color.active && typeof lowPass === "number",
      lowPassHz: typeof lowPass === "number" ? lowPass : 20_000,
    },
    saturation: {
      active: saturation.active,
      driveDb: read(saturation.params, "drive_db", 0),
      bias: read(saturation.params, "bias", 0),
      mix: read(saturation.params, "mix", 0),
    },
    double: { active: double.active, amount: read(double.params, "amount", 0) },
    ceilingDb: read(stageOf(track, "output").params, "ceiling_db", LIVE_MIX_CEILING_DB),
    faderDb: autoDb + track.gain_trim_db,
    audible,
    pan: track.pan / PAN_RANGE,
    reverbSendDb: sendDb(track.sends.reverb_db, LIVE_REVERB_SEND_DB, audible),
    delaySendDb: sendDb(track.sends.delay_db, LIVE_DELAY_SEND_DB, audible),
  };
}

export function delaySeconds(delay: Mix["buses"]["delay"], bpm: number | null): number {
  if (delay.note === "slap") return delay.slap_ms / MS_PER_SECOND;
  if (delay.note !== null && bpm !== null && bpm > 0) {
    return (SECONDS_PER_MINUTE / bpm) * NOTE_BEATS[delay.note];
  }
  return delay.ms / MS_PER_SECOND;
}

function beatGainDb(mix: Mix, loudnessDb: number | null | undefined): number {
  const auto =
    mix.beat.auto_level && loudnessDb !== null && loudnessDb !== undefined
      ? clamp(INPUT_TARGET_DB - loudnessDb, -AUTO_GAIN_LIMIT_DB, AUTO_GAIN_LIMIT_DB)
      : 0;
  return auto + mix.beat.gain_trim_db;
}

export function liveMixParams(mix: Mix, settings: LiveSettings): LiveMixParams {
  const { reverb, delay } = mix.buses;
  return {
    tracks: mix.tracks.map((track) => liveTrackParams(track, settings)),
    beat: {
      gainDb: beatGainDb(mix, settings.loudnessDb.get(BEAT_ID)),
      audible: !mix.beat.mute && audibleUnderSolo(BEAT_ID, settings.solo),
      duckMode: mix.beat.duck.mode,
      duckDepthDb: mix.beat.duck.mode === "off" ? 0 : mix.beat.duck.depth_db,
    },
    buses: {
      glueThresholdDb: -(mix.buses.vocal_glue / PERCENT) * GLUE_RANGE_DB,
      reverb: {
        type: reverb.type,
        size: reverb.size,
        damping: reverb.damping,
        predelaySeconds: reverb.predelay_ms / MS_PER_SECOND,
        toneHz: reverb.tone_hz,
        duckDepthDb: reverb.duck_db,
      },
      delay: {
        seconds: delaySeconds(delay, settings.bpm),
        feedback:
          delay.note === "slap" ? Math.min(delay.feedback, SLAP_FEEDBACK_MAX) : delay.feedback,
        toneHz: delay.tone_hz,
        wide: delay.wide,
        duckDepthDb: (delay.duck / PERCENT) * DELAY_DUCK_MAX_DB,
      },
    },
    master: {
      active: settings.master,
      sideGain: settings.master ? 1 + mix.master.width / PERCENT : 1,
      tiltDb: mix.master.tilt_db,
      lowDb: mix.master.low_db,
      airDb: mix.master.air_db,
      ceilingDb: settings.master ? mix.master.ceiling_dbtp : LIVE_MIX_CEILING_DB,
    },
  };
}

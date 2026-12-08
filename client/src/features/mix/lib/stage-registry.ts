import {
  CHAIN_BOUNDS,
  REORDERABLE_STAGES,
  type AUTO_ACTION_CODES,
  type CHAIN_STAGES,
  type MACROS,
  type OPT_IN_STAGES,
} from "@barz/shared";

export type EffectFamily = "repair" | "eq" | "dynamics" | "character" | "space";
export type ChainStageId = (typeof CHAIN_STAGES)[number] | (typeof OPT_IN_STAGES)[number];
export type ReorderableStage = (typeof REORDERABLE_STAGES)[number];
export type MacroId = (typeof MACROS)[number];
export type AutoCode = (typeof AUTO_ACTION_CODES)[number];

// How a card's on/off works: `enable` stages carry their own `enabled` flag (switching on sends
// it as an override, switching off uses the bypass map); `bypass` stages have only the bypass;
// `locked` stages are always on (the output limiter).
export type StageToggle = "enable" | "bypass" | "locked";
export type StageVisual = "high-pass" | "bells" | "tone" | "compressor";
export type ParamDisplay =
  "db" | "hz" | "ms" | "ratio" | "percent" | "bits" | "lufs" | "dbtp" | "pan" | "number";

export interface ParamSpec {
  readonly key: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly display: ParamDisplay;
  readonly macro?: MacroId;
  readonly auto?: readonly AutoCode[];
  // Shown as "Off" when the plan holds `null`; the knob rests at this value until turned.
  readonly offAt?: number;
}

export interface StageEntry {
  readonly id: ChainStageId;
  readonly title: string;
  readonly description: string;
  readonly family: EffectFamily;
  readonly toggle: StageToggle;
  readonly params: readonly ParamSpec[];
  readonly visual?: StageVisual;
}

export interface Bound {
  readonly min: number;
  readonly max: number;
  readonly unit: string;
}

type BoundedStage = keyof typeof CHAIN_BOUNDS;

export const DISPLAY_BY_UNIT: Readonly<Record<string, ParamDisplay>> = {
  dB: "db",
  Hz: "hz",
  ms: "ms",
  ":1": "ratio",
  bit: "bits",
  LUFS: "lufs",
  dBTP: "dbtp",
};

// A parameter whose bounds and unit come from the shared contract, so the knob can never offer a
// value the server refuses.
function param<Stage extends BoundedStage>(
  stage: Stage,
  key: keyof (typeof CHAIN_BOUNDS)[Stage] & string,
  spec: Omit<ParamSpec, "key" | "min" | "max" | "display"> & { readonly display?: ParamDisplay },
): ParamSpec {
  const bounds: Readonly<Record<string, Bound | undefined>> = CHAIN_BOUNDS[stage];
  const bound = bounds[key];
  if (bound === undefined) throw new Error(`No bound for ${stage}.${key}`);
  return {
    key,
    min: bound.min,
    max: bound.max,
    display: DISPLAY_BY_UNIT[bound.unit] ?? "number",
    ...spec,
  };
}

// The vocal chain in processing order (docs/specs/mix.md §6.1). A new card is one entry here.
export const VOCAL_CHAIN: readonly StageEntry[] = [
  {
    id: "input",
    title: "Input level",
    description: "Sets the take to a steady working level before anything else runs.",
    family: "dynamics",
    toggle: "bypass",
    params: [param("input", "trim_db", { label: "Trim", step: 0.5 })],
  },
  {
    id: "hum",
    title: "Hum removal",
    description: "Notches out mains hum (50 Hz and its harmonics) from fans and cables.",
    family: "repair",
    toggle: "enable",
    params: [param("hum", "depth_db", { label: "Depth", step: 1, auto: ["hum"] })],
  },
  {
    id: "denoise",
    title: "Noise reduction",
    description: "Learns the room's hiss from the quiet gaps and turns it down.",
    family: "repair",
    toggle: "enable",
    params: [
      param("denoise", "amount", {
        label: "Amount",
        step: 0.01,
        display: "percent",
        macro: "clean",
        auto: ["denoise", "denoise_fallback", "noisy_room"],
      }),
    ],
  },
  {
    id: "high_pass",
    title: "High-pass filter",
    description: "Cuts rumble and boom below the voice at 24 dB per octave.",
    family: "eq",
    toggle: "enable",
    visual: "high-pass",
    params: [param("high_pass", "cutoff_hz", { label: "Cutoff", step: 5, auto: ["high_pass"] })],
  },
  {
    id: "plosive",
    title: "Plosive control",
    description: "Catches the low thump of P and B pops and only dips the lows while they hit.",
    family: "repair",
    toggle: "enable",
    params: [param("plosive", "depth_db", { label: "Depth", step: 0.5, auto: ["plosive"] })],
  },
  {
    id: "breath",
    title: "Breath reduction",
    description: "Turns down the breaths analysis found between lines, with soft fades.",
    family: "repair",
    toggle: "enable",
    params: [param("breath", "depth_db", { label: "Depth", step: 0.5, auto: ["breath"] })],
  },
  {
    id: "gate",
    title: "Noise gate",
    description: "Lowers the level when you're not rapping, so the room stays quiet.",
    family: "dynamics",
    toggle: "enable",
    params: [
      param("gate", "threshold_db", {
        label: "Threshold",
        step: 1,
        macro: "clean",
        auto: ["gate", "noisy_room"],
      }),
      param("gate", "ratio", { label: "Ratio", step: 0.1, auto: ["gate"] }),
    ],
  },
  {
    id: "rider",
    title: "Vocal rider",
    description: "Rides the level up and down slowly so every phrase sits at the same loudness.",
    family: "dynamics",
    toggle: "bypass",
    params: [
      param("rider", "range_db", { label: "Range", step: 0.5, offAt: 6 }),
      param("rider", "speed_ms", { label: "Speed", step: 10, offAt: 300 }),
      param("rider", "target_offset_db", { label: "Target", step: 0.5, offAt: 0 }),
    ],
  },
  {
    id: "eq_corrective",
    title: "Parametric EQ",
    description: "Up to three bells that cut mud, boxiness or harshness at exact frequencies.",
    family: "eq",
    toggle: "enable",
    visual: "bells",
    params: [],
  },
  {
    id: "compressor",
    title: "Compressor",
    description: "Evens out loud and quiet words: a fast peak stage, then a slow leveler.",
    family: "dynamics",
    toggle: "enable",
    visual: "compressor",
    params: [
      param("compressor", "peak_threshold_db", {
        label: "Threshold",
        step: 0.5,
        macro: "punch",
        auto: ["dynamics"],
      }),
      param("compressor", "peak_ratio", { label: "Ratio", step: 0.1 }),
      param("compressor", "peak_attack_ms", { label: "Attack", step: 0.1 }),
      param("compressor", "peak_release_ms", { label: "Release", step: 1 }),
      param("compressor", "leveler_threshold_db", { label: "Leveler threshold", step: 0.5 }),
      param("compressor", "leveler_ratio", {
        label: "Leveler ratio",
        step: 0.1,
        auto: ["dynamics"],
      }),
      param("compressor", "leveler_attack_ms", { label: "Leveler attack", step: 1 }),
      param("compressor", "leveler_release_ms", { label: "Leveler release", step: 5 }),
      param("compressor", "makeup_db", { label: "Makeup", step: 0.5 }),
    ],
  },
  {
    id: "parallel",
    title: "Parallel compression",
    description: "Blends in a heavily squashed copy for weight without killing the dynamics.",
    family: "dynamics",
    toggle: "enable",
    params: [
      param("parallel", "threshold_db", { label: "Threshold", step: 0.5 }),
      param("parallel", "blend_db", { label: "Blend", step: 0.5, macro: "punch" }),
    ],
  },
  {
    id: "multiband",
    title: "Multiband compressor",
    description:
      "Compresses lows, mids and highs on their own, so one boomy or harsh band can't take over.",
    family: "dynamics",
    toggle: "bypass",
    params: [
      param("multiband", "low_hz", { label: "Low split", step: 10, offAt: 250 }),
      param("multiband", "high_hz", { label: "High split", step: 50, offAt: 4000 }),
      param("multiband", "low_threshold_db", { label: "Low threshold", step: 0.5, offAt: -24 }),
      param("multiband", "mid_threshold_db", { label: "Mid threshold", step: 0.5, offAt: -24 }),
      param("multiband", "high_threshold_db", { label: "High threshold", step: 0.5, offAt: -24 }),
      param("multiband", "ratio", { label: "Ratio", step: 0.1, offAt: 3 }),
    ],
  },
  {
    id: "eq_tone",
    title: "Tone & Air",
    description: "Broad tone moves: warmth in the low mids, presence for words, air on top.",
    family: "eq",
    toggle: "enable",
    visual: "tone",
    params: [
      param("eq_tone", "warmth_db", { label: "Warmth", step: 0.5, macro: "warmth" }),
      param("eq_tone", "warmth_hz", { label: "Warmth freq", step: 5 }),
      param("eq_tone", "presence_db", {
        label: "Presence",
        step: 0.5,
        macro: "presence",
        auto: ["presence"],
      }),
      param("eq_tone", "presence_hz", { label: "Presence freq", step: 50 }),
      param("eq_tone", "air_db", { label: "Air", step: 0.5, macro: "air", auto: ["air"] }),
      param("eq_tone", "air_hz", { label: "Air freq", step: 100 }),
    ],
  },
  {
    id: "de_ess",
    title: "De-esser",
    description: "Turns down sharp S and SH sounds only in their band, only while they happen.",
    family: "dynamics",
    toggle: "enable",
    params: [
      param("de_ess", "threshold_rel_db", {
        label: "Threshold",
        step: 0.5,
        macro: "de_ess",
        auto: ["de_ess"],
      }),
      param("de_ess", "depth_db", {
        label: "Max cut",
        step: 0.5,
        macro: "de_ess",
        auto: ["de_ess"],
      }),
      param("de_ess", "ratio", { label: "Ratio", step: 0.1 }),
      param("de_ess", "low_hz", { label: "Band low", step: 100, auto: ["de_ess"] }),
      param("de_ess", "high_hz", { label: "Band high", step: 100, auto: ["de_ess"] }),
    ],
  },
  {
    id: "color",
    title: "Color (low-pass / lo-fi)",
    description: "Darkens the top end and can crush the bits for a lo-fi or phone sound.",
    family: "character",
    toggle: "enable",
    params: [
      param("color", "low_pass_hz", { label: "Low-pass", step: 100, offAt: 20_000 }),
      param("color", "bit_depth", { label: "Bit depth", step: 1, offAt: 16 }),
    ],
  },
  {
    id: "saturation",
    title: "Saturation",
    description: "Adds harmonics like warm tape or a driven preamp, so the voice cuts through.",
    family: "character",
    toggle: "enable",
    params: [
      param("saturation", "drive_db", { label: "Drive", step: 0.5, macro: "warmth" }),
      param("saturation", "mix", { label: "Mix", step: 0.01, display: "percent" }),
      param("saturation", "bias", { label: "Asymmetry", step: 0.01 }),
    ],
  },
  {
    id: "double",
    title: "Doubler",
    description: "Two slightly delayed, drifting copies left and right make the vocal wider.",
    family: "space",
    toggle: "enable",
    params: [
      param("double", "amount", {
        label: "Amount",
        step: 0.01,
        display: "percent",
        macro: "thicken",
      }),
    ],
  },
  {
    id: "output",
    title: "Limiter",
    description: "Safety ceiling at the end of the chain so the vocal never clips. Always on.",
    family: "dynamics",
    toggle: "locked",
    params: [param("output", "ceiling_db", { label: "Ceiling", step: 0.1 })],
  },
];

// The parametric EQ's bells, edited as one list.
export const BELL_PARAMS: readonly ParamSpec[] = [
  param("eq_corrective", "freq_hz", { label: "Freq", step: 10 }),
  param("eq_corrective", "gain_db", { label: "Gain", step: 0.5 }),
  param("eq_corrective", "q", { label: "Q", step: 0.1 }),
];
export const BELLS_MAX = 3;
export const NEW_BELL = { freq_hz: 1000, gain_db: -3, q: 1.4 } as const;

// Q values of the tone stage's filters, as the audio service builds them (audio/app/dsp/chain.py).
export const TONE_Q = { warmth: 0.8, presence: 1, air: Math.SQRT1_2 } as const;

const MOVABLE: ReadonlySet<string> = new Set(REORDERABLE_STAGES);

export function isReorderable(stage: ChainStageId): stage is ReorderableStage {
  return MOVABLE.has(stage);
}

// The fixed stages keep their places; the movable middle follows the track's own order.
export function chainInOrder(order: readonly ReorderableStage[]): readonly StageEntry[] {
  const firstMovable = VOCAL_CHAIN.findIndex((entry) => isReorderable(entry.id));
  const before = VOCAL_CHAIN.slice(0, firstMovable);
  const after = VOCAL_CHAIN.slice(firstMovable).filter((entry) => !isReorderable(entry.id));
  const middle = order.flatMap((id) => VOCAL_CHAIN.filter((entry) => entry.id === id));
  return [...before, ...middle, ...after];
}

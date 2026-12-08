import { MIX_BOUNDS, mixPatch, type Mix, type MixPatch } from "@barz/shared";
import {
  DISPLAY_BY_UNIT,
  type Bound,
  type EffectFamily,
  type ParamDisplay,
  type ParamSpec,
} from "./stage-registry";

export type MixPath = readonly string[];
type ChoiceValue = string | number | null;

export type MixControl =
  | {
      readonly kind: "knob";
      readonly path: MixPath;
      readonly spec: ParamSpec;
      readonly activeWhen?: (mix: Mix) => boolean;
    }
  | {
      readonly kind: "choice";
      readonly path: MixPath;
      readonly label: string;
      readonly options: readonly { readonly value: ChoiceValue; readonly label: string }[];
    }
  | { readonly kind: "switch"; readonly path: MixPath; readonly label: string };

// `locked` is always on; a path toggle switches a mode field between two values.
export type MixToggle =
  "locked" | { readonly path: MixPath; readonly on: string; readonly off: string };

export interface MixEffectEntry {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly family: EffectFamily;
  readonly toggle?: MixToggle;
  readonly controls: readonly MixControl[];
  // A pan knob for every vocal track.
  readonly trackPans?: boolean;
  // The last master's loudness, true peak and peak-to-loudness readouts.
  readonly masterReadouts?: boolean;
}

function mixParam(
  bound: keyof typeof MIX_BOUNDS,
  label: string,
  step: number,
  display?: ParamDisplay,
): ParamSpec {
  const { min, max, unit }: Bound = MIX_BOUNDS[bound];
  return {
    key: bound,
    label,
    min,
    max,
    step,
    display: display ?? DISPLAY_BY_UNIT[unit] ?? "number",
  };
}

function knob(path: MixPath, spec: ParamSpec, activeWhen?: (mix: Mix) => boolean): MixControl {
  return activeWhen === undefined
    ? { kind: "knob", path, spec }
    : { kind: "knob", path, spec, activeWhen };
}

export const PAN_SPEC = mixParam("pan", "Pan", 1, "pan");

// The mix-level effects on the Mix tab, bound to the mix's bus, beat and master fields.
export const MIX_EFFECTS: readonly MixEffectEntry[] = [
  {
    id: "reverb",
    title: "Reverb",
    description: "A room or hall around the vocals, fed by each track's reverb send (Space).",
    family: "space",
    controls: [
      {
        kind: "choice",
        path: ["buses", "reverb", "type"],
        label: "Space",
        options: [
          { value: "tight", label: "Tight" },
          { value: "room", label: "Room" },
          { value: "hall", label: "Hall" },
        ],
      },
      knob(["buses", "reverb", "predelay_ms"], mixParam("reverb_predelay_ms", "Pre-delay", 1)),
      knob(["buses", "reverb", "size"], mixParam("reverb_size", "Size", 0.01, "percent")),
      knob(["buses", "reverb", "damping"], mixParam("reverb_damping", "Damping", 0.01, "percent")),
      knob(["buses", "reverb", "tone_hz"], mixParam("tone_hz", "Tone", 100)),
      knob(["buses", "reverb", "duck_db"], mixParam("reverb_duck_db", "Duck", 0.5)),
    ],
  },
  {
    id: "delay",
    title: "Delay",
    description: "Echoes in time with the beat, ducked while you rap so the words stay clear.",
    family: "space",
    controls: [
      {
        kind: "choice",
        path: ["buses", "delay", "note"],
        label: "Time",
        options: [
          { value: "1/4", label: "Quarter note" },
          { value: "1/8", label: "Eighth note" },
          { value: "1/8d", label: "Dotted eighth" },
          { value: "1/4t", label: "Quarter triplet" },
          { value: "1/16", label: "Sixteenth note" },
          { value: "slap", label: "Slapback" },
          { value: null, label: "Free (ms)" },
        ],
      },
      knob(
        ["buses", "delay", "ms"],
        mixParam("delay_ms", "Time", 5),
        (mix) => mix.buses.delay.note === null,
      ),
      knob(
        ["buses", "delay", "slap_ms"],
        mixParam("delay_slap_ms", "Slap time", 1),
        (mix) => mix.buses.delay.note === "slap",
      ),
      knob(["buses", "delay", "feedback"], mixParam("delay_feedback", "Feedback", 0.01, "percent")),
      knob(["buses", "delay", "tone_hz"], mixParam("tone_hz", "Tone", 100)),
      knob(["buses", "delay", "duck"], mixParam("delay_duck", "Duck", 1)),
      { kind: "switch", path: ["buses", "delay", "wide"], label: "Wide" },
    ],
  },
  {
    id: "ducking",
    title: "Beat ducking",
    description: "Dips the beat while the main vocal plays, so the words sit on top.",
    family: "dynamics",
    toggle: { path: ["beat", "duck", "mode"], on: "presence", off: "off" },
    controls: [
      {
        kind: "choice",
        path: ["beat", "duck", "mode"],
        label: "Duck",
        options: [
          { value: "presence", label: "Vocal range only" },
          { value: "full", label: "Whole beat" },
        ],
      },
      knob(["beat", "duck", "depth_db"], mixParam("duck_depth_db", "Depth", 0.5)),
    ],
  },
  {
    id: "stereo",
    title: "Stereo",
    description: "Where each vocal sits from left to right, and how wide the master is.",
    family: "space",
    trackPans: true,
    controls: [
      knob(["master", "width"], mixParam("master_width", "Width", 1)),
      {
        kind: "choice",
        path: ["master", "mono_bass_hz"],
        label: "Bass",
        options: [
          { value: "off", label: "Stereo bass" },
          { value: "80", label: "Mono below 80 Hz" },
          { value: "120", label: "Mono below 120 Hz" },
          { value: "160", label: "Mono below 160 Hz" },
        ],
      },
    ],
  },
  {
    id: "master_tone",
    title: "Master tone",
    description: "Gentle tilt, low end, air and glue on the whole mix before the limiter.",
    family: "eq",
    controls: [
      knob(["master", "tilt_db"], mixParam("master_shelf_db", "Tilt", 0.1)),
      knob(["master", "low_db"], mixParam("master_shelf_db", "Low end", 0.1)),
      knob(["master", "air_db"], mixParam("master_shelf_db", "Air", 0.1)),
      knob(["master", "glue"], mixParam("master_glue", "Glue", 1)),
    ],
  },
  {
    id: "master",
    title: "Master limiter & loudness",
    description: "Brings the song to a loudness target under a true-peak ceiling. Always on.",
    family: "dynamics",
    toggle: "locked",
    masterReadouts: true,
    controls: [
      {
        kind: "choice",
        path: ["master", "target"],
        label: "Target",
        options: [
          { value: "streaming", label: "Streaming (−14 LUFS)" },
          { value: "apple", label: "Apple Music (−16 LUFS)" },
          { value: "loud", label: "Loud (−11 LUFS)" },
          { value: "club", label: "Club (−9 LUFS)" },
          { value: "custom", label: "Custom" },
        ],
      },
      knob(
        ["master", "lufs"],
        mixParam("master_lufs", "Custom LUFS", 0.5),
        (mix) => mix.master.target === "custom",
      ),
      knob(
        ["master", "ceiling_dbtp"],
        mixParam("master_ceiling_dbtp", "Custom ceiling", 0.1),
        (mix) => mix.master.target === "custom",
      ),
      {
        kind: "choice",
        path: ["master", "clipper"],
        label: "Clipper",
        options: [
          { value: "auto", label: "Auto (Loud and Club)" },
          { value: "on", label: "On" },
          { value: "off", label: "Off" },
        ],
      },
      {
        kind: "choice",
        path: ["master", "output_rate"],
        label: "Output rate",
        options: [
          { value: 44_100, label: "44.1 kHz" },
          { value: 48_000, label: "48.0 kHz" },
        ],
      },
    ],
  },
];

export function valueAt(source: unknown, path: MixPath): unknown {
  return path.reduce<unknown>(
    (node, key) => (typeof node === "object" && node !== null ? Reflect.get(node, key) : undefined),
    source,
  );
}

function nested(path: MixPath, value: unknown): unknown {
  return path.reduceRight<unknown>((inner, key) => ({ [key]: inner }), value);
}

// The merge patch that sets one field, or null when the contract refuses it.
export function mixPatchAt(path: MixPath, value: unknown): MixPatch | null {
  const parsed = mixPatch.safeParse(nested(path, value));
  return parsed.success ? parsed.data : null;
}

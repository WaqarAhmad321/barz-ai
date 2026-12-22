import type { REVERB_TYPES } from "@barz/shared";

const DB_PER_DECADE = 20;
const POWER_DB_PER_DECADE = 10;

export function dbToGain(db: number): number {
  return 10 ** (db / DB_PER_DECADE);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

const LOUDNESS_BLOCK_SECONDS = 0.4;
const LOUDNESS_HOPS_PER_BLOCK = 4;
const ABSOLUTE_GATE_DB = -70;
const RELATIVE_GATE_DB = -10;

function powerDb(power: number): number {
  return POWER_DB_PER_DECADE * Math.log10(power);
}

function meanOf(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

// Gated block loudness in the style of BS.1770 (400 ms blocks, −70 absolute and −10 relative
// gates) without the K-weighting filter: the live engine's stand-in for the server's LUFS.
export function approximateLoudnessDb(
  channels: readonly Float32Array[],
  sampleRate: number,
): number | null {
  const length = channels[0]?.length ?? 0;
  const block = Math.max(1, Math.round(LOUDNESS_BLOCK_SECONDS * sampleRate));
  const hop = Math.max(1, Math.round(block / LOUDNESS_HOPS_PER_BLOCK));
  const powers: number[] = [];
  for (let start = 0; start + block <= length; start += hop) {
    let power = 0;
    for (const channel of channels) {
      let sum = 0;
      for (let index = start; index < start + block; index += 1) {
        sum += (channel[index] ?? 0) ** 2;
      }
      power += sum / block;
    }
    if (power > 0 && powerDb(power) > ABSOLUTE_GATE_DB) {
      powers.push(power);
    }
  }
  if (powers.length === 0) {
    return null;
  }
  const relativeGate = powerDb(meanOf(powers)) + RELATIVE_GATE_DB;
  const kept = powers.filter((power) => powerDb(power) > relativeGate);
  return powerDb(meanOf(kept.length === 0 ? powers : kept));
}

const CURVE_POINTS = 2049;

// The saturation stage's asymmetric tanh with unity small-signal gain and no offset at silence:
// f(x) = (tanh(k(x + b)) − tanh(kb)) / (k · sech²(kb)), k from the drive.
export function saturationCurve(
  driveDb: number,
  bias: number,
  points = CURVE_POINTS,
): Float32Array<ArrayBuffer> {
  const k = dbToGain(driveDb);
  const offset = Math.tanh(k * bias);
  const slope = k * (1 - offset * offset);
  const curve = new Float32Array(points);
  for (let index = 0; index < points; index += 1) {
    const x = -1 + (2 * index) / (points - 1);
    curve[index] = (Math.tanh(k * (x + bias)) - offset) / slope;
  }
  return curve;
}

export type ReverbType = (typeof REVERB_TYPES)[number];

export interface ReverbShape {
  readonly type: ReverbType;
  readonly size: number;
  readonly damping: number;
}

const REVERB_BASE_SECONDS: Readonly<Record<ReverbType, number>> = {
  tight: 0.5,
  room: 1.2,
  hall: 2.6,
};
const REVERB_MIN_SIZE_FACTOR = 0.5;
const REVERB_MAX_DAMPING = 0.9;
const RT60_DECADES = 3;
const REVERB_SEED = 0x5eed;
const UINT32_RANGE = 2 ** 32;

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / UINT32_RANGE;
  };
}

export function reverbSeconds(shape: ReverbShape): number {
  return REVERB_BASE_SECONDS[shape.type] * (REVERB_MIN_SIZE_FACTOR + shape.size);
}

// A stereo impulse response: decorrelated noise under an exponential decay that reaches −60 dB at
// the reverb time, darkening along the tail by `damping`. Unit energy, so the return sits near the
// send's level. Seeded, so the same settings always give the same room.
export function reverbImpulse(shape: ReverbShape, sampleRate: number): Float32Array<ArrayBuffer>[] {
  const seconds = reverbSeconds(shape);
  const length = Math.max(1, Math.round(seconds * sampleRate));
  return [0, 1].map((channel) => {
    const random = seededRandom(REVERB_SEED + channel);
    const data = new Float32Array(length);
    let smoothed = 0;
    let energy = 0;
    for (let index = 0; index < length; index += 1) {
      const envelope = 10 ** ((-RT60_DECADES * index) / (seconds * sampleRate));
      const darkening = shape.damping * REVERB_MAX_DAMPING * (index / length);
      smoothed = (1 - darkening) * (random() * 2 - 1) + darkening * smoothed;
      const value = smoothed * envelope;
      data[index] = value;
      energy += value * value;
    }
    const scale = energy > 0 ? 1 / Math.sqrt(energy) : 0;
    return data.map((value) => value * scale);
  });
}

const BROWSER_MAKEUP_POWER = 0.6;

// A DynamicsCompressorNode always adds its own makeup, (1 / its gain at 0 dBFS) to the power 0.6
// (Web Audio spec); the render's compressors don't, so the live chain takes it off again.
export function browserMakeupDb(thresholdDb: number, ratio: number, kneeDb: number): number {
  const knee = Math.min(kneeDb, -thresholdDb);
  const kneeCutDb = (knee * (1 - 1 / ratio)) / 2;
  const cutDb = kneeCutDb + (-thresholdDb - knee) * (1 - 1 / ratio);
  return BROWSER_MAKEUP_POWER * Math.max(0, cutDb);
}

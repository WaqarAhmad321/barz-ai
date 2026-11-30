const CHIRP_MS = 30;
const CHIRP_FROM_HZ = 1500;
const CHIRP_TO_HZ = 6000;
export const CHIRP_COUNT = 10;
export const CHIRP_SPACING_MS = 400;
const MAX_LAG_MS = 350;
const MIN_FOUND = 7;
const MAX_SPREAD_MS = 3;
const MIN_PEAK_RATIO = 4;
const MS_PER_SECOND = 1000;

// A short band-limited sweep: sharp in time, so its echo is easy to find by correlation.
export function chirp(sampleRate: number): Float32Array {
  const length = Math.round((CHIRP_MS / MS_PER_SECOND) * sampleRate);
  const samples = new Float32Array(length);
  for (let index = 0; index < length; index += 1) {
    const t = index / sampleRate;
    const duration = length / sampleRate;
    const phase =
      2 * Math.PI * (CHIRP_FROM_HZ * t + ((CHIRP_TO_HZ - CHIRP_FROM_HZ) * t * t) / (2 * duration));
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (length - 1));
    samples[index] = 0.8 * window * Math.sin(phase);
  }
  return samples;
}

// The train the speaker plays: CHIRP_COUNT chirps, CHIRP_SPACING_MS apart, starting at 0.
export function chirpTrain(sampleRate: number): Float32Array {
  const one = chirp(sampleRate);
  const spacing = Math.round((CHIRP_SPACING_MS / MS_PER_SECOND) * sampleRate);
  const train = new Float32Array(spacing * CHIRP_COUNT + one.length);
  for (let index = 0; index < CHIRP_COUNT; index += 1) {
    train.set(one, index * spacing);
  }
  return train;
}

// For each emitted chirp, the lag (ms) where the recording matches it best, if clearly found.
export function detectDelays(
  recorded: Float32Array,
  sampleRate: number,
  emitStartSample: number,
): (number | null)[] {
  const template = chirp(sampleRate);
  const spacing = Math.round((CHIRP_SPACING_MS / MS_PER_SECOND) * sampleRate);
  const maxLag = Math.round((MAX_LAG_MS / MS_PER_SECOND) * sampleRate);
  const delays: (number | null)[] = [];
  for (let index = 0; index < CHIRP_COUNT; index += 1) {
    const emitted = emitStartSample + index * spacing;
    let best = 0;
    let bestLag = -1;
    let total = 0;
    for (let lag = 0; lag <= maxLag; lag += 1) {
      const start = emitted + lag;
      if (start < 0 || start + template.length > recorded.length) break;
      let score = 0;
      for (let offset = 0; offset < template.length; offset += 1) {
        score += (recorded[start + offset] ?? 0) * (template[offset] ?? 0);
      }
      const magnitude = Math.abs(score);
      total += magnitude;
      if (magnitude > best) {
        best = magnitude;
        bestLag = lag;
      }
    }
    const mean = total / (maxLag + 1);
    delays.push(
      bestLag >= 0 && best > mean * MIN_PEAK_RATIO ? (bestLag / sampleRate) * MS_PER_SECOND : null,
    );
  }
  return delays;
}

export type CalibrationResult =
  | {
      readonly ok: true;
      readonly latency_ms: number;
      readonly spread_ms: number;
      readonly found: number;
    }
  | { readonly ok: false; readonly found: number; readonly spread_ms: number | null };

// Seven or more chirps found within 3 ms of each other: the round trip is their median.
export function summarize(delays: readonly (number | null)[]): CalibrationResult {
  const found = delays.filter((delay): delay is number => delay !== null).sort((a, b) => a - b);
  const spread = found.length === 0 ? null : (found.at(-1) ?? 0) - (found[0] ?? 0);
  if (found.length < MIN_FOUND || spread === null || spread > MAX_SPREAD_MS) {
    return { ok: false, found: found.length, spread_ms: spread };
  }
  const middle = Math.floor(found.length / 2);
  const median =
    found.length % 2 === 1
      ? (found[middle] ?? 0)
      : ((found[middle - 1] ?? 0) + (found[middle] ?? 0)) / 2;
  return { ok: true, latency_ms: Math.round(median), spread_ms: spread, found: found.length };
}

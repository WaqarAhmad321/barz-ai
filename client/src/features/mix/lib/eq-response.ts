// Frequency response of the chain's filters for drawing only: the audio service does the
// processing. Coefficients follow the RBJ Audio EQ Cookbook, which is what pedalboard's
// PeakFilter and HighShelfFilter (JUCE IIR) compute.

export const SESSION_RATE_HZ = 48_000;
const BUTTERWORTH_4_Q = [0.541_196_1, 1.306_563] as const;

export interface Biquad {
  readonly b0: number;
  readonly b1: number;
  readonly b2: number;
  readonly a1: number;
  readonly a2: number;
}

function normalised(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number) {
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function angular(freqHz: number, rateHz: number) {
  const w0 = (2 * Math.PI * freqHz) / rateHz;
  return { cos: Math.cos(w0), sin: Math.sin(w0) };
}

export function peakingBiquad(
  freqHz: number,
  gainDb: number,
  q: number,
  rateHz = SESSION_RATE_HZ,
): Biquad {
  const a = 10 ** (gainDb / 40);
  const { cos, sin } = angular(freqHz, rateHz);
  const alpha = sin / (2 * q);
  return normalised(1 + alpha * a, -2 * cos, 1 - alpha * a, 1 + alpha / a, -2 * cos, 1 - alpha / a);
}

export function highShelfBiquad(
  freqHz: number,
  gainDb: number,
  q: number,
  rateHz = SESSION_RATE_HZ,
): Biquad {
  const a = 10 ** (gainDb / 40);
  const { cos, sin } = angular(freqHz, rateHz);
  const lift = 2 * Math.sqrt(a) * (sin / (2 * q));
  return normalised(
    a * (a + 1 + (a - 1) * cos + lift),
    -2 * a * (a - 1 + (a + 1) * cos),
    a * (a + 1 + (a - 1) * cos - lift),
    a + 1 - (a - 1) * cos + lift,
    2 * (a - 1 - (a + 1) * cos),
    a + 1 - (a - 1) * cos - lift,
  );
}

export function highPassBiquad(freqHz: number, q: number, rateHz = SESSION_RATE_HZ): Biquad {
  const { cos, sin } = angular(freqHz, rateHz);
  const alpha = sin / (2 * q);
  return normalised((1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha);
}

// The chain's 24 dB/oct high-pass: two Butterworth sections.
export function butterworthHighPass(freqHz: number, rateHz = SESSION_RATE_HZ): readonly Biquad[] {
  return BUTTERWORTH_4_Q.map((q) => highPassBiquad(freqHz, q, rateHz));
}

export function biquadGainDb(filter: Biquad, freqHz: number, rateHz = SESSION_RATE_HZ): number {
  const w = (2 * Math.PI * freqHz) / rateHz;
  const [cos1, sin1, cos2, sin2] = [Math.cos(w), Math.sin(w), Math.cos(2 * w), Math.sin(2 * w)];
  const numRe = filter.b0 + filter.b1 * cos1 + filter.b2 * cos2;
  const numIm = filter.b1 * sin1 + filter.b2 * sin2;
  const denRe = 1 + filter.a1 * cos1 + filter.a2 * cos2;
  const denIm = filter.a1 * sin1 + filter.a2 * sin2;
  const power = (numRe ** 2 + numIm ** 2) / (denRe ** 2 + denIm ** 2);
  return 10 * Math.log10(power);
}

export function responseDb(
  filters: readonly Biquad[],
  freqHz: number,
  rateHz = SESSION_RATE_HZ,
): number {
  return filters.reduce((sum, filter) => sum + biquadGainDb(filter, freqHz, rateHz), 0);
}

// `count` frequencies spaced evenly on a log axis from `minHz` to `maxHz`.
export function logFrequencies(count: number, minHz = 20, maxHz = 20_000): number[] {
  const ratio = maxHz / minHz;
  return Array.from({ length: count }, (_, index) => minHz * ratio ** (index / (count - 1)));
}

export interface CompressorStep {
  readonly thresholdDb: number;
  readonly ratio: number;
}

// Static (steady-state) level out of compressors in series, without makeup gain.
export function compressorOutputDb(inputDb: number, steps: readonly CompressorStep[]): number {
  return steps.reduce(
    (level, { thresholdDb, ratio }) =>
      level <= thresholdDb ? level : thresholdDb + (level - thresholdDb) / ratio,
    inputDb,
  );
}

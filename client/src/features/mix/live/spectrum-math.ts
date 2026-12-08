export const SPECTRUM_MIN_HZ = 20;
export const SPECTRUM_MAX_HZ = 20_000;
export const SPECTRUM_LABELS = [
  { hz: 100, text: "100" },
  { hz: 1000, text: "1k" },
  { hz: 10_000, text: "10k" },
] as const;

const DECADES = Math.log10(SPECTRUM_MAX_HZ / SPECTRUM_MIN_HZ);

// Log-frequency axis: 20 Hz at x = 0, 20 kHz at x = width, each decade the same width.
export function frequencyToX(frequency: number, width: number): number {
  const clamped = Math.min(SPECTRUM_MAX_HZ, Math.max(SPECTRUM_MIN_HZ, frequency));
  return (Math.log10(clamped / SPECTRUM_MIN_HZ) / DECADES) * width;
}

export function xToFrequency(x: number, width: number): number {
  return SPECTRUM_MIN_HZ * 10 ** ((x / width) * DECADES);
}

export interface LevelRange {
  readonly minDb: number;
  readonly maxDb: number;
}

// One 0..1 level per column from an AnalyserNode's dB bins: the loudest bin inside the column's
// frequency span, or the nearest bin when the span is narrower than a bin (the low end).
export function spectrumLevels(
  bins: Float32Array,
  sampleRate: number,
  columns: number,
  range: LevelRange,
): Float32Array<ArrayBuffer> {
  const levels = new Float32Array(columns);
  const binHz = sampleRate / (2 * bins.length);
  const last = bins.length - 1;
  for (let column = 0; column < columns; column += 1) {
    const low = xToFrequency(column, columns) / binHz;
    const high = xToFrequency(column + 1, columns) / binHz;
    const first = Math.min(last, Math.max(0, Math.round(low)));
    const end = Math.min(last, Math.max(first, Math.floor(high)));
    let loudest = Number.NEGATIVE_INFINITY;
    for (let bin = first; bin <= end; bin += 1) {
      loudest = Math.max(loudest, bins[bin] ?? Number.NEGATIVE_INFINITY);
    }
    const level = (loudest - range.minDb) / (range.maxDb - range.minDb);
    levels[column] = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0;
  }
  return levels;
}

// Rises at once and falls by at most `fall` per frame, so the curve reads steadily.
export function smoothLevels(
  previous: Float32Array,
  next: Float32Array,
  fall: number,
): Float32Array<ArrayBuffer> {
  return next.map((level, index) => Math.max(level, (previous[index] ?? 0) - fall));
}

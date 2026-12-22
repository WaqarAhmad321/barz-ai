// The loudest sample in every short bucket, so a waveform draws fast at any zoom.
const BUCKET_SAMPLES = 64;

export interface WaveSummary {
  readonly peaks: Float32Array;
  readonly loudest: number;
}

export function summarize(samples: Float32Array): WaveSummary {
  const peaks = new Float32Array(Math.ceil(samples.length / BUCKET_SAMPLES));
  let loudest = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const level = Math.abs(samples[index] ?? 0);
    const bucket = Math.floor(index / BUCKET_SAMPLES);
    if (level > (peaks[bucket] ?? 0)) {
      peaks[bucket] = level;
      loudest = Math.max(loudest, level);
    }
  }
  return { peaks, loudest };
}

export function peakBetween(summary: WaveSummary, from: number, until: number): number {
  const first = Math.max(0, Math.floor(from / BUCKET_SAMPLES));
  const last = Math.min(
    summary.peaks.length,
    Math.max(first + 1, Math.ceil(until / BUCKET_SAMPLES)),
  );
  let peak = 0;
  for (let bucket = first; bucket < last; bucket += 1) {
    peak = Math.max(peak, summary.peaks[bucket] ?? 0);
  }
  return peak;
}

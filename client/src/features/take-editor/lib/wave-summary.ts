// The loudest sample in every short bucket, so a waveform draws fast at any zoom.
const BUCKET_SAMPLES = 64;
const QUIET_BUCKETS = 8;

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

// The middle of the quietest 10 ms in a stretch, for a cut that lands between two words.
export function quietestBetween(summary: WaveSummary, from: number, until: number): number {
  const first = Math.floor(from / BUCKET_SAMPLES);
  const last = Math.floor(until / BUCKET_SAMPLES) - QUIET_BUCKETS;
  let quietest = Number.POSITIVE_INFINITY;
  let at = (from + until) / 2;
  for (let bucket = first; bucket <= last; bucket += 1) {
    const peak = peakBetween(
      summary,
      bucket * BUCKET_SAMPLES,
      (bucket + QUIET_BUCKETS) * BUCKET_SAMPLES,
    );
    if (peak < quietest) {
      quietest = peak;
      at = (bucket + QUIET_BUCKETS / 2) * BUCKET_SAMPLES;
    }
  }
  return Math.round(at);
}

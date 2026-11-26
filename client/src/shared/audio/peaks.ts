import { z } from "zod";

const MS_PER_SECOND = 1000;

export const peaksDocument = z.object({
  version: z.number().int(),
  peaks_per_second: z.number().int().positive(),
  duration_ms: z.number().int().min(0),
  data: z.array(z.number().min(0).max(1)),
});
export type PeaksDocument = z.infer<typeof peaksDocument>;

export function peaksDurationSeconds(peaks: PeaksDocument): number {
  return peaks.duration_ms / MS_PER_SECOND;
}

export function resamplePeaks(data: readonly number[], targetBars: number): number[] {
  const bars = Math.max(0, Math.floor(targetBars));
  if (bars === 0 || data.length === 0) {
    return [];
  }
  const bucket = data.length / bars;
  return Array.from({ length: bars }, (_, index) => {
    const start = Math.floor(index * bucket);
    const end = Math.max(start + 1, Math.floor((index + 1) * bucket));
    let peak = 0;
    for (let sample = start; sample < end && sample < data.length; sample += 1) {
      peak = Math.max(peak, data[sample] ?? 0);
    }
    return peak;
  });
}

import type { TakeRole } from "@barz/shared";

export const LIVE_PEAKS_PER_SECOND = 20;

// A take being recorded or waiting for Keep, drawn on its lane before the server has it.
export interface LiveTake {
  readonly role: TakeRole;
  // Transport time of the take's first sample (the count-in starts before the beat does).
  readonly start_seconds: number;
  readonly peaks: readonly number[];
  readonly state: "recording" | "review";
}

export function liveTakeSeconds(take: LiveTake): number {
  return take.peaks.length / LIVE_PEAKS_PER_SECOND;
}

// Folds captured samples into one 0..1 peak per 1/LIVE_PEAKS_PER_SECOND of a second, keeping the
// unfinished bucket between chunks.
export class LivePeaks {
  private readonly bucketSize: number;
  private readonly done: number[] = [];
  private current = 0;
  private filled = 0;

  constructor(sampleRate: number) {
    this.bucketSize = Math.max(1, Math.round(sampleRate / LIVE_PEAKS_PER_SECOND));
  }

  push(chunk: Float32Array): void {
    for (const sample of chunk) {
      this.current = Math.max(this.current, Math.min(1, Math.abs(sample)));
      this.filled += 1;
      if (this.filled === this.bucketSize) {
        this.done.push(this.current);
        this.current = 0;
        this.filled = 0;
      }
    }
  }

  peaks(): number[] {
    return [...this.done];
  }
}

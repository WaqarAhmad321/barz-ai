const MS_PER_SECOND = 1000;

export interface ClipPlacement {
  readonly startSeconds: number;
  readonly bufferOffsetSeconds: number;
  readonly durationSeconds: number;
}

export interface PlacementInput {
  readonly offsetMs: number;
  readonly nudgeMs: number;
  readonly clip: { readonly start_ms: number; readonly end_ms: number } | null;
  readonly bufferSeconds: number;
}

export interface SourceStart {
  readonly when: number;
  readonly offset: number;
  readonly duration: number;
}

// Spec §6.6: a track starts at offset + nudge + clip start on the beat's timeline. A start before
// zero (a take that began before the beat) skips the part of the buffer that falls before zero.
export function trackPlacement(input: PlacementInput): ClipPlacement {
  const bufferMs = input.bufferSeconds * MS_PER_SECOND;
  const clipStartMs = Math.min(input.clip?.start_ms ?? 0, bufferMs);
  const clipEndMs = Math.min(input.clip?.end_ms ?? bufferMs, bufferMs);
  const startMs = input.offsetMs + input.nudgeMs + clipStartMs;
  const skippedMs = Math.max(0, -startMs);
  return {
    startSeconds: Math.max(0, startMs) / MS_PER_SECOND,
    bufferOffsetSeconds: (clipStartMs + skippedMs) / MS_PER_SECOND,
    durationSeconds: Math.max(0, clipEndMs - clipStartMs - skippedMs) / MS_PER_SECOND,
  };
}

export function placementEnd(placement: ClipPlacement): number {
  return placement.startSeconds + placement.durationSeconds;
}

// The start() arguments that play a clip from timeline position `from` (at context time `when`)
// until `until`, or null when nothing of it falls in that window.
export function scheduleClip(
  placement: ClipPlacement,
  from: number,
  when: number,
  until: number = Number.POSITIVE_INFINITY,
): SourceStart | null {
  const end = Math.min(placementEnd(placement), until);
  if (from >= end || placement.startSeconds >= end) {
    return null;
  }
  if (from >= placement.startSeconds) {
    return {
      when,
      offset: placement.bufferOffsetSeconds + (from - placement.startSeconds),
      duration: end - from,
    };
  }
  return {
    when: when + (placement.startSeconds - from),
    offset: placement.bufferOffsetSeconds,
    duration: end - placement.startSeconds,
  };
}

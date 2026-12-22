export interface LoopRegion {
  readonly start: number;
  readonly end: number;
}

export interface PlayingClock {
  readonly contextStart: number;
  readonly positionAtStart: number;
  readonly loop: LoopRegion | null;
}

export interface SourcePlacement {
  readonly offset_seconds: number;
  readonly duration_seconds: number;
}

export interface StartArguments {
  readonly when: number;
  readonly offset: number;
  readonly duration: number;
}

export function isValidLoop(loop: LoopRegion | null): loop is LoopRegion {
  return loop !== null && loop.end > loop.start && loop.start >= 0;
}

export function loopApplies(clock: PlayingClock): boolean {
  return isValidLoop(clock.loop) && clock.positionAtStart < clock.loop.end;
}

export function positionAt(contextTime: number, clock: PlayingClock): number {
  const position = clock.positionAtStart + Math.max(0, contextTime - clock.contextStart);
  const loop = clock.loop;
  if (!loopApplies(clock) || loop === null || position < loop.end) {
    return position;
  }
  const length = loop.end - loop.start;
  return loop.start + ((position - loop.end) % length);
}

export function contextTimeAt(position: number, clock: PlayingClock): number {
  return clock.contextStart + (position - clock.positionAtStart);
}

export function firstLoopWrapAt(clock: PlayingClock): number | null {
  if (!loopApplies(clock) || clock.loop === null) {
    return null;
  }
  return clock.contextStart + (clock.loop.end - clock.positionAtStart);
}

export function scheduleSource(
  placement: SourcePlacement,
  fromPosition: number,
  when: number,
  untilPosition: number = Number.POSITIVE_INFINITY,
): StartArguments | null {
  const sourceStart = placement.offset_seconds;
  const sourceEnd = sourceStart + placement.duration_seconds;
  const windowEnd = Math.min(sourceEnd, untilPosition);
  if (fromPosition >= windowEnd || sourceStart >= windowEnd) {
    return null;
  }
  if (fromPosition >= sourceStart) {
    return { when, offset: fromPosition - sourceStart, duration: windowEnd - fromPosition };
  }
  return {
    when: when + (sourceStart - fromPosition),
    offset: 0,
    duration: windowEnd - sourceStart,
  };
}

// A start that the scheduler reaches late (the main thread stalled past `when`) begins now, later
// into the source and shorter, so it stays on the transport clock and ends where it would have.
export function catchUpStart(start: StartArguments, now: number): StartArguments | null {
  const lag = now - start.when;
  if (lag <= 0) {
    return start;
  }
  if (lag >= start.duration) {
    return null;
  }
  return { when: now, offset: start.offset + lag, duration: start.duration - lag };
}

export function timelineDuration(placements: Iterable<SourcePlacement>): number {
  let end = 0;
  for (const placement of placements) {
    end = Math.max(end, placement.offset_seconds + placement.duration_seconds);
  }
  return end;
}

// Where the timeline begins: 0, or earlier for a take captured from its count-in.
export function timelineStart(placements: Iterable<SourcePlacement>): number {
  let start = 0;
  for (const placement of placements) {
    start = Math.min(start, placement.offset_seconds);
  }
  return start;
}

export function clampPosition(position: number, duration: number, start = 0): number {
  return Math.min(Math.max(start, position), Math.max(0, duration));
}

import { TAKE_NAME_MAX, type Take, type TakeMetadata } from "@barz/shared";

const EDITED = /\s\(edited(?: (\d+))?\)$/u;

// "Take 3" becomes "Take 3 (edited)", then "Take 3 (edited 2)".
export function editedName(name: string): string {
  const match = EDITED.exec(name);
  const base = match === null ? name : name.slice(0, match.index);
  const suffix = match === null ? " (edited)" : ` (edited ${String(Number(match[1] ?? "1") + 1)})`;
  return `${base.slice(0, TAKE_NAME_MAX - suffix.length)}${suffix}`;
}

// A take recorded here can say where its first sample sits. An uploaded one can't, so its file
// starts with the beat and carries the silence before the vocal.
export function startsAnywhere(take: Take): boolean {
  return take.source === "recorded" && take.capture !== null;
}

export interface SavePlan {
  readonly metadata: TakeMetadata;
  // An uploaded file that starts before the beat can only be placed with a nudge after it is saved.
  readonly nudge_ms: number;
}

export function savePlan(take: Take, startMs: number): SavePlan {
  const common = {
    beat_id: take.beat_id,
    role: take.role,
    name: editedName(take.name),
    lyric_scope: take.lyric_scope,
  };
  if (take.source === "recorded" && take.capture !== null) {
    const { latency_ms, latency_source, start_measure } = take.timing;
    return {
      metadata: {
        ...common,
        source: "recorded",
        timing: {
          beat_anchor_ms: startMs + latency_ms,
          latency_ms,
          latency_source: latency_source === "calibrated" ? "calibrated" : "estimated",
          start_measure,
        },
        capture: take.capture,
      },
      nudge_ms: 0,
    };
  }
  return {
    metadata: {
      ...common,
      source: "uploaded",
      timing_hint: take.beat_id === null ? "no_beat" : "starts_with_beat",
    },
    nudge_ms: startMs,
  };
}

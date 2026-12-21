import { TAKE_ROLES, type Take, type TakeRole } from "@barz/shared";

const MS_PER_SECOND = 1000;

export interface LaneTake {
  readonly take_id: string;
  readonly role: TakeRole;
  readonly file_id: string;
  readonly offset_seconds: number;
}

// The take each lane plays on the shell transport: its best take, else its newest ready one
// (the take a new mix would pick), so stacked takes of one verse never sound together.
export function lanePlayback(takes: readonly Take[]): LaneTake[] {
  const playable = takes.filter(
    (take): take is Take & { files: { sync_id: string } } =>
      take.status === "ready" && take.files.sync_id !== null,
  );
  return TAKE_ROLES.flatMap((role) => {
    const lane = playable
      .filter((take) => take.role === role)
      .sort(
        (a, b) => Number(b.is_best) - Number(a.is_best) || b.created_at.localeCompare(a.created_at),
      );
    const chosen = lane[0];
    return chosen === undefined
      ? []
      : [
          {
            take_id: chosen.id,
            role,
            file_id: chosen.files.sync_id,
            offset_seconds: chosen.offset_ms / MS_PER_SECOND,
          },
        ];
  });
}

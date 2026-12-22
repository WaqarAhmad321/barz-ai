import { TAKE_ROLES, type Take, type TakeRole } from "@barz/shared";

const MS_PER_SECOND = 1000;

export interface LaneTake {
  readonly take_id: string;
  readonly role: TakeRole;
  readonly file_id: string;
  readonly offset_seconds: number;
}

const NO_LOCAL_TAKES: ReadonlySet<string> = new Set();

// The file a take plays from: this device's own copy while it has one (a take just kept or
// uploaded plays before the server has processed it), else the server's.
function playableFile(take: Take, local: ReadonlySet<string>): string | null {
  if (take.status !== "failed" && local.has(take.id)) {
    return `local:${take.id}`;
  }
  return take.status === "ready" ? take.files.sync_id : null;
}

export function takeIsPlayable(take: Take, local: ReadonlySet<string>): boolean {
  return playableFile(take, local) !== null;
}

// The take each lane plays on the shell transport: the one being auditioned, else its best take,
// else its newest playable one (the take a new mix would pick), so stacked takes of one verse
// never sound together.
export function lanePlayback(
  takes: readonly Take[],
  local: ReadonlySet<string> = NO_LOCAL_TAKES,
  auditionId: string | null = null,
): LaneTake[] {
  const playable = takes.flatMap((take) => {
    const fileId = playableFile(take, local);
    return fileId === null ? [] : [{ take, file_id: fileId }];
  });
  return TAKE_ROLES.flatMap((role) => {
    const lane = playable
      .filter(({ take }) => take.role === role)
      .sort(
        ({ take: a }, { take: b }) =>
          Number(b.id === auditionId) - Number(a.id === auditionId) ||
          Number(b.is_best) - Number(a.is_best) ||
          b.created_at.localeCompare(a.created_at),
      );
    const chosen = lane[0];
    return chosen === undefined
      ? []
      : [
          {
            take_id: chosen.take.id,
            role,
            file_id: chosen.file_id,
            offset_seconds: chosen.take.offset_ms / MS_PER_SECOND,
          },
        ];
  });
}

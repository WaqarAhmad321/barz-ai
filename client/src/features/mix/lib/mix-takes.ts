import type { Mix, MixTrack, Take } from "@barz/shared";

type MixTracks = Pick<Mix, "tracks">;
type StarrableTake = Pick<Take, "id" | "name" | "role" | "is_best" | "status" | "created_at">;

// Ready takes the mix doesn't use, newest first: what a strip can swap to and what can be added.
export function unusedTakes<T extends Pick<Take, "id" | "status" | "created_at">>(
  mix: MixTracks,
  takes: Iterable<T>,
): T[] {
  const used = new Set(mix.tracks.map((track) => track.take_id));
  return [...takes]
    .filter((take) => take.status === "ready" && !used.has(take.id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export interface StarredOutside {
  readonly take: StarrableTake;
  // The strip it would replace; null adds it, when its role has no strip or several.
  readonly track: MixTrack | null;
}

// Starred takes the mix leaves out: starring a better take never changes the mix by itself.
export function starredOutside(mix: MixTracks, takes: Iterable<StarrableTake>): StarredOutside[] {
  return unusedTakes(mix, takes)
    .filter((take) => take.is_best)
    .map((take) => {
      const [only, ...others] = mix.tracks.filter((track) => track.role === take.role);
      return { take, track: only !== undefined && others.length === 0 ? only : null };
    });
}

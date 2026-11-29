import { z } from "zod";

// Navigation state that tells the studio a song was just created, so it opens the brief.
export const NEW_SONG_STATE = { new_song: true } as const;

const newSongState = z.object({ new_song: z.literal(true) });

export function isNewSongState(state: unknown): boolean {
  return newSongState.safeParse(state).success;
}

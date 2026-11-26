import { z } from "zod";

export const NEW_SONG_INTENT = "new-song";

const shellIntentState = z.object({ intent: z.literal(NEW_SONG_INTENT) });

export const newSongLocationState = { intent: NEW_SONG_INTENT } as const;

export function readsNewSongIntent(state: unknown): boolean {
  return shellIntentState.safeParse(state).success;
}

import { createContext } from "react";
import type { Beat } from "@barz/shared";

// A page that lets the artist hear beats while picking one; null where there is no player.
export interface BeatPreview {
  readonly playing_id: string | null;
  readonly toggle: (beat: Beat) => void;
}

export const BeatPreviewContext = createContext<BeatPreview | null>(null);

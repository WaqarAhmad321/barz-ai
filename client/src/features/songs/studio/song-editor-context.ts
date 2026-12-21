import { createContext, use, type Dispatch } from "react";
import type { SongDetail } from "@barz/shared";
import type { EditorAction, EditorState } from "../editor/editor-state";
import type { AutosaveController } from "../lib/autosave";

export interface SongEditorContextValue {
  readonly song: SongDetail;
  readonly state: EditorState;
  readonly dispatch: Dispatch<EditorAction>;
  readonly autosave: AutosaveController;
  // When the server last confirmed the draft; null before the first save.
  readonly saved_at: Date | null;
  readonly openVersionDialog: () => void;
  readonly openBrief: () => void;
  readonly trackCaret: (caret: { bar_id: string; at: number }) => void;
}

export const SongEditorContext = createContext<SongEditorContextValue | null>(null);

export function useSongEditor(): SongEditorContextValue {
  const value = use(SongEditorContext);
  if (value === null) {
    throw new Error("useSongEditor() needs the song studio around it.");
  }
  return value;
}

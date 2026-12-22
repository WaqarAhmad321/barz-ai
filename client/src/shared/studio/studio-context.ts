import { createContext, use } from "react";
import type { AiTool, Draft, SongDetail } from "@barz/shared";

export type StudioSaveState = "saved" | "unsaved" | "saving" | "offline" | "error";

export interface StudioSelection {
  readonly section_id: string;
  readonly bar_ids: readonly string[];
  readonly texts: readonly string[];
}

export interface CowriterPanelOptions {
  readonly tool_request?: { readonly tool: AiTool; readonly target: StudioSelection };
  // Opens one suggestion's compare view, as a margin note's "See new wording" does.
  readonly suggestion_id?: string;
}

export interface FlowPanelOptions {
  readonly tab?: "flow" | "rhymes";
  readonly query?: string;
}

// client FR-UI-12: what the songs studio shell gives every feature inside a song.
export interface StudioContextValue {
  readonly song_id: string;
  readonly song: SongDetail;
  readonly draft: Draft;
  readonly deferred_draft: Draft;
  readonly revision: number;
  readonly save_state: StudioSaveState;
  flushDraft(): Promise<{ revision: number }>;
  readonly selection: StudioSelection | null;
  setSelection(selection: StudioSelection | null): void;
  adoptServerDraft(next: { draft: Draft; revision: number }, options: { label: string }): void;
  insertIntoBar(barId: string, text: string, at: number): void;
  // Where the caret last was in the editor, for tools that insert at it.
  caret(): { readonly bar_id: string; readonly at: number } | null;
  focusBar(barId: string): void;
  // The shell's sheets, for the progress rail and its Next button.
  openBrief(): void;
  openBeatPicker(): void;
  // Links a beat to the song, or takes it off with null. While the link saves, `saving_beat_id`
  // is the beat being linked (null while one is being taken off); undefined otherwise.
  readonly setBeat: (beatId: string | null) => void;
  readonly saving_beat_id: string | null | undefined;
  openPanel(pane: "cowriter", options?: CowriterPanelOptions): void;
  openPanel(pane: "flow", options?: FlowPanelOptions): void;
  // Where a page shows a running co-writer card on the page itself (the Write page's paper);
  // null on pages without one.
  readonly page_card_target: HTMLElement | null;
  readonly setPageCardTarget: (element: HTMLElement | null) => void;
}

export const StudioContext = createContext<StudioContextValue | null>(null);

export function useStudio(): StudioContextValue {
  const studio = use(StudioContext);
  if (studio === null) {
    throw new Error("useStudio() needs the song studio around it.");
  }
  return studio;
}

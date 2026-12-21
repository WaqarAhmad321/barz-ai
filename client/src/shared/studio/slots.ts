import { createContext, use, type ComponentType } from "react";
import type { AiTool } from "@barz/shared";

export interface BarSlotProps {
  readonly section_id: string;
  readonly bar_id: string;
  readonly text: string;
}

// A tool another feature asked for: the panel opens with its options ready; `request_key`
// changes with every request so the same tool can be asked for twice.
export interface CowriterPaneProps {
  readonly tool_request: { readonly tool: AiTool; readonly request_key: number } | null;
  readonly suggestion_request: { readonly id: string; readonly request_key: number } | null;
}

export interface BeatPickerProps {
  readonly value: string | null;
  readonly onChange: (beatId: string | null) => void;
  readonly onClose: () => void;
}

export interface FlowPaneProps {
  readonly tab: "flow" | "rhymes";
  readonly query: string | null;
  readonly onTabChange: (tab: "flow" | "rhymes") => void;
}

// client FR-UI-12: features fill these without the studio importing them. `LyricAnalyzer` runs
// beside the studio (never around the editor, which would remount it when the chunk loads); `BarDecor` draws a bar's highlights under its
// text; `BarMeta` sits after the bar (syllables, scheme letter); `BarNote` pins margin notes under
// it (the co-writer's feedback); `EditorLegend` heads the sheet (flow strip, rhyme legend);
// `CowriterPane` is the co-writer margin panel.
export interface StudioSlots {
  readonly LyricAnalyzer?: ComponentType;
  readonly BarDecor?: ComponentType<BarSlotProps>;
  readonly BarMeta?: ComponentType<BarSlotProps>;
  readonly BarNote?: ComponentType<BarSlotProps>;
  readonly EditorLegend?: ComponentType;
  readonly FlowPane?: ComponentType<FlowPaneProps>;
  readonly CowriterPane?: ComponentType<CowriterPaneProps>;
  readonly BeatPicker?: ComponentType<BeatPickerProps>;
}

export const StudioSlotsContext = createContext<StudioSlots>({});

export function useStudioSlots(): StudioSlots {
  return use(StudioSlotsContext);
}

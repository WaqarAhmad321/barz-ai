import { createContext, use, type ComponentType } from "react";

export interface BarSlotProps {
  readonly section_id: string;
  readonly bar_id: string;
  readonly text: string;
}

export interface FlowPaneProps {
  readonly tab: "flow" | "rhymes";
  readonly query: string | null;
  readonly onTabChange: (tab: "flow" | "rhymes") => void;
}

// client FR-UI-12: features fill these without the studio importing them. `LyricAnalyzer` runs
// beside the studio (never around the editor, which would remount it when the chunk loads); `BarDecor` draws a bar's highlights under its
// text; `BarMeta` sits after the bar (syllables, scheme letter); `EditorLegend` heads the sheet.
export interface StudioSlots {
  readonly LyricAnalyzer?: ComponentType;
  readonly BarDecor?: ComponentType<BarSlotProps>;
  readonly BarMeta?: ComponentType<BarSlotProps>;
  readonly EditorLegend?: ComponentType;
  readonly FlowPane?: ComponentType<FlowPaneProps>;
}

export const StudioSlotsContext = createContext<StudioSlots>({});

export function useStudioSlots(): StudioSlots {
  return use(StudioSlotsContext);
}

import { useSyncExternalStore } from "react";
import type { BarResult, LyricsAnalysis } from "@barz/shared/engine";

export interface LyricLayerValue {
  readonly analysis: LyricsAnalysis | null;
  readonly bars: ReadonlyMap<string, BarResult>;
  readonly visible: boolean;
  readonly setVisible: (visible: boolean) => void;
  readonly data: "packs" | "rules";
}

type Listener = () => void;

// The analyser writes here and every highlight, the legend and the pane read from here, so
// nothing has to wrap the editor (wrapping it would remount it when this chunk loads).
class LyricLayerStore {
  private value: LyricLayerValue | null = null;
  private readonly listeners = new Set<Listener>();

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  get = (): LyricLayerValue | null => this.value;

  set(value: LyricLayerValue | null): void {
    this.value = value;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export const lyricLayerStore = new LyricLayerStore();

export function useLyricLayer(): LyricLayerValue | null {
  return useSyncExternalStore(lyricLayerStore.subscribe, lyricLayerStore.get, lyricLayerStore.get);
}

export function slotColour(slot: number | null): string | undefined {
  return slot === null ? undefined : `var(--rhyme-${String(slot + 1)})`;
}

export function slotTint(slot: number | null): string | undefined {
  return slot === null ? undefined : `var(--rhyme-${String(slot + 1)}-tint)`;
}

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { BarResult, LyricsAnalysis } from "@barz/shared/engine";
import { z } from "zod";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import { readStored, writeStored } from "@/shared/storage/device-storage";
import { useStudio } from "@/shared/studio/studio-context";
import { engineClient } from "./engine/engine-client";
import { lyricLayerStore } from "./lyric-layer-context";

const VISIBLE_KEY = "barz:rhymes-visible";
const storedFlag = z.enum(["on", "off"]);

// One analysis of the deferred draft serves every bar's highlights, the legend and the pane.
export function LyricAnalyzer() {
  const studio = useStudio();
  const draft = studio.deferred_draft;
  const bpm = studio.song.beat?.bpm ?? null;
  const data = useSyncExternalStore(engineClient.subscribe, engineClient.getData);
  const [analysis, setAnalysis] = useState<LyricsAnalysis | null>(null);
  const [visible, setVisibleState] = useState(
    () => readStored("local", VISIBLE_KEY, storedFlag) !== "off",
  );

  useEffect(() => {
    let current = true;
    engineClient.analyze(draft.sections, bpm).then(
      (result) => {
        if (current) {
          setAnalysis(result);
        }
      },
      (error: unknown) => {
        console.error("The lyric engine failed on this draft.", error);
      },
    );
    return () => {
      current = false;
    };
  }, [draft, bpm, data]);

  const setVisible = useCallback((next: boolean) => {
    setVisibleState(next);
    writeStored("local", VISIBLE_KEY, next ? "on" : "off");
  }, []);

  useShortcut({
    keys: "mod+alt+u",
    scope: "Studio",
    description: "Show or hide rhyme colours",
    handler: () => {
      setVisible(!visible);
    },
  });

  const bars = useMemo(() => {
    const map = new Map<string, BarResult>();
    for (const section of analysis?.sections ?? []) {
      for (const bar of section.bars) {
        map.set(bar.id, bar);
      }
    }
    return map;
  }, [analysis]);

  useEffect(() => {
    lyricLayerStore.set({ analysis, bars, visible, setVisible, data });
  }, [analysis, bars, visible, setVisible, data]);

  useEffect(
    () => () => {
      lyricLayerStore.set(null);
    },
    [],
  );

  return null;
}

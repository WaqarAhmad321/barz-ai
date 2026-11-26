"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { LiveEngine } from "./live-engine";

interface EngineState {
  engine: LiveEngine | null;
  sharpening: boolean;
}

let state: EngineState = { engine: null, sharpening: false };
let started = false;
const listeners = new Set<() => void>();
const SERVER_STATE: EngineState = { engine: null, sharpening: false };

function publish(next: EngineState) {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function start(dataUrl: string | null) {
  const { createLiveEngine, loadLiveEngineData } = await import("./live-engine");
  publish({ engine: createLiveEngine(null), sharpening: dataUrl !== null });
  if (dataUrl === null) return;
  try {
    const data = await loadLiveEngineData(dataUrl);
    publish({ engine: createLiveEngine(data), sharpening: false });
  } catch (error) {
    console.warn("Rhyme data did not load; rhymes stay on the rules alone.", error);
    publish({ engine: state.engine, sharpening: false });
  }
}

function load(dataUrl: string | null) {
  if (started) return;
  started = true;
  void start(dataUrl).catch((error: unknown) => {
    started = false;
    console.warn("The lyric engine did not load.", error);
  });
}

// Loads on first focus, or when the browser is idle after first paint, whichever comes first.
export function useLiveEngine(dataUrl: string | null) {
  const current = useSyncExternalStore(
    subscribe,
    () => state,
    () => SERVER_STATE,
  );

  useEffect(() => {
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(() => {
        load(dataUrl);
      });
      return () => {
        window.cancelIdleCallback(handle);
      };
    }
    const timer = window.setTimeout(() => {
      load(dataUrl);
    }, 1200);
    return () => {
      window.clearTimeout(timer);
    };
  }, [dataUrl]);

  const loadNow = useCallback(() => {
    load(dataUrl);
  }, [dataUrl]);

  return { ...current, load: loadNow };
}

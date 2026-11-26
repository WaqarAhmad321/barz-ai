"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { splitBars } from "./bars";
import { isEngineResponse, type EngineRequest } from "./engine-messages";
import type { LiveEngine } from "./live-engine";
import type { AnalyzedBar } from "./marks";

const IDLE_FALLBACK_MS = 1200;

export interface PackedEngine {
  analyze: (bars: readonly string[], bpm: number | null) => Promise<AnalyzedBar[]>;
}

interface EngineState {
  rules: LiveEngine | null;
  packed: PackedEngine | null;
  sharpening: boolean;
}

const SERVER_STATE: EngineState = { rules: null, packed: null, sharpening: false };
let state: EngineState = SERVER_STATE;
let started = false;
const listeners = new Set<() => void>();

function publish(next: Partial<EngineState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function startWorker(dataUrl: string) {
  const worker = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" });
  const pending = new Map<number, (bars: AnalyzedBar[]) => void>();
  let nextId = 0;
  const send = (request: EngineRequest) => {
    worker.postMessage(request);
  };
  const packed: PackedEngine = {
    analyze: (bars, bpm) =>
      new Promise((resolve) => {
        nextId += 1;
        pending.set(nextId, resolve);
        send({ type: "analyze", id: nextId, bars, bpm });
      }),
  };

  worker.addEventListener("message", (event: MessageEvent<unknown>) => {
    const response = event.data;
    if (!isEngineResponse(response)) return;
    switch (response.type) {
      case "ready":
        publish({ packed, sharpening: false });
        return;
      case "failed":
        console.warn(
          `Rhyme data did not load; rhymes stay on the rules alone. ${response.message}`,
        );
        publish({ sharpening: false });
        worker.terminate();
        return;
      case "result":
        pending.get(response.id)?.(response.bars);
        pending.delete(response.id);
        return;
    }
  });
  send({ type: "load", url: dataUrl });
}

async function start(dataUrl: string | null) {
  const { createRulesEngine } = await import("./live-engine");
  publish({ rules: createRulesEngine(), sharpening: dataUrl !== null });
  if (dataUrl !== null) startWorker(dataUrl);
}

function load(dataUrl: string | null) {
  if (started) return;
  started = true;
  start(dataUrl).catch((error: unknown) => {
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
    }, IDLE_FALLBACK_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [dataUrl]);

  const loadNow = useCallback(() => {
    load(dataUrl);
  }, [dataUrl]);

  return { ...current, load: loadNow };
}

interface PackedResult {
  key: string;
  bars: AnalyzedBar[];
}

// The rules answer on the keystroke; the packs' answer replaces it a moment later, bar by bar,
// wherever that bar's text is still what the packs analysed.
export function useBarAnalysis(dataUrl: string | null, text: string, bpm: number | null) {
  const live = useLiveEngine(dataUrl);
  const { rules, packed } = live;
  const key = `${String(bpm)}\n${text}`;
  const [packedResult, setPackedResult] = useState<PackedResult | null>(null);

  const rulesBars = useMemo(
    () => (rules ? rules.analyze(splitBars(text), bpm) : null),
    [rules, text, bpm],
  );

  useEffect(() => {
    if (!packed) return;
    let current = true;
    void packed.analyze(splitBars(text), bpm).then((bars) => {
      if (current) setPackedResult({ key, bars });
    });
    return () => {
      current = false;
    };
  }, [packed, text, bpm, key]);

  const analysis = useMemo(() => {
    if (!packedResult) return rulesBars;
    if (packedResult.key === key) return packedResult.bars;
    if (!rulesBars) return null;
    return rulesBars.map((bar, index) => {
      const fromPacks = packedResult.bars[index];
      return fromPacks?.text === bar.text ? fromPacks : bar;
    });
  }, [packedResult, rulesBars, key]);

  return { analysis, sharpening: live.sharpening, load: live.load };
}

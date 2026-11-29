import {
  createEngine,
  loadEngineData,
  type AnalysisCache,
  type Engine,
  type LyricsAnalysis,
} from "@barz/shared/engine";
import type { EngineRequest, EngineResponse, EngineStatus } from "./protocol";

// The packs are one file built into shared/data/dist; its name carries the data hash.
const bundles = import.meta.glob<string>("../../../../../shared/data/dist/engine-data.*.txt", {
  query: "?url",
  import: "default",
  eager: true,
});

// Rules answer at once; the packs replace them when they arrive (FR-LYR-19 "while packs load").
let engine: Engine = createEngine();
let cache: AnalysisCache = engine.createAnalysisCache();
let previous: LyricsAnalysis | null = null;

async function loadPacks(): Promise<void> {
  const url = Object.values(bundles)[0];
  if (url === undefined) {
    return;
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`The rhyme dictionary failed to load (${String(response.status)}).`);
  }
  engine = createEngine(loadEngineData(await response.text()));
  cache = engine.createAnalysisCache();
  const status: EngineStatus = { kind: "status", data: "packs" };
  self.postMessage(status);
}

const ready = loadPacks().catch((error: unknown) => {
  console.error(error);
});

function answer(request: EngineRequest): EngineResponse {
  if (request.kind === "analyze") {
    const analysis = engine.analyzeLyrics(
      { sections: request.sections },
      { bpm: request.bpm, cache, previous },
    );
    previous = analysis;
    return { id: request.id, kind: "analyze", analysis };
  }
  return {
    id: request.id,
    kind: "rhymes",
    result: engine.findRhymes(request.query, request.options),
  };
}

self.onmessage = (event: MessageEvent<EngineRequest>) => {
  const request = event.data;
  // Finder results need the packs; analysis can start on rules and refresh later.
  const run = request.kind === "rhymes" ? ready : Promise.resolve();
  void run.then(() => {
    try {
      self.postMessage(answer(request));
    } catch (error) {
      const failure: EngineResponse = {
        id: request.id,
        kind: "error",
        message: error instanceof Error ? error.message : "The lyric engine failed.",
      };
      self.postMessage(failure);
    }
  });
};

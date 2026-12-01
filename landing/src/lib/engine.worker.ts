import { createEngine, loadEngineData, type Engine } from "@barz/shared/engine";
import { isEngineRequest, type EngineResponse } from "./engine-messages";
import { analyzeBars } from "./rhymes";

// Parsing the packs takes a quarter of a second on a fast machine, so it never runs on the page's thread.
let engine: Engine | null = null;

function reply(response: EngineResponse) {
  postMessage(response);
}

async function load(url: string) {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Rhyme data request failed with ${String(response.status)}.`);
    engine = createEngine(loadEngineData(await response.text()));
    reply({ type: "ready" });
  } catch (error) {
    reply({ type: "failed", message: error instanceof Error ? error.message : String(error) });
  }
}

addEventListener("message", (event: MessageEvent<unknown>) => {
  const request = event.data;
  if (!isEngineRequest(request)) return;
  if (request.type === "load") {
    void load(request.url);
    return;
  }
  if (!engine) return;
  reply({ type: "result", id: request.id, bars: analyzeBars(engine, request.bars, request.bpm) });
});

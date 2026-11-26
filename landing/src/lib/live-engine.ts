import { createEngine, loadEngineData, type EngineData } from "@barz/shared/engine";
import type { AnalyzedBar } from "./marks";
import { analyzeBars } from "./rhymes";

export interface LiveEngine {
  analyze: (bars: readonly string[], bpm: number | null) => AnalyzedBar[];
}

export function createLiveEngine(data: EngineData | null): LiveEngine {
  const engine = createEngine(data);
  return { analyze: (bars, bpm) => analyzeBars(engine, bars, bpm) };
}

export async function loadLiveEngineData(url: string): Promise<EngineData> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Rhyme data request failed with ${response.status}.`);
  return loadEngineData(await response.text());
}

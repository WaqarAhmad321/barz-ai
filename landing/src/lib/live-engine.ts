import { createEngine } from "@barz/shared/engine";
import type { AnalyzedBar } from "./marks";
import { analyzeBars } from "./rhymes";

export interface LiveEngine {
  analyze: (bars: readonly string[], bpm: number | null) => AnalyzedBar[];
}

export function createRulesEngine(): LiveEngine {
  const engine = createEngine(null);
  return { analyze: (bars, bpm) => analyzeBars(engine, bars, bpm) };
}

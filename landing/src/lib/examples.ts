import type { Engine } from "@barz/shared/engine";
import { analyzeBars } from "./rhymes";
import type { ExampleStep, ExampleTrack } from "./typing";

const WORD_CHARACTER = /[\p{L}\p{N}'’]/u;

function wordEnds(text: string): number[] {
  const ends: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const here = text.charAt(index);
    const next = text.charAt(index + 1);
    if (WORD_CHARACTER.test(here) && !WORD_CHARACTER.test(next)) ends.push(index + 1);
  }
  return ends;
}

// Each step is the engine's answer for the bars typed so far, so a mark lights the moment the
// engine would mark it while someone types.
export function exampleTrack(engine: Engine, bars: readonly string[]): ExampleTrack {
  const text = bars.join("\n");
  const steps: ExampleStep[] = wordEnds(text).map((at) => ({
    at,
    bars: analyzeBars(engine, text.slice(0, at).split("\n"), null),
  }));
  return { text, steps };
}

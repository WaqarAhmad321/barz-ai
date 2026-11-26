import { describe, expect, it } from "vitest";
import {
  makeContext,
  phraseOf,
  pronounceIn,
  verdictIn,
  type EngineContext,
  type Phrase,
} from "../../src/engine/context.js";
import { loadPacks } from "./helpers.js";

function phraseIn(context: EngineContext, word: string): Phrase {
  return phraseOf([pronounceIn(context, word, "ru")], word);
}

describe("verdict memo across a phrase id reset", () => {
  it("does not hand one pair's verdict to another when the reset lands between the two id lookups", () => {
    const data = loadPacks();
    const fresh = makeContext(data);
    const tight = makeContext(data, 3);
    const ask = (context: EngineContext, a: string, b: string) =>
      verdictIn(context, phraseIn(context, a), phraseIn(context, b));
    ask(tight, "dil", "raat");
    ask(tight, "baat", "mil");
    for (const [a, b] of [
      ["dil", "mil"],
      ["raat", "mil"],
      ["baat", "dil"],
      ["baat", "raat"],
    ] as const)
      expect(ask(tight, a, b), `${a}/${b}`).toEqual(ask(fresh, a, b));
    expect(ask(tight, "baat", "mil").kind).not.toBe("perfect");
  });
});

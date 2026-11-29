import { describe, expect, it } from "vitest";
import { createEngine } from "../../src/engine/index.js";
import { loadPacks } from "./helpers.js";

const engine = createEngine(loadPacks());

function langOf(bar: string, word: string): string | undefined {
  const tokens = engine.tokenize(bar);
  const labels = engine.detectLanguage(tokens);
  const index = tokens.findIndex((token) => token.kind === "word" && token.norm === word);
  return labels[index]?.lang;
}

describe("hay is decided by its neighbours", () => {
  it.each(["make hay while the sun shines", "rolling in the hay"])(
    "tags hay as en in %s",
    (bar) => {
      expect(langOf(bar, "hay")).toBe("en");
      expect(langOf(bar, "the")).toBe("en");
    },
  );

  it("tags hay as ru in a Roman Urdu bar", () => {
    expect(langOf("yeh sach hay", "hay")).toBe("ru");
  });
});

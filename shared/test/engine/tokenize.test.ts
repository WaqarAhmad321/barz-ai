import { describe, expect, it } from "vitest";
import { detectScript, pronounce, syllables, tokenize } from "../../src/engine/index.js";
import { collapseRepeats, normalizeWord } from "../../src/engine/normalize.js";
import { urduScriptSyllables } from "../../src/engine/script.js";

const words = (bar: string): string[] =>
  tokenize(bar)
    .filter((token) => token.kind === "word")
    .map((token) => token.norm);

describe("script detection (FR-LYR-01)", () => {
  it("classes bars as latin, urdu, mixed or none", () => {
    expect(detectScript("Dil mein aag hai")).toBe("latin");
    expect(detectScript("شہر کی روشنی")).toBe("urdu");
    expect(detectScript("Neon signs ke neeche شہر")).toBe("mixed");
    expect(detectScript("123 !! ... ")).toBe("none");
    expect(detectScript("")).toBe("none");
  });

  it("classes each token of a mixed bar on its own", () => {
    const tokens = tokenize("Neon signs ke neeche شہر");
    expect(tokens.map((token) => token.script)).toEqual([
      "latin",
      "latin",
      "latin",
      "latin",
      "urdu",
    ]);
  });
});

describe("tokenising (FR-LYR-02)", () => {
  it("treats curly and straight apostrophes as one token", () => {
    expect(words("I’m here")).toEqual(["i'm", "here"]);
    expect(words("I'm here")).toEqual(["i'm", "here"]);
  });

  it("collapses emphasis to two letters while offsets cover the original", () => {
    const [token] = tokenize("pyaaaar");
    expect(token?.norm).toBe("pyaar");
    expect([token?.start, token?.end]).toEqual([0, 7]);
    expect(normalizeWord("nooo")).toBe("noo");
    expect(collapseRepeats("yaaaaar")).toBe("yaar");
  });

  it("attaches the izafat -e- to the word before and splits other compounds", () => {
    expect(words("dil-e-nadaan")).toEqual(["dil-e", "nadaan"]);
    expect(tokenize("dil-e-nadaan")[0]).toMatchObject({ izafat: true, text: "dil-e" });
    expect(syllables("dil-e").count).toBe(2);
    expect(words("double-time flow")).toEqual(["double", "time", "flow"]);
  });

  it("keeps numerals, emoji, hashtags and handles as tokens with no sound", () => {
    const tokens = tokenize("100 bars 🔥 #desirap @barz");
    expect(tokens.map((token) => token.kind)).toEqual(["number", "word", "emoji", "tag", "tag"]);
    expect(syllables("100 bars 🔥 #desirap").count).toBe(1);
  });

  it("drops zero-width and direction marks and folds homoglyphs, keeping offsets on the original text", () => {
    const text = `p\u200Byaar d\u0456l`;
    const tokens = tokenize(text);
    expect(tokens.map((token) => token.norm)).toEqual(["pyaar", "dil"]);
    expect(tokens.map((token) => text.slice(token.start, token.end))).toEqual([
      `p\u200Byaar`,
      `d\u0456l`,
    ]);
    expect(words("\u202Bshor\u202C")).toEqual(["shor"]);
  });

  it("normalises accents and full-width letters before lookup", () => {
    expect(words("Pyäär ｙａａｒ")).toEqual(["pyaar", "yaar"]);
  });

  it("gives an empty bar no tokens and no syllables", () => {
    expect(tokenize("")).toEqual([]);
    expect(syllables("   ").count).toBe(0);
  });

  it("walks a long adversarial bar in linear time", () => {
    const hostile = `${"a-".repeat(2000)}${"'".repeat(2000)}${"x".repeat(5000)}`;
    const started = performance.now();
    tokenize(hostile);
    expect(performance.now() - started).toBeLessThan(200);
  });
});

describe("Urdu-script letters (§7.6)", () => {
  it("reads written long vowels, the noon ghunna and final bari ye", () => {
    const [word] = pronounce("ہیں", "ur");
    expect(word?.estimated).toBe(true);
    expect(word?.source).toBe("script");
    expect(urduScriptSyllables("ہیں").at(-1)).toMatchObject({ nucleus: "II", nasal: true });
    expect(urduScriptSyllables("پیار").at(-1)).toMatchObject({ nucleus: "AA", coda: ["R"] });
    expect(urduScriptSyllables("سارے").at(-1)?.nucleus).toBe("E");
  });

  it("estimates syllables for an Urdu-script bar", () => {
    const result = syllables("شہر کی روشنی");
    expect(result.estimated).toBe(true);
    expect(result.count).toBeGreaterThanOrEqual(4);
  });
});

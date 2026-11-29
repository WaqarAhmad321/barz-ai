import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isBlockedWord } from "../../src/engine/data.js";
import { createEngine } from "../../src/engine/index.js";
import { loadPacks } from "./helpers.js";

const data = loadPacks();
const engine = createEngine(data);
/** About 500 finder calls; a loaded machine needs more than the default five seconds. */
const SCAN_TIMEOUT_MS = 60_000;
const BLOCKLIST = fileURLToPath(new URL("../../data/blocklist.tsv", import.meta.url));

const QUERIES = [
  ..."jeet dil yaar raat baat jaan kaam naam pyaar gaana bigger dig rich more go show flow kudi munda sohni thi gandi bandi mandi aandhi chaar maar aar kaar trigger figure hunt punt front lut gut shut".split(
    " ",
  ),
  ..."bags rags doors floors nuts huts kutiya putiya bandu dandu panjar galla halla haseena naseena mushra lagi jaana dukhi riches ditch purani aami mutti sutti fake seen chhutiya".split(
    " ",
  ),
  ..."tags flags drags hoes rows nose goes runt stunt witch switch glitch lust dust must fire wire hire sore war car star bar tar raw law saw".split(
    " ",
  ),
  ..."pandu tandu landu sandi randi kandi gandu chandi khandi hara mara jari bari sari kari tari dalli galli khali naseeb hijri sijra mijra khudra mudra".split(
    " ",
  ),
];

describe("slur and sexual-insult filter (blocklist.tsv)", () => {
  it("is marked for the owner's review and lists every reviewed slur", () => {
    const text = readFileSync(BLOCKLIST, "utf8");
    expect(text.split("\n")[0]).toContain("PENDING OWNER REVIEW");
    for (const word of [
      "fags",
      "whores",
      "bitch",
      "bitches",
      "sluts",
      "pussies",
      "gandu",
      "kanjar",
      "kanjari",
      "khusra",
      "chutiya",
      "harami",
      "kamina",
      "kamine",
      "hijra",
      "dalla",
    ])
      expect(isBlockedWord(word, data), word).toBe(true);
  });

  it("matches after normalisation and through lexicon spelling variants", () => {
    expect(isBlockedWord("BITCHES", data)).toBe(true);
    expect(isBlockedWord("wh\u043eres", data)).toBe(true);
    expect(isBlockedWord(" Kanjari ", data)).toBe(true);
    const chutiyaVariants = data.variantsOf.get("chutiya") ?? [];
    for (const variant of chutiyaVariants) expect(isBlockedWord(variant, data), variant).toBe(true);
  });

  it("never blocks an innocent word that only contains or resembles one", () => {
    for (const word of [
      "haram",
      "hijri",
      "kutta",
      "bags",
      "doors",
      "rich",
      "ditch",
      "dal",
      "galla",
      "kami",
      "hara",
      "class",
      "grape",
      "drape",
      "scrape",
      "shitake",
      "bitcoin",
      "cocktail",
    ])
      expect(isBlockedWord(word, data), word).toBe(false);
  });

  it(
    "keeps every blocked word out of the finder for a broad sample of queries",
    () => {
      const offered: string[] = [];
      for (const query of QUERIES) {
        for (const filter of ["all", "perfect", "slant", "multi"] as const) {
          for (const candidate of engine.findRhymes(query, { filter, limit: 200 }).candidates) {
            if (isBlockedWord(candidate.text, data)) offered.push(`${query}: ${candidate.text}`);
          }
        }
      }
      expect(offered).toEqual([]);
    },
    SCAN_TIMEOUT_MS,
  );

  it("still pronounces and scores a blocked word the artist writes", () => {
    expect(engine.pronounce("bitch").length).toBeGreaterThan(0);
    expect(engine.scoreRhyme("bitch", "rich").kind).toBe("perfect");
  });

  it("suggests no headword that has a blocked spelling variant, except the reviewed allowlist", () => {
    const allowed = new Set(
      readFileSync(BLOCKLIST, "utf8")
        .split("\n")
        .map((line) => line.split("\t"))
        .filter(([, lang]) => lang === "allow")
        .map(([word]) => word),
    );
    expect([...allowed].sort()).toEqual(["chooda", "dala", "hijri", "kutte"]);
    const suggested = new Set(
      [...data.index.buckets.values()].flatMap((words) => words.map((word) => word.text)),
    );
    const offered: string[] = [];
    for (const [headword, variants] of data.variantsOf) {
      if (allowed.has(headword) || !variants.some((variant) => data.blocked.has(variant))) continue;
      if (suggested.has(headword)) offered.push(headword);
    }
    expect(offered).toEqual([]);
  });
});

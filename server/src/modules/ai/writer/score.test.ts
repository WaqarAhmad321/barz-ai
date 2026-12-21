import type { Engine } from "@barz/shared/engine";
import { beforeAll, describe, expect, it } from "vitest";
import { lyricEngine } from "../../../core/text/lyric-engine.js";
import { rhymeFamilies, seedWords } from "./families.js";
import {
  RHYME_PASS,
  acceptRewrite,
  combinedScore,
  draftEngineScore,
  fillersIn,
  rankDrafts,
  scoreLines,
  syllableFit,
  syllableTarget,
  weakestBars,
} from "./score.js";

let engine: Engine;

beforeAll(async () => {
  engine = await lyricEngine();
});

const BARS = [
  "Seene mein aag hai, aankhon mein khwaab hai",
  "Har ek qadam pe mera apna hisaab hai",
  "Galiyon ka shor mera pehla saaz hai",
  "Mic pe jo bola woh meri awaaz hai",
];

const PROSE = [
  "Main subah utha aur phir college gaya tha",
  "Wahan mera dost mila aur phir baat hui thi",
  "Phir hum ghar aaye aur khana khaya tha",
  "Raat ko main so gaya aur phir subah hui thi",
];

describe("bar scorer", () => {
  it("finds the QB-00 narration fillers", () => {
    expect(fillersIn("Phir woh aayi aur phir keh rahi thi")).toEqual([
      "aur phir",
      "keh rahi thi",
      "phir",
    ]);
    expect(fillersIn("Seene mein aag hai")).toEqual([]);
  });

  it("scores syllable fit against the target", () => {
    expect(syllableFit(12, 12)).toBe(1);
    expect(syllableFit(6, 12)).toBe(0.5);
    expect(syllableFit(30, 12)).toBe(0);
    expect(syllableFit(9, null)).toBe(1);
  });

  it("passes rhymed couplets across a held radif and fails prose", () => {
    const bars = scoreLines(engine, "verse", BARS, 11);
    const prose = scoreLines(engine, "verse", PROSE, 11);
    expect(bars.map((bar) => bar.bar)).toEqual([1, 2, 3, 4]);
    expect(bars.every((bar) => bar.parts.rhyme >= RHYME_PASS)).toBe(true);
    expect(prose.every((bar) => bar.parts.prose < 1)).toBe(true);
    expect(draftEngineScore(bars, 4)).toBeGreaterThan(draftEngineScore(prose, 4));
  });

  it("charges a draft for the wrong number of bars", () => {
    const bars = scoreLines(engine, "verse", BARS, 11);
    expect(draftEngineScore(bars, 8)).toBeCloseTo(draftEngineScore(bars, 4) / 2, 2);
    expect(draftEngineScore([], 4)).toBe(0);
  });

  it("counts repeated words against a verse but not a hook", () => {
    const line = ["Jeet pe, jeet pe, sab ki nazar jeet pe", "Mera naam likha hai har ek street pe"];
    const verse = scoreLines(engine, "verse", line, 10);
    const hook = scoreLines(engine, "hook", line, 10);
    expect(verse[0]?.parts.repetition).toBeLessThan(1);
    expect(hook[0]?.total).not.toBe(verse[0]?.total);
  });
});

describe("ranking and rewrites", () => {
  it("combines engine and judge evenly, engine alone without a judge", () => {
    expect(combinedScore(0.8, 0.4)).toBe(0.6);
    expect(combinedScore(0.8, null)).toBe(0.8);
  });

  it("ranks by total, then engine, then the earlier draft", () => {
    const ranked = rankDrafts([
      { index: 0, total: 0.6, engine: 0.5 },
      { index: 1, total: 0.6, engine: 0.7 },
      { index: 2, total: 0.9, engine: 0.2 },
      { index: 3, total: 0.6, engine: 0.7 },
    ]);
    expect(ranked.map((draft) => draft.index)).toEqual([2, 1, 3, 0]);
  });

  it("picks two to four of the weakest bars, none when all are strong", () => {
    const strong = [1, 2, 3].map((bar) => ({ bar, engine: 0.9, judge: 0.9 }));
    expect(weakestBars(strong)).toEqual([]);
    const oneWeak = [
      { bar: 1, engine: 0.9, judge: 0.9 },
      { bar: 2, engine: 0.2, judge: 0.1 },
      { bar: 3, engine: 0.8, judge: 0.7 },
    ];
    expect(weakestBars(oneWeak)).toEqual([2, 3]);
    const allWeak = [1, 2, 3, 4, 5, 6].map((bar) => ({ bar, engine: bar / 20, judge: null }));
    expect(weakestBars(allWeak)).toEqual([1, 2, 3, 4]);
  });

  it("keeps a rewrite only when the bar rises and the couplet still rhymes", () => {
    const lines = [BARS[0] ?? "", "Main ghar gaya aur phir so gaya tha"];
    expect(acceptRewrite(engine, "verse", lines, 1, BARS[1] ?? "", 11)).toBe(true);
    expect(acceptRewrite(engine, "verse", BARS, 1, "Main ghar gaya aur phir so gaya tha", 11)).toBe(
      false,
    );
  });
});

describe("plan inputs", () => {
  it("seeds from the draft's end words first, then the brief, without stopwords", () => {
    const seeds = seedWords({
      title: "Jeet Pe",
      theme: "the grind from the street",
      story: null,
      bars: ["Haar ke baad hi milti hai khushi jeet", "Mohalle se seedha top floor"],
    });
    expect(seeds.slice(0, 2)).toEqual(["floor", "jeet"]);
    expect(seeds).toContain("grind");
    expect(seeds).not.toContain("the");
  });

  it("builds one engine family per end sound, with real candidates", () => {
    const families = rhymeFamilies(engine, ["khwaab", "hisaab", "dil"]);
    expect(families.length).toBeGreaterThan(0);
    expect(new Set(families.map((family) => family.key)).size).toBe(families.length);
    for (const family of families) {
      expect(family.words.length).toBeGreaterThanOrEqual(3);
      expect(family.words).not.toContain(family.seed);
    }
  });

  it("takes the syllable target from the draft, else the BPM", () => {
    expect(syllableTarget("verse", 90, null)).toBe(12);
    expect(syllableTarget("verse", null, null)).toBe(12);
    expect(syllableTarget("verse", 90, 14.4)).toBe(14);
    expect(syllableTarget("verse", 200, null)).toBe(8);
    expect(syllableTarget("hook", 90, null)).toBe(10);
  });
});

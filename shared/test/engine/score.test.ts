import { describe, expect, it } from "vitest";
import { createEngine, pronounce, scoreRhyme } from "../../src/engine/index.js";
import { fromArpabet } from "../../src/engine/english.js";
import { isRhyme } from "../../src/engine/score.js";
import { RARE_RANK, consonantSimilarity, vowelSimilarity } from "../../src/engine/weights.js";
import { tailClass } from "../../src/engine/families.js";
import { romanUrduRules } from "../../src/engine/ru-rules.js";
import { english, fixtureRows, loadPacks, respelled } from "./helpers.js";

const ru = (word: string) => pronounce(word, "ru");
const packs = createEngine(loadPacks());

describe("rhyme kinds (FR-LYR-07, §7.3)", () => {
  it("naam/kaam is a perfect one-syllable rhyme", () => {
    expect(scoreRhyme(ru("naam"), ru("kaam"))).toMatchObject({
      kind: "perfect",
      chain: 1,
      score: 1,
    });
  });

  it("zindagi/bandagi is perfect with a two-syllable chain", () => {
    expect(scoreRhyme(ru("zindagi"), ru("bandagi"))).toMatchObject({ kind: "perfect", chain: 2 });
  });

  it("money/kahani chains two syllables: a perfect -ni and a slant mo/haa before it", () => {
    const result = scoreRhyme(english("money", "M AH1 N IY0"), respelled("kahani", "ka.haa.nee"));
    expect(result).toMatchObject({ kind: "perfect", chain: 2 });
    expect(result.score).toBeLessThan(1);
  });

  it("karna/dekhna is weak and suffix-only; karna/marna is a perfect chain", () => {
    expect(scoreRhyme(ru("karna"), ru("dekhna"))).toMatchObject({ kind: "weak" });
    expect(scoreRhyme(ru("karna"), ru("dekhna")).flags).toContain("suffix_only");
    expect(scoreRhyme(ru("karna"), ru("marna"))).toMatchObject({ kind: "perfect", chain: 2 });
  });

  it("the same word is identical and never counts as a rhyme", () => {
    const result = scoreRhyme(ru("dil"), ru("dil"));
    expect(result.kind).toBe("identical");
    expect(isRhyme(result)).toBe(false);
  });

  it("the same headword in two spellings is identical (pyar, pyaar, piyar)", () => {
    expect(packs.scoreRhyme("pyar", "pyaar").kind).toBe("identical");
    expect(packs.scoreRhyme("piyar", "pyaar").kind).toBe("identical");
    expect(packs.soundKey("piyar")).toBe("pyAAr");
  });

  it("bhai/high is at least slant through the diphthong rule", () => {
    expect(isRhyme(scoreRhyme(respelled("bhai", "bhaa.ee"), english("high", "HH AY1")))).toBe(true);
    expect(isRhyme(packs.scoreRhyme("bhai", "high"))).toBe(true);
  });

  it("street/jeet is perfect across languages; pain/chain (peace) is at least slant", () => {
    expect(scoreRhyme(english("street", "S T R IY1 T"), ru("jeet")).kind).toBe("perfect");
    expect(isRhyme(scoreRhyme(english("pain", "P EY1 N"), ru("chain")))).toBe(true);
  });

  it("an unstressed English ending alone is at most weak (water/brother)", () => {
    const result = scoreRhyme(
      english("water", "W AO1 T ER0"),
      english("brother", "B R AH1 DH ER0"),
    );
    expect(result.kind).toBe("weak");
    expect(result.flags).toContain("unstressed_only");
    expect(scoreRhyme(english("money", "M AH1 N IY0"), english("honey", "HH AH1 N IY0")).kind).toBe(
      "perfect",
    );
  });

  it("same vowel with an unrelated coda is assonance, not a rhyme (deal/jeet, naam/kaat)", () => {
    const dealJeet = scoreRhyme(english("deal", "D IY1 L"), ru("jeet"));
    expect(dealJeet.kind).toBe("assonance");
    expect(isRhyme(dealJeet)).toBe(false);
    expect(isRhyme(scoreRhyme(ru("naam"), ru("kaat")))).toBe(false);
  });

  it("a two-syllable chain of assonance counts as a rhyme", () => {
    const result = scoreRhyme(ru("baadal"), ru("kaagaz"));
    expect(result).toMatchObject({ kind: "assonance", chain: 2 });
    expect(isRhyme(result)).toBe(true);
    expect(isRhyme(scoreRhyme(ru("dal"), ru("gaz")))).toBe(false);
  });

  it("onsets never count: phir rhymes with fir, saath with haath", () => {
    expect(scoreRhyme(ru("phir"), ru("fir")).kind).toBe("perfect");
    expect(scoreRhyme(ru("saath"), ru("haath")).kind).toBe("perfect");
  });

  it("explains the match in plain words", () => {
    expect(scoreRhyme(english("street", "S T R IY1 T"), ru("jeet")).explain).toBe("matches -eet");
    expect(scoreRhyme(ru("karna"), ru("dekhna")).explain).toContain("only the ending");
  });

  it("chains are capped at four syllables", () => {
    expect(scoreRhyme(ru("mohabbatein"), ru("mohabbatein")).chain).toBeLessThanOrEqual(4);
  });
});

describe("similarity tables (§7.3)", () => {
  it("keeps vowel pairs symmetric with the drafted values", () => {
    expect(vowelSimilarity("A", "AA")).toBe(0.75);
    expect(vowelSimilarity("AA", "A")).toBe(0.75);
    expect(vowelSimilarity("E", "AE")).toBe(0.85);
    expect(vowelSimilarity("O", "AU")).toBe(0.85);
    expect(vowelSimilarity("AE", "AA")).toBe(0.45);
    expect(vowelSimilarity("I", "UU")).toBe(0.2);
  });

  it("scores coda consonants by voicing, place and class", () => {
    expect(consonantSimilarity("T", "D")).toBe(0.8);
    expect(consonantSimilarity("K", "X")).toBe(0.8);
    expect(consonantSimilarity("M", "N")).toBe(0.7);
    expect(consonantSimilarity("P", "K")).toBe(0.65);
    expect(consonantSimilarity("L", "R")).toBe(0.5);
    expect(consonantSimilarity("L", "T")).toBe(0.1);
  });

  it("maps ARPAbet into the shared set: ER is A+R, W is V, primary stress is kept", () => {
    expect(fromArpabet("W ER1 D")?.map(({ phone, stress }) => `${phone}${stress}`)).toEqual([
      "V0",
      "A1",
      "R0",
      "D0",
    ]);
    expect(fromArpabet("S T R IY1 T")?.map(({ phone }) => phone)).toEqual([
      "S",
      "T",
      "R",
      "II",
      "T",
    ]);
    expect(fromArpabet("Q X")).toBeNull();
  });
});

describe("English sources (FR-LYR-05)", () => {
  it("pronounces pack words from CMUdict, overrides from the hand list and unknown words by letter-to-sound", () => {
    expect(packs.pronounce("street", "en")[0]).toMatchObject({ source: "cmudict", key: "str'IIt" });
    expect(packs.pronounce("skrrt", "en")[0]?.source).toBe("override");
    expect(packs.pronounce("drillin", "en")[0]?.source).toBe("g2p");
    expect(createEngine().pronounce("skrrt", "en")[0]).toMatchObject({
      source: "g2p",
      estimated: true,
    });
  });

  it("maps desi spellings of English to English pronunciations (lyf, luv)", () => {
    expect(packs.pronounce("luv")[0]).toMatchObject({
      lang: "en",
      source: "shorthand",
      headword: "love",
    });
    expect(packs.scoreRhyme("lyf", "knife").kind).toBe("perfect");
  });

  it("returns the second language's reading for a word both packs know (sun)", () => {
    const readings = packs.pronounce("sun");
    expect(readings.map((reading) => reading.lang).sort()).toEqual(["en", "ru"]);
  });
});

describe("perfect means an identical rhyme tail", () => {
  it("never calls a pair perfect unless the last vowel and coda match after normalising", () => {
    for (const [a = "", b = ""] of fixtureRows("rhyme-pairs.tsv")) {
      const result = packs.scoreRhyme(a, b);
      if (result.kind !== "perfect") continue;
      const endings = (word: string) => packs.pronounce(word).map((pron) => pron.syllables.at(-1));
      const identicalTail = endings(a).some((left) =>
        endings(b).some((right) => {
          if (left === undefined || left.nucleus !== right?.nucleus) return false;
          const nasalAgainstN =
            (left.nasal && right.coda.join() === "N") || (right.nasal && left.coda.join() === "N");
          return nasalAgainstN || left.coda.join() === right.coda.join();
        }),
      );
      expect(identicalTail, `${a}/${b}`).toBe(true);
    }
    expect(scoreRhyme(ru("yaar"), ru("aad")).kind).not.toBe("perfect");
  });

  it("offers no finder word for yaar whose spelling ends on another sound", () => {
    const candidates = packs.findRhymes("yaar", { limit: 200 }).candidates;
    const texts = candidates.map((candidate) => candidate.text);
    expect(texts).not.toContain("aad");
    expect(texts).not.toContain("taad");
    for (const candidate of candidates.filter(
      (item) => item.kind === "perfect" && item.lang === "ru",
    )) {
      expect(tailClass(romanUrduRules(candidate.text).syllables), candidate.text).toBe("aa|r");
    }
  });

  it("ranks rare words below common ones for jeet, where words past rank 10,000 appear", () => {
    const candidates = packs.findRhymes("jeet", { limit: 200 }).candidates;
    const texts = candidates.map((candidate) => candidate.text);
    expect(candidates[0]?.rare).toBe(false);
    const pastRareRank = candidates.filter((item) => item.rank > RARE_RANK);
    expect(pastRareRank.length).toBeGreaterThan(0);
    expect(pastRareRank.every((item) => item.rare)).toBe(true);
    const rare = candidates.filter((item) => item.rare);
    const paired = rare.flatMap((item) => {
      const common = candidates.find(
        (other) =>
          !other.rare &&
          other.kind === item.kind &&
          other.chain === item.chain &&
          other.score === item.score,
      );
      return common === undefined ? [] : [{ rare: item, common }];
    });
    expect(paired.length).toBeGreaterThan(0);
    for (const { rare: item, common } of paired)
      expect(texts.indexOf(common.text), item.text).toBeLessThan(texts.indexOf(item.text));
  });
});

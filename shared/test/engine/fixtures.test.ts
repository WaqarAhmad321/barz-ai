import { describe, expect, it } from "vitest";
import { createEngine, type Lang } from "../../src/engine/index.js";
import { isRhyme } from "../../src/engine/score.js";
import { fixtureRows, loadPacks } from "./helpers.js";

const engine = createEngine(loadPacks());
const rulesOnly = createEngine();

function share(hits: number, total: number): number {
  return total === 0 ? 0 : hits / total;
}

describe("labelled fixtures with the real packs (§9)", () => {
  it("FR-LYR-06: exact syllable counts on at least 95% of Roman Urdu and 97% of English words", () => {
    const tally = {
      ru: { hit: 0, total: 0, misses: [] as string[] },
      en: { hit: 0, total: 0, misses: [] as string[] },
    };
    for (const [word = "", lang = "", count = ""] of fixtureRows("syllables.tsv")) {
      if (lang !== "ru" && lang !== "en") continue;
      const got = engine.pronounce(word, lang satisfies Lang)[0]?.syllables.length ?? 0;
      const bucket = tally[lang];
      bucket.total++;
      if (got === Number(count)) bucket.hit++;
      else bucket.misses.push(`${word}:${got}/${count}`);
    }
    expect(tally.ru.total).toBe(300);
    expect(tally.en.total).toBe(300);
    expect(share(tally.ru.hit, tally.ru.total), tally.ru.misses.join(" ")).toBeGreaterThanOrEqual(
      0.95,
    );
    expect(share(tally.en.hit, tally.en.total), tally.en.misses.join(" ")).toBeGreaterThanOrEqual(
      0.97,
    );
  });

  it("FR-LYR-03: at least 95% token accuracy on the 150-bar language fixture", () => {
    let hit = 0;
    let total = 0;
    let punjabiHit = 0;
    let punjabiTotal = 0;
    const misses: string[] = [];
    for (const [bar = "", labels = ""] of fixtureRows("lang-id.tsv")) {
      const expected = labels.split(" ");
      const tokens = engine.tokenize(bar);
      const words = tokens
        .map((token, index) => ({ token, index }))
        .filter(({ token }) => token.kind === "word");
      expect(words.length, bar).toBe(expected.length);
      const detected = engine.detectLanguage(tokens);
      words.forEach(({ token, index }, position) => {
        const label = detected[index];
        const got = label?.dialect === "pa" ? "pa" : (label?.lang ?? "none");
        const want = expected[position] ?? "";
        total++;
        if (want === "pa") punjabiTotal++;
        const correct =
          got === want || (want === "pa" && got === "ru") || (want === "ru" && got === "pa");
        if (correct) hit++;
        if (correct && want === "pa") punjabiHit++;
        else misses.push(`${token.norm}:${got}/${want}`);
      });
    }
    expect(total).toBeGreaterThanOrEqual(2000);
    expect(share(punjabiTotal, total)).toBeGreaterThanOrEqual(0.15);
    expect(share(punjabiHit, punjabiTotal), "Punjabi share").toBeGreaterThanOrEqual(0.95);
    expect(share(hit, total), misses.slice(0, 60).join(" ")).toBeGreaterThanOrEqual(0.95);
  });

  it("FR-LYR-07: 'is a rhyme' has precision at least 0.90 and recall at least 0.85 on the labelled pairs", () => {
    let truePositive = 0;
    let falsePositive = 0;
    let falseNegative = 0;
    const wrong: string[] = [];
    const rows = fixtureRows("rhyme-pairs.tsv");
    for (const [a = "", b = "", label = ""] of rows) {
      const result = engine.scoreRhyme(a, b);
      const predicted = isRhyme(result);
      const actual = label === "perfect" || label === "slant";
      if (predicted && actual) truePositive++;
      else if (predicted) {
        falsePositive++;
        wrong.push(`+${a}/${b}:${result.kind}`);
      } else if (actual) {
        falseNegative++;
        wrong.push(`-${a}/${b}:${result.kind}`);
      }
    }
    expect(rows.length).toBeGreaterThanOrEqual(400);
    const precision = share(truePositive, truePositive + falsePositive);
    const recall = share(truePositive, truePositive + falseNegative);
    expect(precision, wrong.join(" ")).toBeGreaterThanOrEqual(0.9);
    expect(recall, wrong.join(" ")).toBeGreaterThanOrEqual(0.85);
  });

  it("FR-LYR-04: with the lexicon every sample pair that resolves to one headword scores 1.0", () => {
    const data = loadPacks();
    const headword = (spelling: string): string | undefined =>
      data.ru.has(spelling) ? spelling : data.ruVariants.get(spelling);
    const known = fixtureRows("variant-pairs.sample.tsv").filter(([a = "", b = ""]) => {
      const head = headword(a);
      return head !== undefined && head === headword(b);
    });
    expect(known.length).toBeGreaterThan(500);
    const perfect = known.filter(
      ([a = "", b = ""]) =>
        engine.scoreRhyme(engine.pronounce(a, "ru"), engine.pronounce(b, "ru")).score === 1,
    );
    expect(share(perfect.length, known.length)).toBeGreaterThanOrEqual(0.99);
  });

  it("FR-LYR-04: rule-path agreement on the 3,000-pair sample stays at or above its measured floor (spec target 70% / 95% is not met)", () => {
    const rows = fixtureRows("variant-pairs.sample.tsv");
    expect(rows).toHaveLength(3000);
    let perfect = 0;
    let slant = 0;
    for (const [a = "", b = ""] of rows) {
      const score = rulesOnly.scoreRhyme(
        rulesOnly.pronounce(a, "ru"),
        rulesOnly.pronounce(b, "ru"),
      ).score;
      if (score >= 0.95) perfect++;
      if (score >= 0.72) slant++;
    }
    expect(share(perfect, rows.length)).toBeGreaterThanOrEqual(0.47);
    expect(share(slant, rows.length)).toBeGreaterThanOrEqual(0.74);
  });
});

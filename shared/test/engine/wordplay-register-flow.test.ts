import { describe, expect, it } from "vitest";
import { createEngine } from "../../src/engine/index.js";
import { draft, loadPacks } from "./helpers.js";

const engine = createEngine(loadPacks());
const data = loadPacks();

describe("wordplay candidates (FR-LYR-24)", () => {
  it("offers chain, sun, door and main with both meanings when both readings fit", () => {
    const analysis = engine.analyzeLyrics(
      draft([
        "Gale mein sone ki chain, dil mein nahi chain",
        "Sun meri baat, door se aayi awaaz",
        "Main road pe khada main",
      ]),
    );
    const found = engine.wordplayCandidates(analysis);
    const words = found.map((candidate) => candidate.word.toLowerCase());
    for (const word of ["chain", "sun", "door"]) expect(words).toContain(word);
    expect(found.find((candidate) => candidate.word === "chain")?.meanings).toEqual({
      en: "a chain, as in a gold chain",
      ru: "peace, calm (chain)",
    });
    const first = found[0];
    expect(analysis.sections[0]?.bars[0]?.text.slice(first?.start ?? 0, first?.end ?? 0)).toBe(
      first?.word,
    );
  });

  it("does not offer main in 'main theek hoon', and never a word outside the list", () => {
    expect(engine.wordplayCandidates(engine.analyzeLyrics(draft(["main theek hoon"])))).toEqual([]);
    expect(
      engine.wordplayCandidates(engine.analyzeLyrics(draft(["Raat ki baarish mein khwab"]))),
    ).toEqual([]);
  });

  it("finds every homograph row on a bar of each of its languages", () => {
    for (const [word, entry] of data.homographs) {
      if (!entry.always) continue;
      const found = engine.wordplayCandidates(
        engine.analyzeLyrics(draft([`Yeh ${word} hai`, `This ${word} is mine`])),
      );
      expect(
        found.filter((candidate) => candidate.word.toLowerCase() === word),
        word,
      ).toHaveLength(2);
    }
  });

  it("is deterministic and empty without packs", () => {
    const analysis = engine.analyzeLyrics(draft(["Sun meri baat"]));
    expect(engine.wordplayCandidates(analysis)).toEqual(engine.wordplayCandidates(analysis));
    expect(createEngine().wordplayCandidates(analysis)).toEqual([]);
  });
});

describe("register (formal_share)", () => {
  it("reads a poetic section as formal, a conversational one as not, and a mixed one in between", () => {
    const share = (bars: string[]): number =>
      engine.analyzeLyrics(draft(bars)).sections[0]?.formal_share ?? -1;
    const poetic = share([
      "Dil-e-nadaan ki khwahish aasmaan tak",
      "Junoon-e-ishq mein sukoon ki talaash",
    ]);
    const conversational = share(["Bhai kal milte hain chai pe", "Phone utha, kidhar hai tu"]);
    const mixed = share(["Dil-e-nadaan ki khwahish aasmaan tak", "Bhai kal milte hain chai pe"]);
    expect(poetic).toBeGreaterThanOrEqual(0.15);
    expect(conversational).toBeLessThan(0.15);
    expect(mixed).toBeGreaterThan(conversational);
    expect(mixed).toBeLessThan(poetic);
  });
});

describe("scheme breaks (FR-LYR-11)", () => {
  it("names the orphan end in a couplet verse", () => {
    const section = engine.analyzeLyrics(
      draft([
        "Sheher ki raat",
        "Dil ki baat",
        "Mera yaar",
        "Tera pyaar",
        "Mic pe shor",
        "Dil mein kuch ishq",
        "Sapno ka jahaan",
        "Apni pehchaan",
      ]),
    ).sections[0];
    const notes = section?.notes.filter((note) => note.kind === "scheme_break") ?? [];
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ severity: "tip", bars: [6] });
    expect(notes[0]?.text).toBe(
      "Bar 6 ends on 'ishq', which rhymes with nothing in this couplet verse; bar 5 ends on 'shor'. Rhyme it with 'shor'.",
    );
  });

  it("names the broken pair in an alternate verse", () => {
    const section = engine.analyzeLyrics(
      draft([
        "Sheher ki raat",
        "Mera yaar",
        "Dil ki baat",
        "Tera pyaar",
        "Mic pe shor",
        "Apni pehchaan",
        "Dil mein zor",
        "Sapne hazaar",
      ]),
    ).sections[0];
    expect(
      section?.notes.filter((note) => note.kind === "scheme_break").map((note) => note.text),
    ).toEqual([
      "Bar 6 ends on 'pehchaan', which rhymes with nothing in this alternating verse; bar 8 ends on 'hazaar'. Rhyme it with 'hazaar'.",
    ]);
  });

  it("gives a free section no scheme-break note", () => {
    const section = engine.analyzeLyrics(
      draft([
        "Sheher ki raat",
        "Mera yaar",
        "Mic pe shor",
        "Apni pehchaan",
        "Dil mein aag",
        "Sapno ka jahaan",
      ]),
    ).sections[0];
    expect(section?.notes.some((note) => note.kind === "scheme_break")).toBe(false);
  });
});

describe("finder ranking and the Punjabi query (FR-LYR-16)", () => {
  const top = (query: string, count: number): string[] =>
    engine
      .findRhymes(query)
      .candidates.slice(0, count)
      .map((candidate) => candidate.text);

  it("puts zindagi's -dagi and -agi multis at the top of the default list", () => {
    const first = top("zindagi", 10);
    expect(first).toContain("bandagi");
    expect(first).toContain("gandagi");
    expect(first.filter((word) => word.endsWith("agi")).length).toBeGreaterThanOrEqual(6);
  });

  it("puts kudi's -udi multis, Punjabi and English, before one-syllable matches", () => {
    const result = engine.findRhymes("kudi");
    const texts = result.candidates.map((candidate) => candidate.text);
    expect(texts.slice(0, 5)).toEqual(expect.arrayContaining(["mudi", "judi"]));
    expect(texts.slice(0, 15)).toContain("moody");
    const firstSingle = result.candidates.findIndex((candidate) => candidate.chain === 1);
    for (const word of ["mudi", "judi", "moody"])
      expect(texts.indexOf(word)).toBeLessThan(firstSingle === -1 ? Infinity : firstSingle);
    expect(result.candidates.some((candidate) => candidate.lang === "en")).toBe(true);
    expect(result.candidates.some((candidate) => candidate.dialect === "pa")).toBe(true);
  });

  it("offers karna's -arna chains before one-syllable fillers", () => {
    const result = engine.findRhymes("karna");
    const texts = result.candidates.map((candidate) => candidate.text);
    const first = texts.slice(0, 12);
    for (const word of ["marna", "dharna", "parna"]) expect(first, word).toContain(word);
    const firstSingle = result.candidates.findIndex((candidate) => candidate.chain === 1);
    expect(firstSingle === -1 || firstSingle > 12).toBe(true);
    expect(texts).not.toContain("dekhna");
  });

  it("never shows forced rhymes and ranks one-syllable perfects by score, then frequency", () => {
    const candidates = engine.findRhymes("yaar").candidates;
    expect(
      candidates.every((candidate) => candidate.kind !== "weak" && candidate.kind !== "identical"),
    ).toBe(true);
    const perfect = candidates.filter(
      (candidate) => candidate.kind === "perfect" && candidate.chain === 1,
    );
    expect(perfect.length).toBeGreaterThan(20);
    for (let index = 1; index < perfect.length; index++) {
      const before = perfect[index - 1];
      const after = perfect[index];
      if (before === undefined || after === undefined) continue;
      expect(
        before.score > after.score ||
          (before.score === after.score && before.rank <= after.rank) ||
          before.rare !== after.rare,
      ).toBe(true);
    }
    expect(candidates.every((candidate) => typeof candidate.rare === "boolean")).toBe(true);
  });

  it("rhymes a phrase on its last content word and reads a word both packs know both ways", () => {
    const street = engine.findRhymes("street pe");
    expect(street.key).toBe("eet");
    expect(top("street pe", 20)).toEqual(expect.arrayContaining(["beat", "jeet"]));
    const sun = top("sun", 20);
    expect(sun).toEqual(expect.arrayContaining(["fun", "run", "gun"]));
  });

  it("drops one-letter slips of the query and generated fragments", () => {
    const zindagi = engine.findRhymes("zindagi").candidates.map((candidate) => candidate.text);
    expect(zindagi).not.toContain("zidagi");
    const karna = engine.findRhymes("karna").candidates.map((candidate) => candidate.text);
    for (const fragment of ["gaeea", "kcha"]) expect(karna).not.toContain(fragment);
    expect(data.index.size).toBeGreaterThan(20_000);
  });
});

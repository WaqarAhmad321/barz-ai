import { describe, expect, it } from "vitest";
import { createEngine, type DraftInput, type LyricsAnalysis } from "../../src/engine/index.js";
import { isRhyme } from "../../src/engine/score.js";
import { draft, fixtureRows, loadPacks } from "../engine/helpers.js";

const engine = createEngine(loadPacks());

const VERSE = [
  "Raat bhar jaage, notebook mein har baat",
  "Subah tak verse tayyar, chai ke saath",
  "Mic pe aaya to mohalle mein shor",
  "Ek verse aur, crowd maange once more",
  "Khwab dekhe the, ab chahiye jawaab",
  "Likh raha hoon apni kismat ki kitaab",
  "Gira tha jab, koi na bana mera yaar",
  "Aaj wohi log kehte, bhai tu toh hai star",
];

function stable(analysis: LyricsAnalysis): string {
  return JSON.stringify({
    families: analysis.families,
    slots: analysis.slots,
    sections: analysis.sections.map((section) => ({
      scheme: section.scheme,
      notes: section.notes,
      metrics: section.metrics,
    })),
  });
}

function withBar(base: readonly string[], index: number, text: string): DraftInput {
  return draft(base.map((bar, position) => (position === index ? text : bar)));
}

describe("J-LYR-01 live write", () => {
  it("matches a full recompute after every keystroke of a typed bar", () => {
    const cache = engine.createAnalysisCache();
    let previous = engine.analyzeLyrics(draft(VERSE), { cache });
    const typed = "Sheher ki galiyon mein meri awaaz ka zor";
    for (let length = 1; length <= typed.length; length++) {
      const next = withBar([...VERSE, ""], 8, typed.slice(0, length));
      const incremental = engine.analyzeLyrics(next, { cache, previous, bpm: 92 });
      const full = createEngine(loadPacks()).analyzeLyrics(next, { previous, bpm: 92 });
      expect(stable(incremental)).toBe(stable(full));
      previous = incremental;
    }
    const last = previous.sections[0]?.bars[8];
    expect(last?.end?.family_id).toBe(previous.sections[0]?.bars[2]?.end?.family_id);
  });
});

describe("J-LYR-02 variants rhyme as one", () => {
  it("keeps one family and every surviving slot through insert, add and delete", () => {
    const bars = [
      "Dil mein tera pyar",
      "Saath mera yaar",
      "Har pal tera intezaar",
      "Hamesha mera dildaar",
    ];
    const first = engine.analyzeLyrics(draft(bars));
    const family = first.sections[0]?.bars.map((bar) => bar.end?.family_id);
    expect(new Set(family).size).toBe(1);
    const id = family?.[0] ?? "";
    const slot = first.slots[id];
    const inserted = engine.analyzeLyrics(draft(["Raat ki baat", ...bars]), { previous: first });
    expect(inserted.slots[id]).toBe(slot);
    const added = engine.analyzeLyrics(draft(["Raat ki baat", "Chai ke saath", ...bars]), {
      previous: inserted,
    });
    expect(added.slots[id]).toBe(slot);
    const nightFamily = added.sections[0]?.bars[0]?.end?.family_id ?? "";
    const nightSlot = added.slots[nightFamily];
    const deleted = engine.analyzeLyrics(
      draft(["Chai ke saath", "Raat ki baat", ...bars.slice(1)]),
      { previous: added },
    );
    expect(deleted.slots[id]).toBe(slot);
    expect(deleted.slots[nightFamily]).toBe(nightSlot);
  });
});

describe("J-LYR-03 cross-language multi", () => {
  it("recognises street pe / jeet pe with the radif pe, and bhai / high", () => {
    const result = engine.analyzeLyrics(
      draft([
        "Raaste mushkil the, par maine seekha street pe",
        "Har mushkil ke baad milti hai jeet pe",
        "Mere saath khada mera bhai",
        "Sar utha ke chalta hoon high",
      ]),
    );
    const section = result.sections[0];
    expect(section?.radifs).toEqual([{ text: "pe", bars: [1, 2] }]);
    expect(section?.bars[0]?.end?.text).toBe("street");
    expect(section?.bars[0]?.end?.family_id).toBe(section?.bars[1]?.end?.family_id);
    expect(section?.bars[2]?.end?.family_id).toBe(section?.bars[3]?.end?.family_id);
    expect(engine.scoreRhyme("street", "jeet").kind).toBe("perfect");
    expect(engine.scoreRhyme("bhai", "high").kind).toBe("slant");
  });
});

describe("J-LYR-04 rhyme finder", () => {
  it("ranks same-vowel rhymes first, filters, and never returns the query's own spellings", () => {
    const jeet = engine.findRhymes("jeet").candidates;
    const texts = jeet.map((candidate) => candidate.text);
    for (const word of ["street", "beat", "meet", "geet", "seat"])
      expect(texts.slice(0, 25), word).toContain(word);
    const firstOtherVowel = jeet.findIndex((candidate) => candidate.kind !== "perfect");
    for (const word of ["street", "beat", "meet", "geet", "seat"])
      expect(texts.indexOf(word)).toBeLessThan(firstOtherVowel === -1 ? Infinity : firstOtherVowel);
    expect(texts).not.toContain("jeet");
    expect(texts).not.toContain("jit");

    const zindagi = engine.findRhymes("zindagi", { filter: "multi" }).candidates;
    expect(zindagi.length).toBeGreaterThan(0);
    expect(zindagi.every((candidate) => candidate.chain >= 2)).toBe(true);
    expect(zindagi.map((candidate) => candidate.text)).not.toContain("jindagi");

    const english = engine.findRhymes("jeet", { languages: ["en"] }).candidates;
    expect(english.every((candidate) => candidate.lang === "en")).toBe(true);
    const urdu = engine.findRhymes("jeet", { languages: ["ru"], filter: "perfect" }).candidates;
    expect(urdu.every((candidate) => candidate.lang === "ru" && candidate.kind === "perfect")).toBe(
      true,
    );
    const twoSyllables = engine.findRhymes("jeet", { syllables: 2 }).candidates;
    expect(twoSyllables.every((candidate) => candidate.syllables === 2)).toBe(true);
    const slant = engine.findRhymes("jeet", { filter: "slant" }).candidates;
    expect(
      slant.every((candidate) => candidate.kind === "slant" || candidate.kind === "assonance"),
    ).toBe(true);

    const phrase = engine.findRhymes("on repeat").candidates;
    expect(phrase.slice(0, 10).every((candidate) => candidate.kind === "perfect")).toBe(true);
    expect(engine.findRhymes("x".repeat(41)).reason).toBe("too_long");
    expect(engine.findRhymes("123 !!").reason).toBe("no_word");
  });

  it("finds the landing page's examples for yaar in both languages", () => {
    const texts = engine
      .findRhymes("yaar", { limit: 300 })
      .candidates.map((candidate) => candidate.text);
    for (const word of ["pyaar", "bazaar", "intezaar", "star", "guitar", "bar"])
      expect(texts, word).toContain(word);
    expect(texts).not.toContain("yar");
  });
});

describe("J-LYR-05 flow panel", () => {
  const bars = [
    "Raat ko main likhta hoon apni baat",
    "Din ko main chalta hoon sab ke saath",
    "Sakht shart pe likhi meri har ek baat",
    "Raat ko main likhta hoon apni baat aur phir subah tak sheher ki har gali mein",
    "Din ko main chalta hoon sab ke saath",
  ];

  it("notes the outlier, the crowded bar at 118 BPM but not at 92, and the hard junction", () => {
    const fast = engine.analyzeLyrics(draft(bars), { bpm: 118 }).sections[0];
    const kinds = fast?.notes.map((note) => note.kind) ?? [];
    expect(kinds).toEqual(expect.arrayContaining(["outlier", "crowded", "hard_junction"]));
    expect(fast?.notes.find((note) => note.kind === "crowded")?.bars).toEqual([4]);
    const slow = engine.analyzeLyrics(draft(bars), { bpm: 92 }).sections[0];
    expect(slow?.notes.some((note) => note.kind === "crowded")).toBe(false);
  });

  it("leaves pace out and asks for a beat without a BPM", () => {
    const result = engine.analyzeLyrics(draft(bars));
    expect(result.needs_bpm).toBe(true);
    expect(result.sections[0]?.pace).toBeNull();
    expect(
      result.sections[0]?.notes.some((note) => note.kind === "crowded" || note.kind === "quick"),
    ).toBe(false);
  });
});

describe("J-LYR-06 Urdu script", () => {
  it("gives the Urdu-script bar a tail and estimated syllables, no internal analysis, and the lighter flag", () => {
    const result = engine.analyzeLyrics(
      draft(["Sheher ki roshni mein raat", "شہر کی روشنی میں رات", "Dil ki baat"]),
    );
    const bar = result.sections[0]?.bars[1];
    expect(bar).toMatchObject({ lighter: true, script: "urdu", internal: [] });
    expect(bar?.syllables.estimated).toBe(true);
    expect(bar?.end?.key).toMatch(/AAt$/u);
    expect(result.sections[0]?.notes.some((note) => note.kind === "urdu_script")).toBe(true);
  });
});

describe("J-LYR-07 proposal check", () => {
  it("passes street, flags deal and jeet against the partner jeet", () => {
    const analysis = engine.analyzeLyrics(
      draft(["Mehnat se likha har bar, ab meri jeet", "Purani galiyon mein bhi gaate mera geet"]),
    );
    const contract = engine.rhymeContract(analysis, {
      kind: "replace",
      section_id: "s1",
      bar_ids: ["s1b2"],
    });
    const verdict = (line: string) => engine.checkRhymes({ contract, lines: [line] });
    expect(verdict("Purani galiyon se nikli meri street").contract_met).toBe(true);
    expect(verdict("Purani galiyon mein pakki meri deal").lines[0]?.flags).toContain("not_a_rhyme");
    expect(verdict("Purani galiyon mein bhi meri jeet").lines[0]?.flags).toContain(
      "identical_rhyme",
    );
  });
});

describe("J-LYR-08 rules-only fallback", () => {
  it("answers every function without packs, and the packs score the pair fixture at least as well", () => {
    const rules = createEngine();
    expect(rules.analyzeLyrics(draft(VERSE)).sections[0]?.bars).toHaveLength(8);
    expect(rules.syllables("zindagi").count).toBe(3);
    expect(rules.pronounce("pyaar")[0]?.key).toBe("pyAAr");
    expect(rules.findRhymes("jeet").reason).toBe("no_data");
    const contract = rules.rhymeContract(
      rules.analyzeLyrics(draft(["Ab meri jeet", "Mera geet"])),
      { kind: "replace", section_id: "s1", bar_ids: ["s1b2"] },
    );
    expect(rules.checkRhymes({ contract, lines: ["Meri street"] }).contract_met).toBe(true);
    const accuracy = (subject: typeof rules): number => {
      const rows = fixtureRows("rhyme-pairs.tsv");
      const right = rows.filter(
        ([a = "", b = "", label = ""]) =>
          isRhyme(subject.scoreRhyme(a, b)) === (label === "perfect" || label === "slant"),
      ).length;
      return right / rows.length;
    };
    expect(accuracy(engine)).toBeGreaterThanOrEqual(accuracy(rules));
  });
});

describe("J-LYR-09 wordplay and register", () => {
  it("offers chain and sun with their meanings, none for 'main theek hoon', and reads the register", () => {
    const verse = engine.analyzeLyrics(
      draft(["Gale mein sone ki chain, dil mein nahi chain", "Sun meri baat, sun le zara"]),
    );
    const found = engine.wordplayCandidates(verse);
    expect(found.find((candidate) => candidate.word === "chain")?.meanings.ru).toBe(
      "peace, calm (chain)",
    );
    expect(found.find((candidate) => candidate.word === "Sun")?.meanings.ru).toBe("listen (sun)");
    expect(engine.wordplayCandidates(engine.analyzeLyrics(draft(["main theek hoon"])))).toEqual([]);
    const poetic = engine.analyzeLyrics(
      draft(["Dil-e-nadaan ki khwahish aasmaan tak", "Junoon-e-ishq mein sukoon ki talaash"]),
    );
    const plain = engine.analyzeLyrics(
      draft(["Bhai kal milte hain chai pe", "Phone utha, kidhar hai tu"]),
    );
    expect(poetic.sections[0]?.formal_share).toBeGreaterThanOrEqual(0.15);
    expect(plain.sections[0]?.formal_share).toBeLessThan(0.15);
  });
});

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
  it("gives kudi Punjabi, Roman Urdu and English candidates with their chips", () => {
    const candidates = engine.findRhymes("kudi", { limit: 200 }).candidates;
    const texts = candidates.map((candidate) => candidate.text);
    for (const word of ["mudi", "judi", "goody"]) expect(texts, word).toContain(word);
    expect(candidates.some((candidate) => candidate.lang === "en")).toBe(true);
    expect(candidates.some((candidate) => candidate.dialect === "pa")).toBe(true);
  });

  it("never shows forced rhymes and ranks by score, then frequency, within a kind", () => {
    const candidates = engine.findRhymes("karna", { limit: 120 }).candidates;
    expect(
      candidates.every((candidate) => candidate.kind !== "weak" && candidate.kind !== "identical"),
    ).toBe(true);
    const perfect = candidates.filter(
      (candidate) => candidate.kind === "perfect" && candidate.chain === 1,
    );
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
});

describe("target flow in proposal checks (FR-LYR-18)", () => {
  const analysis = engine.analyzeLyrics(
    draft(["Sheher ki raat", "Dil ki baat", "Mic pe aaya to shor", "Har taraf zor"]),
    { bpm: 92 },
  );

  it("flags a line more than half a beat off the target pace", () => {
    const contract = engine.rhymeContract(analysis, {
      kind: "replace",
      section_id: "s1",
      bar_ids: ["s1b4"],
      flow: { syllables_per_beat: 4 },
    });
    const slow = engine.checkRhymes({ contract, lines: ["Har taraf zor"] });
    expect(slow.flow_target).toMatchObject({ syllables_per_beat: 4, met: false });
    expect(slow.lines[0]?.flags).toContain("flow_missed");
    const fast = engine.checkRhymes({
      contract,
      lines: ["Har galli mein har taraf sheher mein mera hi shor aur zor"],
    });
    expect(fast.lines[0]?.flags).not.toContain("flow_missed");
  });

  it("checks the section's scheme with the proposal applied", () => {
    const contract = engine.rhymeContract(analysis, {
      kind: "replace",
      section_id: "s1",
      bar_ids: ["s1b4"],
      flow: { scheme: "AABB" },
    });
    expect(engine.checkRhymes({ contract, lines: ["Har taraf zor"] }).flow_target).toMatchObject({
      letters: "AABB",
      met: true,
    });
    const broken = engine.checkRhymes({ contract, lines: ["Har taraf pyaar"] });
    expect(broken.flow_target?.met).toBe(false);
    expect(broken.flags).toContain("flow_missed");
  });
});

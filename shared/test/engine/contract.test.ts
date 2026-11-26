import { describe, expect, it } from "vitest";
import { createEngine } from "../../src/engine/index.js";
import { draft, loadPacks } from "./helpers.js";

const engine = createEngine(loadPacks());

const verse = draft([
  "Raat bhar jaagta raha, khwab ki talaash",
  "Subah mili sirf thakan aur ek laash",
  "Mehnat se likha har bar, ab meri jeet",
  "Purani galiyon mein bhi gaate mera geet",
]);
const analysis = engine.analyzeLyrics(verse);

describe("rhyme contracts (FR-LYR-18)", () => {
  it("requires a rewrite of bar 4 to rhyme with its partner jeet in bar 3", () => {
    const contract = engine.rhymeContract(analysis, {
      kind: "replace",
      section_id: "s1",
      bar_ids: ["s1b4"],
      keep_syllables: true,
    });
    expect(contract.lines).toHaveLength(1);
    expect(contract.lines[0]?.partners).toEqual([{ bar_id: "s1b3", number: 3, text: "jeet" }]);
    expect(contract.lines[0]?.syllable_target).toBe(analysis.sections[0]?.bars[3]?.syllables.count);
    const words = contract.candidates[0]?.words.map((candidate) => candidate.text) ?? [];
    expect(words).toContain("street");
    expect(words.length).toBeLessThanOrEqual(15);
  });

  it("keeps the selection's own scheme when two rhyming bars are rewritten together", () => {
    const contract = engine.rhymeContract(analysis, {
      kind: "replace",
      section_id: "s1",
      bar_ids: ["s1b3", "s1b4"],
    });
    expect(contract.pairs_within).toEqual([[0, 1]]);
    expect(contract.lines.every((line) => line.partners.length === 0)).toBe(true);
  });

  it("closes an open pair first when continuing a section", () => {
    const open = engine.analyzeLyrics(
      draft(["Sheher ki raat", "Dil ki baat", "Mic pe aaya to shor"]),
    );
    const contract = engine.rhymeContract(open, {
      kind: "insert",
      section_id: "s1",
      after_bar_id: "s1b3",
      bar_count: 3,
    });
    expect(contract.lines[0]?.partners.map((partner) => partner.text)).toEqual(["shor"]);
    expect(contract.pairs_within).toEqual([[1, 2]]);
  });

  it("asks a new hook to rhyme at least half its lines", () => {
    const contract = engine.rhymeContract(analysis, {
      kind: "new_section",
      section_type: "hook",
      bar_count: 4,
    });
    expect(contract.min_rhymed_share).toBe(0.5);
    const passing = engine.checkRhymes({
      contract,
      lines: ["Mera yaar", "Tera pyaar", "Sheher ki raat", "Dil ki baat"],
    });
    expect(passing.contract_met).toBe(true);
    const failing = engine.checkRhymes({
      contract,
      lines: ["Mera yaar", "Sheher ki raat", "Mic pe shor", "Dil mein ishq"],
    });
    expect(failing.contract_met).toBe(false);
  });
});

describe("proposal checks (FR-LYR-18)", () => {
  const contract = engine.rhymeContract(analysis, {
    kind: "replace",
    section_id: "s1",
    bar_ids: ["s1b4"],
    keep_syllables: true,
  });

  it("passes street, flags deal as not a rhyme and jeet as identical", () => {
    const street = engine.checkRhymes({
      contract,
      lines: ["Purani galiyon se nikla, ab meri street"],
    });
    expect(street.contract_met).toBe(true);
    expect(street.lines[0]?.pairs[0]).toMatchObject({
      kind: "perfect",
      with: { bar_id: "s1b3", text: "jeet" },
    });
    const deal = engine.checkRhymes({
      contract,
      lines: ["Purani galiyon mein bhi pakki meri deal"],
    });
    expect(deal.contract_met).toBe(false);
    expect(deal.lines[0]?.flags).toContain("not_a_rhyme");
    expect(deal.lines[0]?.pairs[0]?.score).toBeLessThan(0.72);
    const jeet = engine.checkRhymes({ contract, lines: ["Purani galiyon mein bhi meri hi jeet"] });
    expect(jeet.lines[0]?.flags).toEqual(
      expect.arrayContaining(["identical_rhyme", "not_a_rhyme"]),
    );
    expect(jeet.engine_version).toBe(engine.version);
  });

  it("flags a suffix-only match, a rare end word and syllable drift", () => {
    const suffix = engine.rhymeContract(
      engine.analyzeLyrics(draft(["Mujhe hai aage badhna", "Mushkil hai yeh karna"])),
      {
        kind: "replace",
        section_id: "s1",
        bar_ids: ["s1b2"],
      },
    );
    expect(
      engine.checkRhymes({ contract: suffix, lines: ["Mushkil hai yeh dekhna"] }).lines[0]?.flags,
    ).toEqual(expect.arrayContaining(["suffix_only", "not_a_rhyme"]));
    expect(
      engine.checkRhymes({ contract, lines: ["Purani galiyon mein bhi zxqueet"] }).lines[0]?.flags,
    ).toContain("rare_word");
    const drift = engine.checkRhymes({ contract, lines: ["Street"] });
    expect(drift.lines[0]?.flags).toContain("syllable_drift");
  });

  it("never passes a proposal with no lines or another line count than the contract's", () => {
    const empty = engine.checkRhymes({ contract, lines: [] });
    expect(empty.contract_met).toBe(false);
    expect(empty.flags).toContain("line_count");
    const extra = engine.checkRhymes({
      contract,
      lines: ["Purani galiyon se nikla, ab meri street", "Aur ek line"],
    });
    expect(extra.contract_met).toBe(false);
    expect(extra.flags).toContain("line_count");
    const hook = engine.rhymeContract(analysis, {
      kind: "new_section",
      section_type: "hook",
      bar_count: 4,
    });
    expect(engine.checkRhymes({ contract: hook, lines: [] }).contract_met).toBe(false);
  });

  it("flags a required pair whose end word is missing or empty as not a rhyme", () => {
    const insert = engine.rhymeContract(analysis, {
      kind: "insert",
      section_id: "s1",
      after_bar_id: "s1b4",
      bar_count: 2,
    });
    expect(insert.pairs_within).toEqual([[0, 1]]);
    const blank = engine.checkRhymes({ contract: insert, lines: ["Dil mein hai aag", ""] });
    expect(blank.contract_met).toBe(false);
    expect(blank.lines[1]?.flags).toContain("not_a_rhyme");
    const punctuation = engine.checkRhymes({
      contract: insert,
      lines: ["Dil mein hai aag", "..."],
    });
    expect(punctuation.contract_met).toBe(false);
    expect(punctuation.lines[1]?.flags).toContain("not_a_rhyme");
    const short = engine.checkRhymes({ contract: insert, lines: ["Dil mein hai aag"] });
    expect(short.contract_met).toBe(false);
    expect(short.flags).toContain("line_count");
    const pair = engine.checkRhymes({
      contract: insert,
      lines: ["Dil mein hai aag", "Sab se alag"],
    });
    expect(pair.contract_met).toBe(true);
    expect(pair.flags).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { englishLetterToSound } from "../../src/engine/en-g2p.js";
import { ALL_PHONES } from "../../src/engine/phones.js";

function spoken(word: string): string {
  return englishLetterToSound(word).join(" ");
}

describe("englishLetterToSound", () => {
  it.each([
    ["cat", "K AE T"],
    ["street", "S T R II T"],
    ["night", "N AY T"],
    ["phone", "F O N"],
    ["shine", "SH AY N"],
    ["thing", "TH I NG"],
    ["church", "CH A R CH"],
    ["judge", "JH A D JH"],
    ["water", "V AA T A R"],
    ["music", "M Y UU Z I K"],
    ["nation", "N E SH A N"],
    ["the", "DH A"],
    ["flow", "F L O"],
    ["gang", "G AE NG"],
    ["knife", "N AY F"],
    ["who", "H UU"],
    ["what", "V AA T"],
  ])("converts the common word %j to %j", (word, phones) => {
    expect(spoken(word)).toBe(phones);
  });

  it.each([
    ["skrrt", "S K R R T"],
    ["drillin", "D R I L I N"],
    ["finna", "F I N N A"],
    ["trappin", "T R AE P P I N"],
    ["brr", "B R R"],
  ])("converts the rap word %j to %j", (word, phones) => {
    expect(spoken(word)).toBe(phones);
  });

  it.each([
    ["bars", "B AA R Z"],
    ["houses", "H AW Z I Z"],
    ["churches", "CH A R CH I Z"],
    ["middle", "M I D D A L"],
    ["happy", "H AE P P II"],
  ])("applies the suffix and voicing contexts to %j", (word, phones) => {
    expect(spoken(word)).toBe(phones);
  });

  it.each([
    ["new", "N UU"],
    ["threw", "TH R UU"],
    ["rule", "R UU L"],
    ["few", "F Y UU"],
  ])("keeps long u without a glide only after the report's @ consonants: %j", (word, phones) => {
    expect(spoken(word)).toBe(phones);
  });

  it.each([
    ["money", "M O N II"],
    ["rhyme", "R AY M II"],
    ["hustle", "H A S T A L"],
    ["don't", "D A N T"],
  ])("gives the report's known imperfect output for %j", (word, phones) => {
    expect(spoken(word)).toBe(phones);
  });

  it.each([
    ["a", "A"],
    ["i", "AY"],
    ["e", "II"],
    ["o", "O"],
    ["u", "Y UU"],
    ["x", "K S"],
    ["h", ""],
  ])("converts the single letter %j to %j", (word, phones) => {
    expect(spoken(word)).toBe(phones);
  });

  it.each(["", "'", "''", "123"])("returns no phones for %j", (word) => {
    expect(englishLetterToSound(word)).toEqual([]);
  });

  it("ignores an inner apostrophe", () => {
    expect(englishLetterToSound("it's")).toEqual(englishLetterToSound("its"));
    expect(spoken("it's")).toBe("I T S");
    expect(englishLetterToSound("don't")).toEqual(englishLetterToSound("dont"));
  });

  it("covers every letter alone, doubled and in a word, emitting only shared phones", () => {
    const known: ReadonlySet<string> = new Set(ALL_PHONES);
    for (const letter of "abcdefghijklmnopqrstuvwxyz") {
      for (const word of [letter, letter + letter, `a${letter}e`, `${letter}ing`]) {
        for (const phone of englishLetterToSound(word)) expect(known.has(phone)).toBe(true);
      }
    }
  });

  it("is deterministic and does not mutate shared state between calls", () => {
    const first = englishLetterToSound("street");
    first.push("Z");
    expect(englishLetterToSound("street")).toEqual(["S", "T", "R", "II", "T"]);
  });
});

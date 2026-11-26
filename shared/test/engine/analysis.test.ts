import { describe, expect, it } from "vitest";
import { createEngine, type LyricsAnalysis } from "../../src/engine/index.js";
import { paceOf } from "../../src/engine/flow.js";
import { schemePattern } from "../../src/engine/scheme.js";
import { draft, loadPacks } from "./helpers.js";

const engine = createEngine(loadPacks());

function section(analysis: LyricsAnalysis, index = 0) {
  const found = analysis.sections[index];
  if (found === undefined) throw new Error("missing section");
  return found;
}

function endFamily(
  analysis: LyricsAnalysis,
  sectionIndex: number,
  barIndex: number,
): string | null {
  return section(analysis, sectionIndex).bars[barIndex]?.end?.family_id ?? null;
}

describe("radif and end units (FR-LYR-08)", () => {
  it("strips a shared trailing tha and rhymes naam with kaam", () => {
    const result = engine.analyzeLyrics(draft(["Kisi zubaan pe naam tha?", "Bhai, kaam tha"]));
    const [first, second] = section(result).bars;
    expect(first?.radif?.text).toBe("tha");
    expect(first?.end?.text).toBe("naam");
    expect(second?.end?.text).toBe("kaam");
    expect(section(result).scheme.letters).toEqual(["A", "A"]);
  });

  it("labels the scheme on the words before a hai on every bar", () => {
    const result = engine.analyzeLyrics(
      draft(["Dil mein dard hai", "Har saans sard hai", "Gali mein shor hai", "Mic pe zor hai"]),
    );
    expect(section(result).scheme).toEqual({ letters: ["A", "A", "B", "B"], pattern: "couplets" });
    expect(section(result).radifs).toEqual([{ text: "hai", bars: [1, 2, 3, 4] }]);
  });

  it("matches a radif by headword, so chat spellings of hai count (hai, hay, he)", () => {
    const result = engine.analyzeLyrics(
      draft(["Dil mein dard hai", "Har saans sard hay", "Gali mein shor he", "Mic pe zor hy"]),
    );
    expect(section(result).bars.map((bar) => bar.end?.text)).toEqual([
      "dard",
      "sard",
      "shor",
      "zor",
    ]);
    expect(section(result).scheme.pattern).toBe("couplets");
  });

  it("groups chat spellings of one radif into a single summary entry", () => {
    const result = engine.analyzeLyrics(
      draft(["Dil mein dard hai", "Har saans sard hay", "Gali mein shor he", "Mic pe zor hai"]),
    );
    expect(section(result).radifs).toEqual([{ text: "hai", bars: [1, 2, 3, 4] }]);
  });

  it("takes at most three trailing tokens as the radif", () => {
    const result = engine.analyzeLyrics(
      draft(["Pyaar mein jeet gaye hain hum", "Raat ki geet gaye hain hum"]),
    );
    expect(section(result).bars[0]?.radif?.text).toBe("gaye hain hum");
    expect(section(result).bars[0]?.end?.text).toBe("jeet");
  });
});

describe("families and colour slots (FR-LYR-10, §7.5)", () => {
  it("puts pyaar, yaar and pyar in one family with a text label", () => {
    const result = engine.analyzeLyrics(
      draft(["Dil mein tera pyaar", "Saath mera yaar"], ["Phir wohi pyar"]),
    );
    const ids = [endFamily(result, 0, 0), endFamily(result, 0, 1), endFamily(result, 1, 0)];
    expect(new Set(ids).size).toBe(1);
    expect(ids[0]).not.toBeNull();
    expect(result.families.find((family) => family.id === ids[0])?.label).toMatch(/^-aa?r ×3$/u);
  });

  it("keeps every family's slot when a bar is inserted at the top", () => {
    const bars = [
      "Raat bhar jaage, notebook mein har baat",
      "Subah tak verse tayyar, chai ke saath",
      "Mic pe aaya to mohalle mein shor",
      "Ek verse aur, crowd maange once more",
    ];
    const before = engine.analyzeLyrics(draft(bars));
    const after = engine.analyzeLyrics(draft(["Khwab dekhe the, ab chahiye jawaab", ...bars]), {
      previous: before,
    });
    for (const family of before.families) expect(after.slots[family.id]).toBe(family.slot);
  });

  it("gives families one of the ten rhyme colours by sound, letters in order of appearance, deterministically", () => {
    const result = engine.analyzeLyrics(
      draft([
        "Gira tha jab, koi na bana mera yaar",
        "Aaj wohi log kehte, bhai tu toh hai star",
        "Phone pe phone, har taraf unka shor",
        "Main wohi hoon, bas mic pe thoda aur zor",
      ]),
    );
    expect(result.families.find((family) => family.id === endFamily(result, 0, 0))).toMatchObject({
      slot: 0,
      letter: "A",
    });
    expect(result.families.find((family) => family.id === endFamily(result, 0, 2))?.slot).toBe(1);
    expect(
      JSON.stringify(engine.analyzeLyrics(draft(["Gira tha jab, koi na bana mera yaar"]))),
    ).toBe(JSON.stringify(engine.analyzeLyrics(draft(["Gira tha jab, koi na bana mera yaar"]))));
  });

  it("shows an eleventh live family by its letter only", () => {
    const pairs = [
      ["raat", "baat"],
      ["yaar", "pyaar"],
      ["shor", "zor"],
      ["dil", "mil"],
      ["jeet", "geet"],
      ["khoon", "junoon"],
      ["naam", "kaam"],
      ["khel", "mel"],
      ["dhoop", "roop"],
      ["seene", "jeene"],
      ["raho", "kaho"],
    ];
    const bars = pairs.flatMap(([a = "", b = ""]) => [`Sab kuch ${a}`, `Phir se ${b}`]);
    const result = engine.analyzeLyrics(draft(bars));
    expect(result.families.length).toBeGreaterThanOrEqual(11);
    const slots = result.families.map((family) => family.slot);
    const coloured = slots.filter((slot): slot is number => slot !== null);
    expect(coloured).toHaveLength(10);
    expect(new Set(coloured).size).toBe(10);
    expect(coloured.every((slot) => slot >= 0 && slot < 10)).toBe(true);
    expect(result.families.map((family) => family.letter).slice(0, 3)).toEqual(["A", "B", "C"]);
  });
});

describe("schemes (FR-LYR-11)", () => {
  it.each([
    [["A", "A", "B", "B"], "couplets"],
    [["A", "B", "A", "B"], "alternate"],
    [["A", "A", "A", "A"], "monorhyme"],
    [["A", "B", "B", "A"], "enclosed"],
    [["A", "B", "C", "A"], "free"],
  ] as const)("%j is %s", (letters, pattern) => {
    expect(schemePattern(letters)).toBe(pattern);
  });

  it("starts a new letter for a bar that rhymes with no earlier bar and skips empty bars", () => {
    const result = engine.analyzeLyrics(
      draft(["Sheher ki raat", "", "Dil ki baat", "Khamosh sitaare"]),
    );
    expect(section(result).scheme.letters).toEqual(["A", null, "A", "B"]);
  });

  it("gives every end the letter of its colour family, a suffix-only pair included (dil ki roshni)", () => {
    const result = engine.analyzeLyrics(
      draft(["شہر کی روشنی", "dil ki roshni", "teri hi kami", "ab hai zindagi"]),
    );
    const letterOf = new Map(result.families.map((family) => [family.id, family.letter]));
    const bars = section(result).bars;
    for (const bar of bars) {
      const family = bar.end?.family_id;
      if (family !== null && family !== undefined) expect(bar.letter).toBe(letterOf.get(family));
    }
    expect(section(result).scheme.letters).toEqual(["A", "A", "A", "A"]);
  });

  it("keeps a family's letter across sections and gives unrhymed ends letters after the families'", () => {
    const result = engine.analyzeLyrics(
      draft(
        ["Sheher ki raat", "Dil ki baat", "Mera yaar", "Sab ka pyaar"],
        ["Teri jeet", "Mera geet", "Apni raat", "Khamosh sitaare"],
      ),
    );
    const first = section(result, 0).scheme.letters;
    const second = section(result, 1).scheme.letters;
    expect(first).toEqual(["A", "A", "B", "B"]);
    expect(second[2]).toBe("A");
    expect(second[0]).toBe(second[1]);
    expect(second[0]).not.toBe("A");
    expect(second[3]).not.toBe(second[0]);
    expect(result.families.map((family) => family.letter)).not.toContain(second[3]);
  });
});

describe("flow metrics, pace and delivery (FR-LYR-12, FR-LYR-13)", () => {
  it("reports median, spread and an outlier at max(4, 0.3 × median)", () => {
    const bars = [
      "Raat ko jaagta hoon main apne khwab ke saath",
      "Din ko chalta hoon main apni baat ke saath",
      "Har pal likhta hoon main apne aap ke saath",
      "Mic",
      "Sheher ki galiyon mein phirta hoon raat ke saath",
    ];
    const metrics = section(engine.analyzeLyrics(draft(bars))).metrics;
    expect(metrics.outliers).toEqual([3]);
    expect(metrics.median).toBeGreaterThan(10);
    expect(metrics.cv).toBeGreaterThan(0);
    expect(metrics.rhyme_density).toBeGreaterThan(0);
  });

  it("computes pace per beat and per second at a BPM", () => {
    expect(paceOf(18, 118)).toMatchObject({
      per_beat: 4.5,
      subdivision: "sixteenths",
      rate: 8.85,
      tempo_class: "crowded",
    });
    expect(paceOf(18, 92).tempo_class).toBe("steady");
    expect(paceOf(8, 90)).toMatchObject({ per_beat: 2, subdivision: "eighth notes" });
    expect(paceOf(12, 90).subdivision).toBe("triplets");
  });

  it("leaves pace out without a BPM and asks for a beat", () => {
    const result = engine.analyzeLyrics(draft(["Raat bhar jaage, notebook mein har baat"]));
    expect(result.needs_bpm).toBe(true);
    expect(section(result).bars[0]?.pace).toBeNull();
    expect(
      section(result).notes.some((note) => note.kind === "crowded" || note.kind === "quick"),
    ).toBe(false);
  });

  it("flags hard junctions and dense bars", () => {
    const junction = section(engine.analyzeLyrics(draft(["Waqt sakht shart lagata hai"]))).bars[0];
    expect(junction?.delivery).toContain("hard_junction");
    const strict = section(engine.analyzeLyrics(draft(["Strict scripts on the beat"]))).bars[0];
    expect(strict?.delivery).toContain("hard_junction");
    const dense = section(
      engine.analyzeLyrics(draft(["Zindagiyan kahaniyaan khamoshiyan mohabbatein"])),
    ).bars[0];
    expect(dense?.delivery).toContain("dense");
  });
});

describe("repetition and notes (FR-LYR-14, FR-LYR-15)", () => {
  it("reports the same end word on three bars of a verse, but not of a hook", () => {
    const bars = [
      "Mera saath de mera yaar",
      "Raat ko bhi jaage yaar",
      "Har din mile wohi yaar",
      "Dil ki baat sune pyaar",
    ];
    const verse = section(engine.analyzeLyrics(draft(bars)));
    expect(
      verse.notes.some((note) => note.kind === "repeated_end" && note.text.includes("“yaar”")),
    ).toBe(true);
    const hook = engine.analyzeLyrics({
      sections: [
        { id: "h1", type: "hook", bars: bars.map((text, index) => ({ id: `h${index}`, text })) },
      ],
    });
    expect(section(hook).notes.some((note) => note.kind === "repeated_end")).toBe(false);
  });

  it("reports a repeated three-word phrase", () => {
    const notes = section(
      engine.analyzeLyrics(draft(["Har roz naya hustle, har roz naya masla"])),
    ).notes;
    expect(notes.find((note) => note.kind === "repeated_phrase")?.text).toContain("“har roz naya”");
  });

  it("notes a monorhyme in a long section", () => {
    const bars = [
      "pyaar",
      "yaar",
      "bazaar",
      "intezaar",
      "deedaar",
      "khumaar",
      "sitaar",
      "intezaar dobara",
    ].map((end) => `Sheher mein ${end}`);
    const notes = section(engine.analyzeLyrics(draft(bars))).notes;
    expect(notes.some((note) => note.kind === "monorhyme")).toBe(true);
  });

  it("writes the outlier note with the artist's numbers and words", () => {
    const bars = Array.from({ length: 6 }, () => "Raat ko main likhta hoon apni baat");
    bars.push(
      "Raat ko main likhta hoon apni baat aur phir subah tak sheher ki har gali mein ghoomta",
    );
    const notes = section(engine.analyzeLyrics(draft(bars))).notes;
    const outlier = notes.find((note) => note.kind === "outlier");
    expect(outlier?.text).toMatch(
      /^Bar 7, “…[^”]+”, runs \d+ syllables while verse 1 sits around \d+(\.\d)?\. Trim a few words, or plan a quick double-time run here\.$/u,
    );
  });

  it("names the BPM in a crowded note and stays quiet at a slower tempo", () => {
    const bar = "Raat ki baat mein saath hai jazbaat ki aag aur khwaab ki baarish ka paani";
    const fast = section(engine.analyzeLyrics(draft([bar]), { bpm: 118 })).bars[0];
    const crowdedText = section(engine.analyzeLyrics(draft([bar]), { bpm: 150 })).notes.find(
      (note) => note.kind === "crowded",
    )?.text;
    expect(fast?.pace?.rate).toBeGreaterThan(0);
    expect(crowdedText).toMatch(
      /^Bar 1, “…[^”]+”, packs [\d.]+ syllables a beat; at 150 BPM that is [\d.]+ a second, crowded for this tempo\.$/u,
    );
    expect(
      section(engine.analyzeLyrics(draft([bar]), { bpm: 70 })).notes.some(
        (note) => note.kind === "crowded",
      ),
    ).toBe(false);
  });

  it("explains shorthand, numbers and Urdu script, and keeps at most eight notes ordered by severity", () => {
    const notes = section(
      engine.analyzeLyrics(
        draft([
          "Bht door se aaya 100 baar",
          "شہر کی روشنی",
          "Har roz naya hustle, har roz naya masla",
        ]),
      ),
    ).notes;
    expect(notes.find((note) => note.kind === "estimated")?.text).toBe(
      "'Bht' is read as 'bohat', 2 syllables.",
    );
    expect(notes.some((note) => note.kind === "numbers")).toBe(true);
    expect(notes.some((note) => note.kind === "urdu_script")).toBe(true);
    expect(notes.length).toBeLessThanOrEqual(8);
    const order = { warn: 0, tip: 1, info: 2, praise: 3 } as const;
    const ranks = notes.map((note) => order[note.severity]);
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
  });

  it("praises a multi and explains a radif", () => {
    const notes = section(
      engine.analyzeLyrics(draft(["Yeh meri zindagi hai", "Rab ki bandagi hai"])),
    ).notes;
    expect(notes.find((note) => note.kind === "multi")?.text).toContain("rhyme over 2 syllables");
    expect(notes.find((note) => note.kind === "radif")?.text).toBe(
      "“hai” repeats at the end of bars 1 and 2 as a radif, so the rhyme is read on “zindagi” and “bandagi” before it.",
    );
  });
});

describe("Urdu-script bars, bounds and mix (FR-LYR-21, §7.7, §8)", () => {
  it("gives an Urdu-script bar an end tail and estimated syllables but no internal analysis", () => {
    const result = engine.analyzeLyrics(draft(["Raat ki baat", "شہر کی روشنی میں رات"]));
    const bar = section(result).bars[1];
    expect(bar?.lighter).toBe(true);
    expect(bar?.syllables.estimated).toBe(true);
    expect(bar?.end?.key.length).toBeGreaterThan(0);
    expect(bar?.internal).toEqual([]);
    expect(bar?.delivery).toEqual([]);
  });

  it("cuts a bar over 300 characters and flags it, never throws", () => {
    const long = "raat ".repeat(80);
    const result = engine.analyzeLyrics(draft([long]));
    expect(result.flags).toContain("input_truncated");
    expect(section(result).bars[0]?.text.length).toBe(300);
  });

  it("treats a bar of one repeated word as repetition", () => {
    const bar = engine.analyzeBar("yeah yeah yeah");
    expect(bar.internal.every((pair) => pair.repetition)).toBe(true);
  });

  it("measures the language mix over word tokens", () => {
    expect(engine.languageMix(["Main grind pe hoon, no days off"])).toEqual({
      en_pct: 57,
      ru_pct: 43,
      ur_pct: 0,
    });
    expect(engine.languageMix(engine.analyzeLyrics(draft(["شہر"])))).toEqual({
      en_pct: 0,
      ru_pct: 0,
      ur_pct: 100,
    });
  });

  it("answers on rules alone when no packs are loaded", () => {
    const rules = createEngine();
    const result = rules.analyzeLyrics(
      draft(["Gira tha jab, koi na bana mera yaar", "Aaj wohi log kehte, bhai tu toh hai star"]),
    );
    expect(result.data).toBe("rules");
    expect(result.engine_version).toMatch(/\+rules$/u);
    expect(section(result).scheme.letters).toEqual(["A", "A"]);
    expect(rules.findRhymes("yaar").reason).toBe("no_data");
  });
});

describe("rhyme-tail ranges on marks", () => {
  it("marks the rhyming letters of each word, not the whole word", () => {
    const result = engine.analyzeLyrics(
      draft([
        "Gira tha jab, koi na bana mera yaar",
        "Aaj wohi log kehte, bhai tu toh hai star",
        "Main jaagta raha poori raat",
        "Dil ki baat, time ki baat nahi, rhyme ki baat",
      ]),
    );
    const tail = (barIndex: number, word: string): string => {
      const bar = result.sections[0]?.bars[barIndex];
      const mark = bar?.marks.find(
        (candidate) =>
          bar.tokens[candidate.token_index]?.norm === word && candidate.role !== "multi",
      );
      return mark === undefined ? "" : (bar?.text.slice(mark.tail_start, mark.tail_end) ?? "");
    };
    expect(tail(0, "yaar")).toBe("aar");
    expect(tail(1, "star")).toBe("ar");
    expect(tail(2, "raat")).toBe("aat");
    expect(tail(3, "time")).toBe("ime");
    expect(tail(3, "rhyme")).toBe("yme");
  });
});

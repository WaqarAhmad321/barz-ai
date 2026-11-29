import type { DraftInput } from "../../src/engine/index.js";

const OPENINGS = [
  "Raat bhar",
  "Subah tak",
  "Sheher mein",
  "Gali gali",
  "Mic pe",
  "Dil se",
  "Har pal",
  "Beat pe",
  "Kal tak",
  "Aaj phir",
  "Ghar se",
  "Yaaran naal",
  "Studio vich",
  "Pind ton",
  "Bass pe",
  "Lahore di",
  "Karachi ki",
  "Every night",
  "Jeb mein",
  "Seene mein",
];
const MIDDLES = [
  "likhta hoon main",
  "chalta raha main",
  "sochta hoon main",
  "kudi nu dassan",
  "sach bolun main",
  "flow pe chalun",
  "mehnat karun main",
  "khud ko dhoondun",
  "naam kamaun main",
  "rukna nahi hai",
  "sapne sajaun main",
  "beat ko todun",
  "I keep it",
  "galiyan ghoomun main",
  "dil di gall",
  "hustle karun main",
  "rasta banaun main",
  "sab kuch lutaun",
  "zor lagaun main",
  "never looking back",
];
const ENDS = [
  "apni hi baat",
  "tere hi saath",
  "poori ye raat",
  "dil ki aag",
  "khwab ka raag",
  "meri hi jeet",
  "naya sa geet",
  "har ek street",
  "mera hi yaar",
  "sab ka pyaar",
  "shor aur zor",
  "one more time",
  "yeh meri zindagi",
  "teri hi bandagi",
  "hustle is real",
  "deal pe deal",
  "kudi di chaal",
  "sohni ae gall",
  "on the mic",
  "late at night",
  "money on mind",
  "dil da haal",
  "sab se kamaal",
  "full on flow",
];
const LCG_MULTIPLIER = 1_103_515_245;
const LCG_INCREMENT = 12_345;
const LCG_MODULUS = 2 ** 31;
const SEED = 20_261_126;

/** Every opening, middle and end combination in one fixed shuffled order, so the first n are n distinct bars. */
function shuffledCombinations(): (readonly [string, string, string])[] {
  const all: (readonly [string, string, string])[] = [];
  for (const opening of OPENINGS)
    for (const middle of MIDDLES) for (const end of ENDS) all.push([opening, middle, end]);
  let state = SEED;
  for (let index = all.length - 1; index > 0; index--) {
    state = (state * LCG_MULTIPLIER + LCG_INCREMENT) % LCG_MODULUS;
    const swap = state % (index + 1);
    const here = all[index];
    const there = all[swap];
    if (here === undefined || there === undefined) continue;
    all[index] = there;
    all[swap] = here;
  }
  return all;
}

const COMBINATIONS = shuffledCombinations();

/** An original song of distinct eight-word bars mixing Roman Urdu, Punjabi and English, the same text on every run. */
export function songOf(bars: number, perSection = 16): DraftInput {
  const sections: { id: string; type: string; bars: { id: string; text: string }[] }[] = [];
  for (let index = 0; index < bars; index++) {
    const sectionIndex = Math.floor(index / perSection);
    if (sections[sectionIndex] === undefined)
      sections.push({
        id: `s${sectionIndex}`,
        type: sectionIndex % 2 === 0 ? "verse" : "hook",
        bars: [],
      });
    const [opening, middle, end] = COMBINATIONS[index] ?? ["", "", ""];
    sections[sectionIndex]?.bars.push({ id: `b${index}`, text: `${opening} ${middle} ${end}` });
  }
  return { sections };
}

const WIDE_WORDS_PER_BAR = 8;

/** A song whose bars are drawn without repeats from `words` in one fixed shuffled order: the n bars use n times eight distinct pack words, so no memo is reused across bars. */
export function wideSongOf(words: readonly string[], bars: number, perSection = 16): DraftInput {
  const pool = [...words];
  if (pool.length < bars * WIDE_WORDS_PER_BAR) throw new Error("not enough distinct words");
  let state = SEED;
  for (let index = pool.length - 1; index > 0; index--) {
    state = (state * LCG_MULTIPLIER + LCG_INCREMENT) % LCG_MODULUS;
    const swap = state % (index + 1);
    const here = pool[index];
    const there = pool[swap];
    if (here === undefined || there === undefined) continue;
    pool[index] = there;
    pool[swap] = here;
  }
  const texts = Array.from({ length: bars }, (_, bar) =>
    pool.slice(bar * WIDE_WORDS_PER_BAR, (bar + 1) * WIDE_WORDS_PER_BAR).join(" "),
  );
  return {
    sections: Array.from({ length: Math.ceil(bars / perSection) }, (_, section) => ({
      id: `w${String(section)}`,
      type: section % 2 === 0 ? "verse" : "hook",
      bars: texts
        .slice(section * perSection, (section + 1) * perSection)
        .map((text, index) => ({ id: `w${String(section * perSection + index)}`, text })),
    })),
  };
}

export function p95(samples: readonly number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] ?? 0;
}

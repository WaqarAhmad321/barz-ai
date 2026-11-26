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
];
const MIDDLES = [
  "likhta hoon main",
  "chalta raha main",
  "sochta hoon main",
  "bolta hoon main",
  "jeeta hoon main",
  "dekhta hoon main",
  "ladta raha main",
  "gaata hoon main",
];
const ENDS = [
  "apni baat",
  "tere saath",
  "poori raat",
  "dil ki aag",
  "khwab ka raag",
  "meri jeet",
  "naya geet",
  "har street",
  "mera yaar",
  "sab ka pyaar",
  "shor aur zor",
  "once more",
  "zindagi",
  "bandagi",
  "hustle real",
  "deal pe deal",
];

/** An original 64-bar song of about eight words a bar, built from fixed phrase pools so every run sees the same text. */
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
    const text = `${OPENINGS[index % OPENINGS.length] ?? ""} ${MIDDLES[(index * 3) % MIDDLES.length] ?? ""} ${ENDS[(index * 5) % ENDS.length] ?? ""}`;
    sections[sectionIndex]?.bars.push({ id: `b${index}`, text });
  }
  return { sections };
}

export function p95(samples: readonly number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] ?? 0;
}

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fromArpabet, syllabifyEnglish } from "../../src/engine/english.js";
import {
  loadEngineData,
  type DraftInput,
  type EngineData,
  type Pronunciation,
} from "../../src/engine/index.js";
import { flatPhones, keyOf, type Syllable } from "../../src/engine/phones.js";
import { readRespelling } from "../../src/engine/ru-rules.js";

const DIST = fileURLToPath(new URL("../../data/dist/", import.meta.url));
const FIXTURES = fileURLToPath(new URL("../fixtures/", import.meta.url));

export function bundlePath(): string {
  const name = readdirSync(DIST).find((file) => /^engine-data\.[0-9a-f]{8}\.txt$/u.test(file));
  if (name === undefined)
    throw new Error(
      "No engine-data bundle in shared/data/dist; run pnpm --filter @barz/shared build:data",
    );
  return `${DIST}${name}`;
}

let packs: EngineData | undefined;

/** The real packs, parsed once per test file. */
export function loadPacks(): EngineData {
  packs ??= loadEngineData(readFileSync(bundlePath(), "utf8"));
  return packs;
}

export function fixtureRows(name: string): string[][] {
  return readFileSync(`${FIXTURES}${name}`, "utf8")
    .split("\n")
    .filter((line) => line.length > 0 && !line.startsWith("#"))
    .map((line) => line.split("\t"));
}

function pron(
  word: string,
  lang: "ru" | "en",
  syllables: readonly Syllable[],
  source: Pronunciation["source"],
): Pronunciation[] {
  return [
    {
      word,
      lang,
      syllables,
      phones: flatPhones(syllables),
      key: keyOf(syllables),
      source,
      estimated: false,
    },
  ];
}

/** An English pronunciation straight from CMU-style ARPAbet, so scoring tests do not depend on the packs. */
export function english(word: string, arpabet: string): Pronunciation[] {
  const phones = fromArpabet(arpabet);
  if (phones === null) throw new Error(`bad ARPAbet for ${word}`);
  return pron(word, "en", syllabifyEnglish(phones), "cmudict");
}

/** A Roman Urdu pronunciation from a curated-style respelling such as `bhaa.ee`. */
export function respelled(word: string, respelling: string): Pronunciation[] {
  const syllables = readRespelling(respelling);
  if (syllables === null) throw new Error(`bad respelling for ${word}`);
  return pron(word, "ru", syllables, "curated");
}

export function draft(...sections: readonly (readonly string[])[]): DraftInput {
  return {
    sections: sections.map((bars, sectionIndex) => ({
      id: `s${sectionIndex + 1}`,
      type: "verse",
      bars: bars.map((text, barIndex) => ({ id: `s${sectionIndex + 1}b${barIndex + 1}`, text })),
    })),
  };
}

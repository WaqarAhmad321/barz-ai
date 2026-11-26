import type { EngineData } from "./data.js";
import { englishLetterToSound } from "./en-g2p.js";
import { stressFirstSyllable, syllabifyEnglish } from "./english.js";
import { detectLanguage, isPunjabiWord } from "./langid.js";
import { lookupForm, normalizeWord } from "./normalize.js";
import {
  flatPhones,
  isVowel,
  type Phone,
  keyOf,
  type Dialect,
  type Lang,
  type Pronunciation,
  type PronunciationSource,
  type Syllable,
} from "./phones.js";
import { romanUrduRules } from "./ru-rules.js";
import { charScript, urduScriptSyllables } from "./script.js";
import { tokenize } from "./tokenize.js";

const IZAFAT_SUFFIX = "-e";

interface Reading {
  readonly syllables: readonly Syllable[];
  readonly source: PronunciationSource;
  readonly estimated: boolean;
  readonly headword?: string;
}

function withIzafat(syllables: readonly Syllable[]): Syllable[] {
  const out = [...syllables];
  const last = out.at(-1);
  if (last === undefined) return [{ onset: [], nucleus: "E", coda: [], stress: 0, nasal: false }];
  const moved = last.coda.at(-1);
  if (moved === undefined) {
    out.push({ onset: [], nucleus: "E", coda: [], stress: 0, nasal: false });
    return out;
  }
  out[out.length - 1] = { ...last, coda: last.coda.slice(0, -1) };
  out.push({ onset: [moved], nucleus: "E", coda: [], stress: 0, nasal: false });
  return out;
}

function ruLookup(letters: string, data: EngineData | null | undefined): Reading | null {
  if (data === null || data === undefined) return null;
  const headword = data.ru.has(letters) ? letters : data.ruVariants.get(letters);
  if (headword === undefined) return null;
  const entry = data.ru.get(headword);
  if (entry === undefined) return null;
  const syllables = entry.syllables ?? romanUrduRules(entry.headword).syllables;
  return { syllables, source: entry.source, estimated: false, headword: entry.headword };
}

function enLookup(word: string, data: EngineData | null | undefined): Reading[] {
  if (data === null || data === undefined) return [];
  const entry = data.en.get(word) ?? data.en.get(lookupForm(word));
  if (entry === undefined) return [];
  return entry.prons.slice(0, 2).map((syllables) => ({
    syllables,
    source: entry.source,
    estimated: false,
    headword: entry.word,
  }));
}

function ruReadings(letters: string, data: EngineData | null | undefined): Reading[] {
  const lookup = ruLookup(letters, data);
  if (lookup !== null) return [lookup];
  const rules = romanUrduRules(letters);
  return [{ syllables: rules.syllables, source: "rules", estimated: rules.estimated }];
}

function enReadings(word: string, data: EngineData | null | undefined): Reading[] {
  const found = enLookup(word, data);
  if (found.length > 0) return found;
  const raw = englishLetterToSound(lookupForm(word));
  const voiced = raw.some(isVowel);
  const phones = voiced ? raw : withSyllabicVowel(raw);
  const syllables = syllabifyEnglish(stressFirstSyllable(phones));
  return [{ syllables, source: "g2p", estimated: !voiced }];
}

const SYLLABIC: ReadonlySet<Phone> = new Set(["R", "L", "M", "N"]);

/** Vowelless slang (`skrrt`, `brr`) is said with a syllabic consonant; it is read as a schwa before the first R, L, M or N and doubled letters merge. */
function withSyllabicVowel(phones: readonly Phone[]): Phone[] {
  const merged = phones.filter((phone, index) => phone !== phones[index - 1]);
  if (merged.length === 0) return [];
  const at = merged.findIndex((phone) => SYLLABIC.has(phone));
  const insert = at < 0 ? 1 : at;
  return [...merged.slice(0, insert), "A", ...merged.slice(insert)];
}

function shorthandReadings(
  letters: string,
  data: EngineData | null | undefined,
): { readings: Reading[]; lang: "ru" | "en" } | null {
  const entry = data?.shorthand.get(letters);
  if (entry === undefined) return null;
  const inner =
    entry.lang === "ru" ? ruReadings(entry.target, data) : enReadings(entry.target, data);
  return {
    lang: entry.lang,
    readings: inner.map((reading) => ({
      ...reading,
      source: "shorthand",
      estimated: false,
      headword: entry.target,
    })),
  };
}

function build(
  word: string,
  lang: Lang,
  reading: Reading,
  izafat: boolean,
  dialect: Dialect | undefined,
): Pronunciation {
  const syllables = izafat ? withIzafat(reading.syllables) : [...reading.syllables];
  const base = {
    word,
    lang,
    syllables,
    phones: flatPhones(syllables),
    key: keyOf(syllables),
    source: reading.source,
    estimated: reading.estimated,
  };
  const withHead = reading.headword === undefined ? base : { ...base, headword: reading.headword };
  return dialect === undefined ? withHead : { ...withHead, dialect };
}

function readingsFor(
  letters: string,
  word: string,
  lang: "ru" | "en",
  data: EngineData | null | undefined,
): { readings: Reading[]; lang: "ru" | "en" } {
  const shorthand = shorthandReadings(letters, data);
  if (shorthand !== null && (shorthand.lang === lang || !knownIn(word, lang, data)))
    return shorthand;
  return { readings: lang === "ru" ? ruReadings(letters, data) : enReadings(word, data), lang };
}

function knownIn(word: string, lang: "ru" | "en", data: EngineData | null | undefined): boolean {
  if (data === null || data === undefined) return false;
  const letters = lookupForm(word);
  if (lang === "en") return data.en.has(word) || data.en.has(letters);
  return data.ru.has(letters) || data.ruVariants.has(letters);
}

/** Up to two pronunciations, best first: lookups (shorthand, curated, lexicon, English pack and overrides) before the spelling rules or letter-to-sound (§4, §7.1). */
export function pronounce(word: string, lang?: Lang, data?: EngineData | null): Pronunciation[] {
  const norm = normalizeWord(word.trim());
  const izafat = norm.endsWith(IZAFAT_SUFFIX) && norm.length > IZAFAT_SUFFIX.length;
  const base = izafat ? norm.slice(0, -IZAFAT_SUFFIX.length) : norm;
  const first = base.length === 0 ? "" : String.fromCodePoint(base.codePointAt(0) ?? 0);
  if (charScript(first) === "urdu" || lang === "ur") {
    const syllables = urduScriptSyllables(base);
    if (syllables.length === 0) return [];
    return [build(norm, "ur", { syllables, source: "script", estimated: true }, izafat, undefined)];
  }
  const letters = lookupForm(base);
  if (letters.length === 0) return [];
  const detected: "ru" | "en" =
    lang === "ru" || lang === "en"
      ? lang
      : detectLanguage(tokenize(base), data).find(
            (label) => label.lang === "ru" || label.lang === "en",
          )?.lang === "en"
        ? "en"
        : "ru";
  const dialect: Dialect | undefined =
    detected === "ru" && isPunjabiWord(base, data) ? "pa" : undefined;
  const primary = readingsFor(letters, base, detected, data);
  const out = primary.readings.map((reading) =>
    build(norm, primary.lang, reading, izafat, primary.lang === "ru" ? dialect : undefined),
  );
  if (lang === undefined && out.length < 2) {
    const other: "ru" | "en" = detected === "ru" ? "en" : "ru";
    if (knownIn(base, other, data)) {
      const second = readingsFor(letters, base, other, data).readings[0];
      if (second !== undefined)
        out.push(build(norm, other, second, izafat, other === "ru" ? dialect : undefined));
    }
  }
  return out.filter((pron) => pron.syllables.length > 0).slice(0, 2);
}

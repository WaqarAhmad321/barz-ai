import { englishLetterToSound } from "./en-g2p.js";
import { fromArpabet, stressFirstSyllable, syllabifyEnglish } from "./english.js";
import { decodeSyllables, type Syllable } from "./phones.js";
import { tailClass } from "./families.js";
import { lookupForm, normalizeWord } from "./normalize.js";
import { buildRhymeIndex, type IndexedWord, type RhymeIndex } from "./rhyme-index.js";
import { readRespelling, romanUrduRules } from "./ru-rules.js";
import { sha256Hex } from "./sha256.js";
import {
  FRAGMENT_VOWEL_RUN,
  ONSET_SECOND_LETTERS,
  ONSET_S_CLUSTER_LETTERS,
  RARE_FRAGMENT_LETTERS,
  RARE_RANK,
} from "./weights.js";

export const PACK_FILES = [
  "en-pron.tsv",
  "en-overrides.tsv",
  "ru-lexicon.tsv",
  "ru-curated.tsv",
  "ru-shorthand.tsv",
  "stopwords.tsv",
  "homographs.tsv",
  "blocklist.tsv",
  "langid.json",
] as const;

export type PackFile = (typeof PACK_FILES)[number];
export const MANIFEST_FILE = "manifest.json";
export const BUNDLE_MARKER = "@@ ";

export type RuTag = "pa" | "slang" | "formal" | "name" | "en_loan";
const RU_TAGS: ReadonlySet<string> = new Set(["pa", "slang", "formal", "name", "en_loan"]);

export interface RuEntry {
  readonly headword: string;
  readonly syllables: readonly Syllable[] | null;
  readonly tags: ReadonlySet<RuTag>;
  readonly rank: number;
  readonly source: "lexicon" | "curated";
}

export interface EnEntry {
  readonly word: string;
  readonly prons: readonly (readonly Syllable[])[];
  readonly rank: number;
  readonly source: "cmudict" | "override";
}

export interface ShorthandEntry {
  readonly target: string;
  readonly lang: "ru" | "en";
}

export interface Homograph {
  readonly en: string;
  readonly ru: string;
  readonly always: boolean;
}

export interface LangModel {
  readonly floor: number;
  readonly en: ReadonlyMap<string, number>;
  readonly ru: ReadonlyMap<string, number>;
}

export interface SourceInfo {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly licence: string;
}

export interface EngineData {
  readonly manifestHash: string;
  readonly ru: ReadonlyMap<string, RuEntry>;
  readonly ruVariants: ReadonlyMap<string, string>;
  readonly variantsOf: ReadonlyMap<string, readonly string[]>;
  readonly en: ReadonlyMap<string, EnEntry>;
  readonly shorthand: ReadonlyMap<string, ShorthandEntry>;
  readonly stopwords: { readonly ru: ReadonlySet<string>; readonly en: ReadonlySet<string> };
  readonly langid: LangModel | null;
  readonly homographs: ReadonlyMap<string, Homograph>;
  /** Every listed form of a slur or sexual insult (`blocklist.tsv`); the finder never suggests one. */
  readonly blocked: ReadonlySet<string>;
  readonly sources: readonly SourceInfo[];
  readonly index: RhymeIndex;
}

export class EngineDataError extends Error {
  override readonly name = "EngineDataError";
}

export type EngineDataFiles = Readonly<Record<string, string>>;

/** Splits the one-file bundle (`@@ <name>` markers) back into its files. */
export function splitBundle(bundle: string): Record<string, string> {
  const files: Record<string, string> = {};
  let current: string | null = null;
  let lines: string[] = [];
  const flush = (): void => {
    if (current !== null) files[current] = lines.length === 0 ? "" : `${lines.join("\n")}\n`;
  };
  for (const line of bundle.split("\n")) {
    if (line.startsWith(BUNDLE_MARKER)) {
      flush();
      current = line.slice(BUNDLE_MARKER.length).trim();
      lines = [];
      continue;
    }
    if (current !== null) lines.push(line);
  }
  if (current !== null && lines.at(-1) === "") lines.pop();
  flush();
  return files;
}

export function joinBundle(
  header: string,
  files: Readonly<Record<string, string>>,
  order: readonly string[],
): string {
  let out = header.endsWith("\n") ? header : `${header}\n`;
  for (const name of order) {
    const text = files[name];
    if (text === undefined) continue;
    out += `${BUNDLE_MARKER}${name}\n${text.endsWith("\n") ? text : `${text}\n`}`;
  }
  return out;
}

export function manifestHashOf(fileHashes: Readonly<Record<string, string>>): string {
  const listing = Object.keys(fileHashes)
    .sort()
    .map((name) => `${name} ${fileHashes[name] ?? ""}`)
    .join("\n");
  return sha256Hex(listing);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string") throw new EngineDataError(`manifest field "${key}" is missing`);
  return value;
}

interface Manifest {
  readonly hash: string;
  readonly files: Readonly<Record<string, string>>;
  readonly sources: readonly SourceInfo[];
}

function parseManifest(text: string): Manifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new EngineDataError("manifest.json is not valid JSON; rebuild the packs with build:data");
  }
  if (!isRecord(parsed) || !isRecord(parsed.files))
    throw new EngineDataError("manifest.json has no files table");
  const files: Record<string, string> = {};
  for (const [name, entry] of Object.entries(parsed.files)) {
    if (!isRecord(entry)) throw new EngineDataError(`manifest entry for ${name} is malformed`);
    files[name] = stringField(entry, "sha256");
  }
  const sources: SourceInfo[] = [];
  if (Array.isArray(parsed.sources)) {
    for (const source of parsed.sources) {
      if (!isRecord(source)) continue;
      sources.push({
        id: stringField(source, "id"),
        name: stringField(source, "name"),
        url: stringField(source, "url"),
        licence: stringField(source, "licence"),
      });
    }
  }
  return { hash: stringField(parsed, "hash"), files, sources };
}

function dataRows(text: string | undefined): string[][] {
  if (text === undefined) return [];
  const rows: string[][] = [];
  for (const line of text.split("\n")) {
    if (line.length === 0 || line.startsWith("#")) continue;
    rows.push(line.split("\t"));
  }
  return rows;
}

function splitList(value: string | undefined): string[] {
  if (value === undefined || value.length === 0) return [];
  return value
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function parseTags(value: string | undefined): Set<RuTag> {
  const tags = new Set<RuTag>();
  for (const tag of splitList(value)) {
    if (
      RU_TAGS.has(tag) &&
      (tag === "pa" || tag === "slang" || tag === "formal" || tag === "name" || tag === "en_loan")
    ) {
      tags.add(tag);
    }
  }
  return tags;
}

function parseEnglishCode(code: string): Syllable[] | null {
  return decodeSyllables(code);
}

type Interner = (syllables: readonly Syllable[]) => Syllable[];

/** One shared object per distinct syllable, so the parsed packs hold a few thousand syllables instead of one per word. */
function syllableInterner(): Interner {
  const pool = new Map<string, Syllable>();
  return (syllables) =>
    syllables.map((syllable) => {
      const key = `${syllable.onset.join(" ")}|${syllable.nucleus}|${syllable.coda.join(" ")}|${String(syllable.stress)}|${syllable.nasal ? "~" : ""}`;
      const shared = pool.get(key);
      if (shared !== undefined) return shared;
      pool.set(key, syllable);
      return syllable;
    });
}

function parseArpabet(arpabet: string): Syllable[] | null {
  const phones = fromArpabet(arpabet);
  if (phones === null || phones.length === 0) return null;
  const syllables = syllabifyEnglish(phones);
  return syllables.length === 0 ? null : syllables;
}

function parseLangModel(text: string | undefined): LangModel | null {
  if (text === undefined) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new EngineDataError("langid.json is not valid JSON; rebuild the packs with build:data");
  }
  if (!isRecord(parsed) || typeof parsed.floor !== "number")
    throw new EngineDataError("langid.json is malformed");
  const table = (value: unknown): Map<string, number> => {
    const out = new Map<string, number>();
    if (typeof value !== "string")
      throw new EngineDataError("langid.json trigram table is malformed");
    for (const item of value.split(" ")) {
      if (item.length < 4) continue;
      const tenths = Number(item.slice(3));
      if (Number.isFinite(tenths)) out.set(item.slice(0, 3), -tenths / 10);
    }
    return out;
  };
  return { floor: parsed.floor, en: table(parsed.en), ru: table(parsed.ru) };
}

const VOWEL_LETTERS = "aeiou";

/** A generated spelling no writer would choose: a run of four vowel letters (`gaeea`) or an opening consonant pair no onset allows (`kcha`). */
function isFragmentSpelling(word: string): boolean {
  let run = 0;
  for (const letter of word) {
    run = VOWEL_LETTERS.includes(letter) ? run + 1 : 0;
    if (run >= FRAGMENT_VOWEL_RUN) return true;
  }
  const [first = "", second = ""] = word;
  if (VOWEL_LETTERS.includes(first) || VOWEL_LETTERS.includes(second) || second === "")
    return false;
  if (first === "s") return !ONSET_S_CLUSTER_LETTERS.includes(second);
  return !ONSET_SECOND_LETTERS.includes(second);
}

const ALLOW_LANG = "allow";

/** Headwords the owner reviewed as innocent although one of their spelling variants is blocked. */
function parseBlockAllowlist(text: string | undefined): Set<string> {
  const allowed = new Set<string>();
  for (const [headword, lang] of dataRows(text))
    if (headword !== undefined && lang === ALLOW_LANG) allowed.add(headword);
  return allowed;
}

const ENGLISH_PLURALS = ["s", "es"] as const;

/** Each row's headword and listed forms; an English headword also blocks its plurals (`whores`, `bitches`, `pussies`). */
function parseBlocklist(text: string | undefined): Set<string> {
  const blocked = new Set<string>();
  for (const [headword, lang, forms] of dataRows(text)) {
    if (headword === undefined || headword.length === 0 || lang === ALLOW_LANG) continue;
    const listed = [headword, ...splitList(forms)];
    for (const form of listed) {
      blocked.add(form);
      if (lang !== "en") continue;
      for (const plural of ENGLISH_PLURALS) blocked.add(`${form}${plural}`);
      if (form.endsWith("y")) blocked.add(`${form.slice(0, -1)}ies`);
    }
  }
  return blocked;
}

/** True when a word, after normalisation, is a listed form of a slur or sexual insult or a spelling variant of one. */
export function isBlockedWord(word: string, data: EngineData): boolean {
  const letters = lookupForm(normalizeWord(word.trim()));
  if (data.blocked.has(letters)) return true;
  const headword = data.ruVariants.get(letters);
  return headword !== undefined && data.blocked.has(headword);
}

/** Parses the packs (the bundle text or a map of file name to text) after checking every file against the manifest. */
export function loadEngineData(files: EngineDataFiles | string): EngineData {
  const map = typeof files === "string" ? splitBundle(files) : files;
  const manifestText = map[MANIFEST_FILE];
  if (manifestText === undefined)
    throw new EngineDataError("manifest.json is missing from the packs");
  const manifest = parseManifest(manifestText);
  for (const [name, expected] of Object.entries(manifest.files)) {
    const text = map[name];
    if (text === undefined) throw new EngineDataError(`${name} is missing from the packs`);
    if (sha256Hex(text) !== expected)
      throw new EngineDataError(`${name} does not match its manifest hash`);
  }
  if (manifestHashOf(manifest.files) !== manifest.hash) {
    throw new EngineDataError("the manifest hash does not match its file list");
  }

  const intern = syllableInterner();
  const interned = (syllables: readonly Syllable[] | null): Syllable[] | null =>
    syllables === null ? null : intern(syllables);
  const ru = new Map<string, RuEntry>();
  const ruVariants = new Map<string, string>();
  dataRows(map["ru-lexicon.tsv"]).forEach(([headword, phones, tags, variants], index) => {
    if (headword === undefined || headword.length === 0) return;
    const syllables =
      phones === undefined || phones.length === 0 ? null : interned(decodeSyllables(phones));
    ru.set(headword, {
      headword,
      syllables,
      tags: parseTags(tags),
      rank: index + 1,
      source: "lexicon",
    });
    for (const variant of splitList(variants))
      if (!ruVariants.has(variant)) ruVariants.set(variant, headword);
  });
  dataRows(map["ru-curated.tsv"]).forEach(([word, respelling, tags, variants], index) => {
    if (word === undefined || word.length === 0) return;
    const existing = ru.get(word);
    const syllables =
      respelling === undefined || respelling.length === 0
        ? (existing?.syllables ?? null)
        : interned(readRespelling(respelling));
    const rank = Math.min(existing?.rank ?? Number.POSITIVE_INFINITY, index + 1);
    const merged = new Set<RuTag>([...(existing?.tags ?? []), ...parseTags(tags)]);
    let collapsedRank = rank;
    ruVariants.delete(word);
    for (const variant of splitList(variants)) {
      if (variant === word) continue;
      const misspelt = ru.get(variant);
      if (misspelt?.source === "lexicon") {
        ru.delete(variant);
        collapsedRank = Math.min(collapsedRank, misspelt.rank);
        for (const [spelling, headword] of ruVariants)
          if (headword === variant) ruVariants.set(spelling, word);
      }
      ruVariants.set(variant, word);
    }
    ru.set(word, {
      headword: word,
      syllables,
      tags: merged,
      rank: collapsedRank,
      source: "curated",
    });
  });

  const en = new Map<string, EnEntry>();
  dataRows(map["en-pron.tsv"]).forEach(([word, ...codes], index) => {
    if (word === undefined || word.length === 0) return;
    const written = codes.filter((code) => code.length > 0);
    const prons = (
      written.length === 0
        ? [syllabifyEnglish(stressFirstSyllable(englishLetterToSound(word.replace(/'/gu, ""))))]
        : written.map(parseEnglishCode).filter((pron): pron is Syllable[] => pron !== null)
    ).map(intern);
    if (prons.length > 0 && (prons[0]?.length ?? 0) > 0)
      en.set(word, { word, prons, rank: index + 1, source: "cmudict" });
  });
  dataRows(map["en-overrides.tsv"]).forEach(([word, ...arpabets]) => {
    if (word === undefined || word.length === 0) return;
    const prons = arpabets
      .map(parseArpabet)
      .filter((pron): pron is Syllable[] => pron !== null)
      .map(intern);
    if (prons.length === 0) return;
    const rank = en.get(word)?.rank ?? en.size + 1;
    en.set(word, { word, prons, rank, source: "override" });
  });

  const shorthand = new Map<string, ShorthandEntry>();
  for (const [key, target, lang] of dataRows(map["ru-shorthand.tsv"])) {
    if (key === undefined || target === undefined || target.length === 0) continue;
    shorthand.set(key, { target, lang: lang === "en" ? "en" : "ru" });
  }

  const stopRu = new Set<string>();
  const stopEn = new Set<string>();
  for (const [word, lang] of dataRows(map["stopwords.tsv"])) {
    if (word === undefined) continue;
    if (lang === "en") stopEn.add(word);
    else stopRu.add(word);
  }

  const blocked = parseBlocklist(map["blocklist.tsv"]);

  const homographs = new Map<string, Homograph>();
  for (const [word, en, ruMeaning, always] of dataRows(map["homographs.tsv"])) {
    if (word === undefined || en === undefined || ruMeaning === undefined) continue;
    homographs.set(word, { en, ru: ruMeaning, always: always === "always" });
  }

  const variantsOf = new Map<string, string[]>();
  for (const [variant, headword] of ruVariants) {
    const list = variantsOf.get(headword);
    if (list === undefined) variantsOf.set(headword, [variant]);
    else list.push(variant);
  }

  const allowed = parseBlockAllowlist(map["blocklist.tsv"]);
  const hasBlockedVariant = (word: string): boolean =>
    !allowed.has(word) && (variantsOf.get(word) ?? []).some((variant) => blocked.has(variant));

  /** The finder's index leaves out function words, shorthand, vowelless and blocked words and words with a blocked spelling variant, fragments, and spellings whose written coda is not the one said (`aad` for آڑ, said with the flap). */
  const suggestable = (word: string): boolean =>
    /[aeiou]/u.test(word) &&
    !stopRu.has(word) &&
    !stopEn.has(word) &&
    !shorthand.has(word) &&
    !blocked.has(word) &&
    !hasBlockedVariant(word);
  const words: IndexedWord[] = [];
  for (const entry of ru.values()) {
    if (!suggestable(entry.headword)) continue;
    const generated = entry.source === "lexicon";
    if (generated && isFragmentSpelling(entry.headword)) continue;
    const written = romanUrduRules(entry.headword).syllables;
    const syllables = entry.syllables ?? intern(written);
    const spelledAsSaid = tailClass(written).split("|")[1] === tailClass(syllables).split("|")[1];
    if (!spelledAsSaid) continue;
    const base = {
      text: entry.headword,
      lang: "ru" as const,
      syllables,
      rank: entry.rank,
      rare:
        entry.rank > RARE_RANK ||
        entry.tags.has("name") ||
        (generated && entry.headword.length <= RARE_FRAGMENT_LETTERS),
    };
    words.push(entry.tags.has("pa") ? { ...base, dialect: "pa" } : base);
  }
  for (const entry of en.values()) {
    const syllables = entry.prons[0];
    if (syllables !== undefined && /^[a-z]+$/u.test(entry.word) && suggestable(entry.word))
      words.push({
        text: entry.word,
        lang: "en",
        syllables,
        rank: entry.rank,
        rare: entry.rank > RARE_RANK,
      });
  }

  return {
    index: buildRhymeIndex(words),
    variantsOf,
    manifestHash: manifest.hash,
    ru,
    ruVariants,
    en,
    shorthand,
    stopwords: { ru: stopRu, en: stopEn },
    langid: parseLangModel(map["langid.json"]),
    homographs,
    blocked,
    sources: manifest.sources,
  };
}

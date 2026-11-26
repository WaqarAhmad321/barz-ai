import type { EngineData } from "./data.js";
import { lookupForm } from "./normalize.js";
import type { Dialect } from "./phones.js";
import type { Token } from "./tokenize.js";
import {
  LANG_CLOSED_CLASS_LOG,
  LANG_HOMOGRAPH_CUE_LOG,
  LANG_OOV_LOG,
  LANG_OTHER_KNOWN_LOG,
  LANG_PUNJABI_PAIR_SHARE,
  LANG_PUNJABI_PAIR_WORDS,
  LANG_PUNJABI_SHARE,
  LANG_SWITCH_LOG,
  LANG_TRIGRAM_FLOOR,
  LANG_ZIPF_NORMALISER,
  LANG_ZIPF_OFFSET,
} from "./weights.js";

export type TokenLang = "ru" | "en" | "ur" | "none";

export interface LanguageLabel {
  readonly lang: TokenLang;
  readonly dialect?: Dialect;
  readonly confidence: number;
}

export const RU_CLOSED_CLASS: ReadonlySet<string> = new Set([
  "hai",
  "ka",
  "ki",
  "ke",
  "ko",
  "se",
  "mein",
  "nahi",
  "tu",
  "tum",
  "hum",
  "ye",
  "wo",
  "jo",
  "bhi",
  "hain",
  "tha",
  "thi",
  "hoon",
  "ho",
  "kya",
  "mera",
  "meri",
  "mere",
  "tera",
  "teri",
  "tere",
  "aur",
  "ne",
  "pe",
  "toh",
  "yeh",
  "woh",
  "aap",
  "kuch",
  "sab",
  "koi",
  "nahin",
  "hi",
  "ab",
  "phir",
  "kaise",
]);

export const EN_CLOSED_CLASS: ReadonlySet<string> = new Set([
  "the",
  "and",
  "of",
  "you",
  "my",
  "i'm",
  "is",
  "are",
  "i",
  "it",
  "that",
  "this",
  "with",
  "for",
  "on",
  "your",
  "we",
  "they",
  "what",
  "was",
  "be",
  "just",
  "like",
  "don't",
  "can't",
  "it's",
  "you're",
]);

/** Words that are common in both languages; only their neighbours decide (§7.4). */
export const HOMOGRAPHS: ReadonlySet<string> = new Set([
  "main",
  "to",
  "is",
  "us",
  "par",
  "door",
  "bat",
  "jab",
  "sun",
  "he",
  "hay",
  "me",
  "the",
  "do",
  "so",
  "hi",
  "man",
  "bar",
]);

const MAIN_RU_CUES: ReadonlySet<string> = new Set([
  "hoon",
  "hun",
  "tha",
  "thi",
  "raha",
  "rahi",
  "rha",
  "rhi",
  "bhi",
  "toh",
  "kya",
  "kaise",
  "nahi",
  "nhi",
  "nai",
  "gaya",
  "gayi",
  "karta",
  "karti",
  "sakta",
  "sakti",
  "chahta",
  "chahti",
  "apna",
  "apni",
  "khud",
  "hi",
  "jaanta",
  "janta",
  "aaya",
  "aayi",
  "hun",
  "hu",
]);

export const PUNJABI_MARKERS: ReadonlySet<string> = new Set([
  "assi",
  "asi",
  "tusi",
  "tussi",
  "sanu",
  "saanu",
  "tenu",
  "tainu",
  "menu",
  "mainu",
  "kithe",
  "ithe",
  "othe",
  "jithe",
  "kiddan",
  "kidda",
  "munda",
  "munde",
  "mundey",
  "kudi",
  "kuri",
  "kudiyan",
  "gall",
  "vekh",
  "vekho",
  "sohna",
  "sohni",
  "karde",
  "karda",
  "kardi",
  "janda",
  "jande",
  "jandi",
  "aunda",
  "aunde",
  "aundi",
  "hunda",
  "hunde",
  "hundi",
  "naal",
  "vich",
  "vi",
  "hor",
  "saada",
  "sadda",
  "tuhada",
  "tuhanu",
  "pind",
  "chakk",
  "jatt",
  "gabru",
  "kenda",
  "kende",
  "dasso",
  "dass",
  "ae",
  "si",
  "hun",
  "jado",
  "jadon",
  "kise",
  "chahida",
  "chahidi",
  "saadi",
  "saade",
  "tuhadi",
  "tuhade",
  "kehnde",
  "kehnda",
  "painda",
  "kalla",
  "kalli",
  "da",
  "dian",
  "diyan",
  "nu",
  "ton",
  "ithon",
  "kithon",
  "kinna",
  "kinni",
  "assan",
  "sadde",
  "saddi",
]);

const RU_PATTERNS: readonly (readonly [RegExp, number])[] = [
  [/aa/u, 2.5],
  [/(kh|gh|bh|dh|jh|chh|rh)/u, 1.5],
  [/(ain|ein|aan|oon|iyan|iye|ayi)$/u, 1.5],
  [/[^aeiou]a$/u, 1.2],
  [/[^aeiouy]i$/u, 1],
  [/q[^u]|q$/u, 1.5],
  [/^[^aeiou]+$/u, 1],
  [/(ii|uu)/u, 1],
];

const EN_PATTERNS: readonly (readonly [RegExp, number])[] = [
  [/(ing|tion|ght|ould|ness|ment)$/u, 2.5],
  [/ck|wh|ph[aeiou]|x/u, 1.5],
  [/'/u, 1.5],
  [/(ea|ou|ow|oa|ie)/u, 0.8],
  [/[^aeiou]y$/u, 1],
  [/[^aeiou]e$/u, 0.6],
  [/c[^h]/u, 1],
  [/(ed|er|ly|es)$/u, 0.8],
  [/^(str|spr|scr|st|sp|sk|sl|sm|sn|tr|dr|gr|br|cr|fr|pr|pl|cl|bl|fl|gl)/u, 1.5],
  [/(nd|nt|ft|ld|lk|rk|ys|ff|ss|ll)$/u, 1.2],
  [/(ay|oa|ee[^n])/u, 0.6],
];

const CLAUSE_PUNCT = new Set([",", ".", ";", "!", "?", ":", "-", "—", "–", "|", "/"]);
const RULES_ONLY_BASE = -4;

function zipf(rank: number): number {
  return -Math.log(rank + LANG_ZIPF_OFFSET) - LANG_ZIPF_NORMALISER;
}

function trigramScore(word: string, table: ReadonlyMap<string, number>, floor: number): number {
  const padded = `^^${word}$`;
  let total = 0;
  for (let index = 0; index + 3 <= padded.length; index++) {
    total += Math.max(table.get(padded.slice(index, index + 3)) ?? floor, LANG_TRIGRAM_FLOOR);
  }
  return total;
}

function patternScore(word: string, patterns: readonly (readonly [RegExp, number])[]): number {
  let total = 0;
  for (const [pattern, weight] of patterns) if (pattern.test(word)) total += weight;
  return total;
}

interface Emission {
  readonly ru: number;
  readonly en: number;
}

function ruRank(word: string, data: EngineData): number | null {
  const entry = data.ru.get(word) ?? data.ru.get(data.ruVariants.get(word) ?? "");
  return entry?.rank ?? null;
}

function emission(word: string, data: EngineData | null | undefined): Emission {
  const letters = lookupForm(word);
  if (data === null || data === undefined) {
    const ru = RU_CLOSED_CLASS.has(letters)
      ? LANG_CLOSED_CLASS_LOG
      : RULES_ONLY_BASE +
        patternScore(letters, RU_PATTERNS) -
        patternScore(letters, EN_PATTERNS) * 0.5;
    const en = EN_CLOSED_CLASS.has(word)
      ? LANG_CLOSED_CLASS_LOG
      : RULES_ONLY_BASE +
        patternScore(word, EN_PATTERNS) -
        patternScore(letters, RU_PATTERNS) * 0.5;
    return { ru, en };
  }
  const shorthand = data.shorthand.get(letters);
  const model = data.langid;
  const ruKnown =
    RU_CLOSED_CLASS.has(letters) || shorthand?.lang === "ru" || ruRank(letters, data) !== null;
  const enKnown =
    EN_CLOSED_CLASS.has(word) ||
    shorthand?.lang === "en" ||
    data.en.has(word) ||
    data.en.has(letters);
  const oov = (lang: "ru" | "en"): number =>
    LANG_OOV_LOG +
    (model === null ? RULES_ONLY_BASE * 3 : trigramScore(letters, model[lang], model.floor)) +
    ((lang === "ru" ? enKnown : ruKnown) ? LANG_OTHER_KNOWN_LOG : 0);
  let ru: number;
  let en: number;
  if (RU_CLOSED_CLASS.has(letters)) ru = LANG_CLOSED_CLASS_LOG;
  else if (shorthand?.lang === "ru") ru = LANG_CLOSED_CLASS_LOG;
  else {
    const rank = ruRank(letters, data);
    ru = rank === null ? oov("ru") : zipf(rank);
  }
  if (EN_CLOSED_CLASS.has(word)) en = LANG_CLOSED_CLASS_LOG;
  else if (shorthand?.lang === "en") en = LANG_CLOSED_CLASS_LOG;
  else {
    const entry = data.en.get(word) ?? data.en.get(letters);
    en = entry === undefined ? oov("en") : zipf(entry.rank);
  }
  return { ru, en };
}

function homographCue(word: string, index: number, words: readonly Token[]): Emission {
  if (word !== "main") return { ru: 0, en: 0 };
  const following = words.slice(index + 1, index + 7).map((token) => lookupForm(token.norm));
  if (following.some((candidate) => MAIN_RU_CUES.has(candidate)))
    return { ru: LANG_HOMOGRAPH_CUE_LOG, en: 0 };
  return { ru: 0, en: 0 };
}

function logAdd(a: number, b: number): number {
  const high = Math.max(a, b);
  return high + Math.log(Math.exp(a - high) + Math.exp(b - high));
}

/** Labels each token's language with a two-state Viterbi pass over the bar's Latin words (§7.4); confidence is the forward-backward posterior. */
export function detectLanguage(
  tokens: readonly Token[],
  data?: EngineData | null,
): LanguageLabel[] {
  const labels: LanguageLabel[] = tokens.map((token) =>
    token.kind === "word" && token.script === "urdu"
      ? { lang: "ur", confidence: 1 }
      : { lang: "none", confidence: 1 },
  );
  const latin: number[] = [];
  tokens.forEach((token, index) => {
    if (token.kind === "word" && token.script === "latin") latin.push(index);
  });
  if (latin.length === 0) return labels;
  const words = latin
    .map((index) => tokens[index])
    .filter((token): token is Token => token !== undefined);
  const emissions: Emission[] = words.map((token, position) => {
    const word = token.norm.endsWith("-e") ? token.norm.slice(0, -2) : token.norm;
    const base = emission(word, data);
    const letters = lookupForm(word);
    if (HOMOGRAPHS.has(letters)) {
      const neutral = Math.max(base.ru, base.en);
      const cue = homographCue(letters, position, words);
      return { ru: neutral + cue.ru, en: neutral + cue.en };
    }
    return base;
  });
  const switchCost = words.map((token, position) => {
    if (position === 0) return 0;
    const previous = latin[position - 1] ?? 0;
    const current = latin[position] ?? 0;
    const clause = tokens
      .slice(previous + 1, current)
      .some((between) => CLAUSE_PUNCT.has(between.norm));
    const isName = (candidate: Token | undefined, at: number): boolean =>
      candidate !== undefined && candidate.capitalised && at > 0 && isUnknown(candidate.norm, data);
    if (isName(token, position) || isName(words[position - 1], position - 1)) return 0;
    return clause ? LANG_SWITCH_LOG / 2 : LANG_SWITCH_LOG;
  });
  const states = ["ru", "en"] as const;
  const count = words.length;
  const score = (position: number, state: 0 | 1): number => {
    const value = emissions[position];
    if (value === undefined) return 0;
    return state === 0 ? value.ru : value.en;
  };
  const viterbi: [number, number][] = [];
  const back: [0 | 1, 0 | 1][] = [];
  viterbi.push([score(0, 0), score(0, 1)]);
  back.push([0, 1]);
  for (let position = 1; position < count; position++) {
    const previous = viterbi[position - 1] ?? [0, 0];
    const penalty = switchCost[position] ?? LANG_SWITCH_LOG;
    const row: [number, number] = [0, 0];
    const from: [0 | 1, 0 | 1] = [0, 1];
    for (const state of [0, 1] as const) {
      const other = state === 0 ? 1 : 0;
      const stay = previous[state];
      const change = previous[other] + penalty;
      from[state] = stay >= change ? state : other;
      row[state] = Math.max(stay, change) + score(position, state);
    }
    viterbi.push(row);
    back.push(from);
  }
  const path: (0 | 1)[] = new Array<0 | 1>(count).fill(0);
  const lastRow = viterbi[count - 1] ?? [0, 0];
  path[count - 1] = lastRow[0] >= lastRow[1] ? 0 : 1;
  for (let position = count - 1; position > 0; position--) {
    const state = path[position] ?? 0;
    path[position - 1] = back[position]?.[state] ?? 0;
  }
  const forward: [number, number][] = [];
  forward.push([score(0, 0), score(0, 1)]);
  for (let position = 1; position < count; position++) {
    const previous = forward[position - 1] ?? [0, 0];
    const penalty = switchCost[position] ?? LANG_SWITCH_LOG;
    forward.push([
      logAdd(previous[0], previous[1] + penalty) + score(position, 0),
      logAdd(previous[1], previous[0] + penalty) + score(position, 1),
    ]);
  }
  const backward: [number, number][] = new Array<[number, number]>(count).fill([0, 0]);
  for (let position = count - 2; position >= 0; position--) {
    const next = backward[position + 1] ?? [0, 0];
    const penalty = switchCost[position + 1] ?? LANG_SWITCH_LOG;
    const ru = score(position + 1, 0) + next[0];
    const en = score(position + 1, 1) + next[1];
    backward[position] = [logAdd(ru, en + penalty), logAdd(en, ru + penalty)];
  }
  const ruPositions: number[] = [];
  let punjabi = 0;
  path.forEach((state, position) => {
    const tokenIndex = latin[position];
    const token = words[position];
    if (tokenIndex === undefined || token === undefined) return;
    const f = forward[position] ?? [0, 0];
    const b = backward[position] ?? [0, 0];
    const ru = f[0] + b[0];
    const en = f[1] + b[1];
    const total = logAdd(ru, en);
    const confidence = Math.exp((state === 0 ? ru : en) - total);
    const lang = states[state];
    const isPunjabi = lang === "ru" && isPunjabiWord(token.norm, data);
    if (lang === "ru") {
      ruPositions.push(tokenIndex);
      if (isPunjabi) punjabi++;
    }
    labels[tokenIndex] = isPunjabi
      ? { lang, dialect: "pa", confidence: round3(confidence) }
      : { lang, confidence: round3(confidence) };
  });
  const share = ruPositions.length === 0 ? 0 : punjabi / ruPositions.length;
  if (
    (punjabi > 0 && share >= LANG_PUNJABI_SHARE) ||
    (punjabi >= LANG_PUNJABI_PAIR_WORDS && share >= LANG_PUNJABI_PAIR_SHARE)
  ) {
    for (const index of ruPositions) {
      const label = labels[index];
      if (label !== undefined) labels[index] = { ...label, dialect: "pa" };
    }
  }
  return labels;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function isUnknown(norm: string, data: EngineData | null | undefined): boolean {
  const letters = lookupForm(norm);
  if (RU_CLOSED_CLASS.has(letters) || EN_CLOSED_CLASS.has(norm) || HOMOGRAPHS.has(letters))
    return false;
  if (data === null || data === undefined) return false;
  return (
    ruRank(letters, data) === null &&
    !data.en.has(norm) &&
    !data.en.has(letters) &&
    !data.shorthand.has(letters)
  );
}

export function isPunjabiWord(norm: string, data: EngineData | null | undefined): boolean {
  const letters = lookupForm(norm.endsWith("-e") ? norm.slice(0, -2) : norm);
  if (PUNJABI_MARKERS.has(letters)) return true;
  if (data === null || data === undefined) return false;
  const entry = data.ru.get(letters) ?? data.ru.get(data.ruVariants.get(letters) ?? "");
  return entry?.tags.has("pa") ?? false;
}

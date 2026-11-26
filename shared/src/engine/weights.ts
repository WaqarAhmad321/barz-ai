import type { Consonant, Vowel } from "./phones.js";

export const RULES_VERSION = "1.0.0";

export const FINAL_NUCLEUS_WEIGHT = 0.65;
export const FINAL_CODA_WEIGHT = 0.35;
export const CHAIN_NUCLEUS_WEIGHT = 0.85;
export const CHAIN_CODA_WEIGHT = 0.15;
export const CHAIN_LINK_THRESHOLD = 0.75;
export const CHAIN_MAX = 4;
export const MULTI_FINAL_WEIGHT = 0.7;
export const MULTI_CHAIN_WEIGHT = 0.3;

export const PERFECT_THRESHOLD = 0.95;
export const SLANT_THRESHOLD = 0.72;
export const ASSONANCE_NUCLEUS_THRESHOLD = 0.85;
export const WEAK_THRESHOLD = 0.55;
/** Below this final-vowel similarity no coda can lift a pair to slant, and assonance needs more, so the pair is never a rhyme. */
export const RHYME_NUCLEUS_FLOOR = Math.min(
  (SLANT_THRESHOLD - FINAL_CODA_WEIGHT) / FINAL_NUCLEUS_WEIGHT,
  ASSONANCE_NUCLEUS_THRESHOLD,
);
export const SUFFIX_PRECEDING_DIFFERENT = 0.7;

export const VOWEL_UNLISTED = 0.2;
export const NASAL_MISMATCH = 0.9;
export const DIPHTHONG_FROM_HIATUS: Readonly<Record<"AY" | "AW" | "OY", number>> = {
  AY: 0.9,
  AW: 0.85,
  OY: 0.9,
};

const VOWEL_PAIRS: readonly (readonly [Vowel, Vowel, number])[] = [
  ["I", "II", 0.75],
  ["U", "UU", 0.75],
  ["A", "AA", 0.75],
  ["E", "AE", 0.85],
  ["O", "AU", 0.85],
  ["A", "U", 0.6],
  ["AW", "AU", 0.6],
  ["AW", "O", 0.6],
  ["E", "II", 0.55],
  ["AA", "AU", 0.55],
  ["O", "UU", 0.55],
  ["AY", "AA", 0.55],
  ["OY", "O", 0.55],
  ["I", "E", 0.5],
  ["AE", "A", 0.5],
  ["U", "O", 0.5],
  ["AY", "AE", 0.5],
  ["AW", "AA", 0.5],
  ["OY", "AU", 0.5],
  ["AE", "AA", 0.45],
  ["AY", "II", 0.4],
];

/** Pair tables as nested maps, so a lookup never builds a string key. */
function pairTable<T extends string>(
  pairs: readonly (readonly [T, T, number])[],
): ReadonlyMap<T, ReadonlyMap<T, number>> {
  const table = new Map<T, Map<T, number>>();
  const put = (a: T, b: T, value: number): void => {
    const row = table.get(a) ?? new Map<T, number>();
    row.set(b, value);
    table.set(a, row);
  };
  for (const [a, b, value] of pairs) {
    put(a, b, value);
    put(b, a, value);
  }
  return table;
}

const VOWEL_TABLE = pairTable(VOWEL_PAIRS);

export function vowelSimilarity(a: Vowel, b: Vowel): number {
  if (a === b) return 1;
  return VOWEL_TABLE.get(a)?.get(b) ?? VOWEL_UNLISTED;
}

export const CODA_SAME = 1;
export const CODA_BOTH_OPEN = 1;
export const CODA_OPEN_VS_H = 0.85;
export const CODA_NASAL_VS_N = 0.92;
/** Lowered from the spec's 0.35: at 0.35 every open `-aa` word slant-rhymes with every `-aar`, `-aat`, `-aam` word and one family swallows a verse. */
export const CODA_OPEN_VS_CLOSED = 0.15;
export const CODA_UNMATCHED_FACTOR = 0.85;
/** Lowered from the spec's 0.2: at 0.2 a same-vowel pair with unrelated codas (`deal`/`jeet`) lands exactly on the slant line, and J-LYR-07 requires it to fail. */
export const CODA_UNRELATED = 0.1;

const CONSONANT_PAIRS: readonly (readonly [Consonant, Consonant, number])[] = [
  ["P", "B", 0.8],
  ["T", "D", 0.8],
  ["K", "G", 0.8],
  ["F", "V", 0.8],
  ["S", "Z", 0.8],
  ["CH", "JH", 0.8],
  ["SH", "ZH", 0.8],
  ["K", "X", 0.8],
  ["G", "GH", 0.8],
  ["N", "NG", 0.8],
  ["Z", "ZH", 0.8],
  ["M", "N", 0.7],
  ["M", "NG", 0.7],
  ["S", "SH", 0.7],
  ["T", "TH", 0.6],
  ["D", "DH", 0.6],
  ["P", "F", 0.55],
  ["L", "R", 0.5],
];

const PLOSIVES: ReadonlySet<Consonant> = new Set(["P", "B", "T", "D", "K", "G"]);
export const PLOSIVE_OTHER_PLACE = 0.65;

const CONSONANT_TABLE = pairTable(CONSONANT_PAIRS);

export function consonantSimilarity(a: Consonant, b: Consonant): number {
  if (a === b) return CODA_SAME;
  const listed = CONSONANT_TABLE.get(a)?.get(b);
  if (listed !== undefined) return listed;
  if (PLOSIVES.has(a) && PLOSIVES.has(b)) return PLOSIVE_OTHER_PLACE;
  return CODA_UNRELATED;
}

export const SUFFIX_SYLLABLES: ReadonlySet<string> = new Set([
  "nAA",
  "nE",
  "nII",
  "tAA",
  "tE",
  "tII",
  "gAA",
  "gE",
  "gII",
  "kAA",
  "kE",
  "kII",
  "yAA",
  "yE",
]);

/** Inside a bar and between neighbours, a match on one open final syllable of two longer words (`bana`/`mera`) is too common in Urdu to mark; it needs a chain of this length. One-syllable words (`fly`/`high`) are exempt. */
export const INTERNAL_OPEN_MIN_CHAIN = 2;
export const RADIF_MAX_TOKENS = 3;
export const RADIF_MIN_BARS = 2;
/** The design system's `--rhyme-1` to `--rhyme-10`; an eleventh live family is shown by its letter only. */
export const SLOT_COUNT = 10;

export const OUTLIER_MIN_SECTION_BARS = 4;
export const OUTLIER_MIN_DIFF = 4;
export const OUTLIER_MEDIAN_SHARE = 0.3;
export const BEATS_PER_BAR = 4;
export const RATE_CROWDED = 8.5;
export const RATE_QUICK = 7;
export const HARD_JUNCTION_CONSONANTS = 4;
export const DENSE_WORD_SYLLABLES = 4;
export const DENSE_WORD_COUNT = 3;
export const REPEATED_END_WORD_BARS = 3;
export const REPEATED_PHRASE_TOKENS = 3;
export const MONORHYME_MIN_BARS = 8;
export const MONORHYME_SHARE = 0.75;
export const NOTES_PER_SECTION = 8;
/** A note quotes at most this many words from the end of a bar. */
export const NOTE_QUOTE_WORDS = 5;
/** A scheme break is looked for only in sections this long, and at most this many bars may break it. */
export const SCHEME_BREAK_MIN_BARS = 4;
export const SCHEME_BREAKS_MAX = 2;
/** A new section must rhyme at least this share of its lines unless the request says otherwise. */
export const CONTRACT_DEFAULT_RHYMED_SHARE = 0.5;
/** A contract lists this many finder words for each of up to this many partner sounds. */
export const CONTRACT_CANDIDATES_PER_PARTNER = 15;
export const CONTRACT_PARTNER_SOUNDS_MAX = 3;
/** Below this confidence in a token's language, both readings of a homograph fit the bar. */
export const WORDPLAY_CONFIDENCE = 0.9;

export const LANG_SWITCH_LOG = Math.log(0.15);
export const LANG_CLOSED_CLASS_LOG = Math.log(0.9);
export const LANG_ZIPF_OFFSET = 2;
export const LANG_ZIPF_NORMALISER = 2.4;
export const LANG_OOV_LOG = Math.log(0.04);
/** A word missing from one pack but present in the other is far more likely the other language's. */
export const LANG_OTHER_KNOWN_LOG = Math.log(0.05);
export const LANG_TRIGRAM_FLOOR = -9;
export const LANG_HOMOGRAPH_CUE_LOG = 2.5;
/** A bar is Punjabi throughout, so shared words (haan, dil, yaar) in it are tagged pa too, when Punjabi-only words make up this share of its Roman Urdu tokens... */
export const LANG_PUNJABI_SHARE = 0.5;
/** ...or when at least this many Punjabi-only words make up this smaller share. */
export const LANG_PUNJABI_PAIR_WORDS = 2;
export const LANG_PUNJABI_PAIR_SHARE = 0.15;

export const FINDER_QUERY_MAX = 40;
export const FINDER_RESULT_LIMIT = 60;
/** Buckets are read in frequency order up to these caps, except the words that share a multi's last onset (`-gi` for `zindagi`), which are read whole so a rare echo (`bandagi`) is always scored. The Multi filter and a syllable filter read every bucket whole. */
export const FINDER_CHAIN_BUCKET_CAP = 800;
export const FINDER_EXACT_BUCKET_CAP = 800;
export const FINDER_NEIGHBOUR_BUCKET_CAP = 200;
export const FINDER_ASSONANCE_BUCKET_CAP = 80;
/** Up to a third of the results are kept for each language's multisyllabic rhymes, so English multis still show for an Urdu query. */
export const FINDER_MULTI_SHARE_DIVISOR = 3;
/** A word past this rank in its frequency list (FrequencyWords for English, informal counts for the lexicon) is rare: it ranks a little lower and carries a chip. */
export const RARE_RANK = 10_000;
/** Generated headwords this short are often fragments or rare spellings, so they rank as rare too. */
export const RARE_FRAGMENT_LETTERS = 3;
export const RARE_PENALTY = 0.05;
/** A generated spelling with this many vowel letters in a row (`gaeea`) is an annotator's one-off, never a suggestion. */
export const FRAGMENT_VOWEL_RUN = 4;
/** Letters that can follow a first consonant in a Roman Urdu or English onset (`bh`, `pyaar`, `khwab`, `kr`, `pl`); any other opening pair (`kcha`) is a fragment. */
export const ONSET_SECOND_LETTERS = "hyrlwv";
export const ONSET_S_CLUSTER_LETTERS = "ptkmnlwchq";

/** A target flow is met when every new bar lands within this many syllables per beat of the target. */
export const FLOW_TOLERANCE_PER_BEAT = 0.5;
/** Below this many syllables per second a bar reads as relaxed. */
export const RELAXED_RATE = 4;
export const SYLLABLE_DRIFT_MAX = 2;

export const BAR_TEXT_MAX = 300;
export const SECTIONS_MAX = 40;
export const SECTION_BARS_MAX = 64;
export const DRAFT_BARS_MAX = 400;
export const DRAFT_TEXT_MAX = 60_000;

/** Language scores of a word when no trigram model is loaded. */
export const LANG_RULES_ONLY_BASE = -4;

/** Spelling cues for Roman Urdu: each pattern that matches adds its weight to the word's score. */
export const LANG_RU_PATTERNS: readonly (readonly [RegExp, number])[] = [
  [/aa/u, 2.5],
  [/(kh|gh|bh|dh|jh|chh|rh)/u, 1.5],
  [/(ain|ein|aan|oon|iyan|iye|ayi)$/u, 1.5],
  [/[^aeiou]a$/u, 1.2],
  [/[^aeiouy]i$/u, 1],
  [/q[^u]|q$/u, 1.5],
  [/^[^aeiou]+$/u, 1],
  [/(ii|uu)/u, 1],
];

/** Spelling cues for English, weighed like the Roman Urdu ones. */
export const LANG_EN_PATTERNS: readonly (readonly [RegExp, number])[] = [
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

/** Entries an analysis cache table holds before it is emptied. */
export const ANALYSIS_CACHE_LIMIT = 4000;

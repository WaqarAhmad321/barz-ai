import {
  analyzeLyrics as analyzeLyricsWith,
  createAnalysisCache as createCacheWith,
  createAnalysisCacheIn,
  type AnalysisCache,
  type AnalyzeOptions,
  type DraftInput,
  type LyricsAnalysis,
} from "./analyze.js";
import { analyzeBarIn, type BarAnalysis } from "./bar.js";
import {
  makeContext,
  phraseFromText,
  phraseOf,
  pronounceIn,
  scoreIn,
  type EngineContext,
  type Phrase,
} from "./context.js";
import {
  checkRhymesIn,
  rhymeContractIn,
  type ContractTarget,
  type RhymeCheck,
  type RhymeContract,
} from "./contract.js";
import type { EngineData } from "./data.js";
import { findRhymesIn, type FinderOptions, type FinderResult } from "./finder.js";
import { detectLanguage as detectLanguageWith, type LanguageLabel } from "./langid.js";
import { languageMixOf, type LanguageMix } from "./mix.js";
import type { Lang, Pronunciation } from "./phones.js";
import { readableSyllables } from "./readable.js";
import type { RhymeScore } from "./score.js";
import { detectScript, type Script } from "./script.js";
import { tokenize, type Token } from "./tokenize.js";
import { engineVersionFor } from "./version.js";
import { wordplayCandidates as wordplayFor, type WordplayCandidate } from "./wordplay.js";

export { ENGINE_VERSION } from "./version.js";
export { RULES_VERSION } from "./weights.js";
export { PHONE_IPA, VOWELS, CONSONANTS } from "./phones.js";
export type {
  Consonant,
  Dialect,
  Lang,
  Phone,
  Pronunciation,
  PronunciationSource,
  Syllable,
  Vowel,
} from "./phones.js";
export { loadEngineData, EngineDataError, PACK_FILES, MANIFEST_FILE } from "./data.js";
export type { EngineData, EngineDataFiles, SourceInfo } from "./data.js";
export { detectScript, tokenize };
export type { Script, Token };
export type { TokenKind } from "./tokenize.js";
export type { LanguageLabel, TokenLang } from "./langid.js";
export type { RhymeFlag, RhymeKind, RhymeScore } from "./score.js";
export type { AnalyzedToken, BarAnalysis, InternalPair } from "./bar.js";
export type {
  AnalysisCache,
  AnalyzeOptions,
  BarEnd,
  BarResult,
  DraftBarInput,
  DraftInput,
  DraftSectionInput,
  LyricsAnalysis,
  MarkRole,
  RhymeMark,
  SectionResult,
} from "./analyze.js";
export type { Family, FamilyMember, SlotMap } from "./families.js";
export type {
  DeliveryFlag,
  Junction,
  Pace,
  SectionMetrics,
  Subdivision,
  TempoClass,
} from "./flow.js";
export type { Note, NoteKind, NoteSeverity } from "./notes.js";
export type { SchemePattern } from "./scheme.js";
export type {
  FinderFilter,
  FinderLanguage,
  FinderOptions,
  FinderReason,
  FinderResult,
  RhymeCandidate,
  FinderSyllables,
} from "./finder.js";
export type {
  CheckFlag,
  CheckPair,
  CheckedLine,
  ContractLine,
  ContractPartner,
  ContractTarget,
  RhymeCheck,
  RhymeContract,
} from "./contract.js";
export type { LanguageMix } from "./mix.js";
export type { WordplayCandidate } from "./wordplay.js";
export type { Homograph } from "./data.js";

export interface SyllableCount {
  readonly count: number;
  readonly estimated: boolean;
  readonly parts: readonly {
    readonly text: string;
    readonly count: number;
    readonly estimated: boolean;
    readonly syllables: string;
  }[];
}

export interface Engine {
  readonly version: string;
  readonly data: EngineData | null;
  detectScript(text: string): Script;
  tokenize(bar: string): Token[];
  detectLanguage(tokens: readonly Token[]): LanguageLabel[];
  pronounce(word: string, lang?: Lang): Pronunciation[];
  soundKey(word: string, opts?: { readonly lang?: Lang }): string;
  syllables(text: string): SyllableCount;
  scoreRhyme(
    a: string | readonly Pronunciation[],
    b: string | readonly Pronunciation[],
  ): RhymeScore;
  findRhymes(query: string, opts?: FinderOptions): FinderResult;
  analyzeBar(text: string): BarAnalysis;
  analyzeLyrics(draft: DraftInput, opts?: AnalyzeOptions): LyricsAnalysis;
  createAnalysisCache(): AnalysisCache;
  rhymeContract(analysis: LyricsAnalysis, target: ContractTarget): RhymeContract;
  checkRhymes(input: {
    readonly contract: RhymeContract;
    readonly lines: readonly string[];
  }): RhymeCheck;
  languageMix(analysisOrBars: LyricsAnalysis | readonly string[]): LanguageMix;
  wordplayCandidates(analysis: LyricsAnalysis): WordplayCandidate[];
}

function syllablesIn(context: EngineContext, text: string): SyllableCount {
  const bar = analyzeBarIn(context, text);
  const parts = bar.tokens
    .filter((token) => token.kind === "word" && token.pron !== null)
    .map((token) => ({
      text: token.text,
      count: token.syllables,
      estimated: token.pron?.estimated ?? false,
      syllables: readableSyllables(token.pron?.syllables ?? []),
    }));
  return { count: bar.syllables.count, estimated: bar.syllables.estimated, parts };
}

function phraseFor(
  context: EngineContext,
  value: string | readonly Pronunciation[],
): Phrase | null {
  if (typeof value === "string") return phraseFromText(context, value);
  if (value.length === 0) return null;
  return phraseOf([value], value[0]?.headword ?? value[0]?.word ?? "");
}

function scoreRhymeIn(
  context: EngineContext,
  a: string | readonly Pronunciation[],
  b: string | readonly Pronunciation[],
): RhymeScore {
  const left = phraseFor(context, a);
  const right = phraseFor(context, b);
  if (left === null || right === null) {
    return { score: 0, kind: "none", chain: 0, final: 0, flags: [], explain: "nothing to compare" };
  }
  return scoreIn(left, right);
}

function languageMixIn(
  context: EngineContext,
  analysisOrBars: LyricsAnalysis | readonly string[],
): LanguageMix {
  if (isStringList(analysisOrBars)) {
    return languageMixOf(analysisOrBars.flatMap((text) => analyzeBarIn(context, text).tokens));
  }
  return analysisOrBars.language_mix;
}

function isStringList(value: LyricsAnalysis | readonly string[]): value is readonly string[] {
  return Array.isArray(value);
}

/** An engine bound to one set of packs (or to the rules alone), with its own memo tables. */
export function createEngine(data?: EngineData | null): Engine {
  const loaded = data ?? null;
  const context = makeContext(loaded);
  return {
    version: engineVersionFor(loaded),
    data: loaded,
    detectScript,
    tokenize,
    detectLanguage: (tokens) => detectLanguageWith(tokens, loaded),
    pronounce: (word, lang) => [...pronounceIn(context, word, lang)],
    soundKey: (word, opts) => pronounceIn(context, word, opts?.lang)[0]?.key ?? "",
    syllables: (text) => syllablesIn(context, text),
    scoreRhyme: (a, b) => scoreRhymeIn(context, a, b),
    findRhymes: (query, opts) => findRhymesIn(context, query, opts),
    analyzeBar: (text) => analyzeBarIn(context, text),
    analyzeLyrics: (draft, opts) =>
      analyzeLyricsWith(draft, loaded, {
        ...opts,
        cache: opts?.cache ?? createAnalysisCacheIn(context),
      }),
    createAnalysisCache: () => createAnalysisCacheIn(context),
    rhymeContract: (analysis, target) => rhymeContractIn(context, analysis, target),
    checkRhymes: (input) => checkRhymesIn(context, input),
    languageMix: (analysisOrBars) => languageMixIn(context, analysisOrBars),
    wordplayCandidates: (analysis) => wordplayFor(analysis, loaded),
  };
}

export function detectLanguage(
  tokens: readonly Token[],
  data?: EngineData | null,
): LanguageLabel[] {
  return detectLanguageWith(tokens, data);
}

export function pronounce(word: string, lang?: Lang, data?: EngineData | null): Pronunciation[] {
  return [...pronounceIn(makeContext(data), word, lang)];
}

export function soundKey(
  word: string,
  opts: { readonly lang?: Lang; readonly data?: EngineData | null } = {},
): string {
  return pronounceIn(makeContext(opts.data), word, opts.lang)[0]?.key ?? "";
}

export function syllables(text: string, data?: EngineData | null): SyllableCount {
  return syllablesIn(makeContext(data), text);
}

export function scoreRhyme(
  a: string | readonly Pronunciation[],
  b: string | readonly Pronunciation[],
  data?: EngineData | null,
): RhymeScore {
  return scoreRhymeIn(makeContext(data), a, b);
}

export function findRhymes(
  query: string,
  data: EngineData | null | undefined,
  opts?: FinderOptions,
): FinderResult {
  return findRhymesIn(makeContext(data), query, opts);
}

export function analyzeBar(text: string, data?: EngineData | null): BarAnalysis {
  return analyzeBarIn(makeContext(data), text);
}

export function analyzeLyrics(
  draft: DraftInput,
  data?: EngineData | null,
  opts?: AnalyzeOptions,
): LyricsAnalysis {
  return analyzeLyricsWith(draft, data, opts);
}

export function createAnalysisCache(data?: EngineData | null): AnalysisCache {
  return createCacheWith(data);
}

export { rhymeContract, checkRhymes } from "./contract.js";

export function languageMix(
  analysisOrBars: LyricsAnalysis | readonly string[],
  data?: EngineData | null,
): LanguageMix {
  return languageMixIn(makeContext(data), analysisOrBars);
}

export function wordplayCandidates(
  analysis: LyricsAnalysis,
  data: EngineData | null | undefined,
): WordplayCandidate[] {
  return wordplayFor(analysis, data);
}

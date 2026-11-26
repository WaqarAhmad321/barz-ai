import {
  analyzeBarIn,
  pairBetween,
  wordIdentity,
  type AnalyzedToken,
  type BarAnalysis,
  type InternalPair,
} from "./bar.js";
import { makeContext, phraseOf, verdictIn, type EngineContext, type Phrase } from "./context.js";
import type { EngineData } from "./data.js";
import {
  buildFamilies,
  tailClass,
  vowelClassOf,
  type Family,
  type FamilyNode,
  type SlotMap,
} from "./families.js";
import {
  denseWords,
  hardJunctions,
  paceOf,
  sectionMetrics,
  type DeliveryFlag,
  type Junction,
  type Pace,
  type SectionMetrics,
} from "./flow.js";
import { languageMixOf, type LanguageMix } from "./mix.js";
import { writeNotes, type Note, type NoteBar } from "./notes.js";
import type { Pronunciation, Syllable } from "./phones.js";
import { readableTail } from "./readable.js";
import { tailSpan } from "./spans.js";
import { isRhyme } from "./score.js";
import type { Script } from "./script.js";
import { schemeBreaks, schemePattern, schemeLetter, type SchemePattern } from "./scheme.js";
import { engineVersionFor } from "./version.js";
import {
  ANALYSIS_CACHE_LIMIT,
  DRAFT_BARS_MAX,
  DRAFT_TEXT_MAX,
  MONORHYME_MIN_BARS,
  MONORHYME_SHARE,
  RADIF_MAX_TOKENS,
  RADIF_MIN_BARS,
  REPEATED_END_WORD_BARS,
  REPEATED_PHRASE_TOKENS,
  SECTIONS_MAX,
  SECTION_BARS_MAX,
} from "./weights.js";

export interface DraftBarInput {
  readonly id: string;
  readonly text: string;
}

export interface DraftSectionInput {
  readonly id: string;
  readonly type: string;
  readonly label?: string | null;
  readonly bars: readonly DraftBarInput[];
}

export interface DraftInput {
  readonly sections: readonly DraftSectionInput[];
}

export interface AnalysisCache {
  readonly data: EngineData | null;
  readonly context: EngineContext;
  readonly bars: Map<string, BarAnalysis>;
  readonly neighbours: Map<string, readonly CrossPair[]>;
  readonly ends: Map<string, Phrase | null>;
  readonly sections: Map<string, { readonly signature: string; readonly result: SectionResult }>;
}

export interface AnalyzeOptions {
  readonly bpm?: number | null;
  readonly cache?: AnalysisCache;
  readonly previous?: SlotMap | LyricsAnalysis | null;
}

export type MarkRole = "end" | "internal" | "multi";

export interface RhymeMark {
  readonly token_index: number;
  readonly family_id: string;
  readonly role: MarkRole;
  readonly slot: number | null;
  readonly tail_start: number;
  readonly tail_end: number;
}

export interface BarEnd {
  readonly token_index: number;
  readonly text: string;
  readonly key: string;
  readonly family_id: string | null;
}

export interface BarResult {
  readonly id: string;
  readonly section_id: string;
  readonly index: number;
  readonly number: number;
  readonly text: string;
  readonly script: Script;
  readonly lighter: boolean;
  readonly tokens: readonly AnalyzedToken[];
  readonly syllables: { readonly count: number; readonly estimated: boolean };
  readonly end: BarEnd | null;
  readonly radif: { readonly text: string; readonly token_indexes: readonly number[] } | null;
  readonly letter: string | null;
  readonly internal: readonly InternalPair[];
  readonly marks: readonly RhymeMark[];
  readonly pace: Pace | null;
  readonly delivery: readonly DeliveryFlag[];
  readonly junctions: readonly Junction[];
  readonly flags: readonly "input_truncated"[];
}

export interface SectionResult {
  readonly id: string;
  readonly type: string;
  readonly label: string;
  readonly bars: readonly BarResult[];
  readonly scheme: {
    readonly letters: readonly (string | null)[];
    readonly pattern: SchemePattern;
  };
  readonly radifs: readonly { readonly text: string; readonly bars: readonly number[] }[];
  readonly metrics: SectionMetrics;
  readonly pace: { readonly median_per_beat: number; readonly median_rate: number } | null;
  readonly notes: readonly Note[];
  readonly formal_share: number;
}

export interface LyricsAnalysis {
  readonly engine_version: string;
  readonly data: "packs" | "rules";
  readonly bpm: number | null;
  readonly needs_bpm: boolean;
  readonly sections: readonly SectionResult[];
  readonly families: readonly Family[];
  readonly slots: Readonly<Record<string, number | null>>;
  readonly language_mix: LanguageMix;
  readonly flags: readonly "input_truncated"[];
}

export interface CrossPair {
  readonly a: number;
  readonly b: number;
  readonly kind: InternalPair["kind"];
  readonly chain: number;
}

const HOOK_TYPES: ReadonlySet<string> = new Set(["hook", "chorus"]);
const TYPE_NAMES: Readonly<Record<string, string>> = {
  intro: "intro",
  verse: "verse",
  pre_hook: "pre-hook",
  hook: "hook",
  chorus: "chorus",
  bridge: "bridge",
  outro: "outro",
  other: "section",
};

export function createAnalysisCache(data?: EngineData | null): AnalysisCache {
  return createAnalysisCacheIn(makeContext(data));
}

/** A cache whose pronunciations and pair scores live in an engine's memo tables, so a new cache still skips work the engine has done. */
export function createAnalysisCacheIn(context: EngineContext): AnalysisCache {
  return {
    data: context.data,
    context,
    bars: new Map(),
    neighbours: new Map(),
    ends: new Map(),
    sections: new Map(),
  };
}

function barIn(cache: AnalysisCache, text: string): BarAnalysis {
  const known = cache.bars.get(text);
  if (known !== undefined) return known;
  const analysis = analyzeBarIn(cache.context, text);
  if (cache.bars.size > ANALYSIS_CACHE_LIMIT) cache.bars.clear();
  cache.bars.set(text, analysis);
  return analysis;
}

interface WorkBar {
  readonly input: DraftBarInput;
  readonly sectionId: string;
  readonly index: number;
  readonly number: number;
  readonly analysis: BarAnalysis;
  readonly words: readonly number[];
  radifLength: number;
  endToken: number | null;
  endPhrase: Phrase | null;
  endSyllables: readonly Syllable[];
}

function boundDraft(draft: DraftInput): { sections: DraftSectionInput[]; truncated: boolean } {
  let truncated = draft.sections.length > SECTIONS_MAX;
  let bars = 0;
  let characters = 0;
  const sections: DraftSectionInput[] = [];
  for (const section of draft.sections.slice(0, SECTIONS_MAX)) {
    const kept: DraftBarInput[] = [];
    for (const bar of section.bars.slice(0, SECTION_BARS_MAX)) {
      if (bars >= DRAFT_BARS_MAX || characters + bar.text.length > DRAFT_TEXT_MAX) {
        truncated = true;
        break;
      }
      bars++;
      characters += bar.text.length;
      kept.push(bar);
    }
    if (section.bars.length > SECTION_BARS_MAX) truncated = true;
    sections.push({ ...section, bars: kept });
  }
  return { sections, truncated };
}

function sectionNames(sections: readonly DraftSectionInput[]): string[] {
  const seen = new Map<string, number>();
  return sections.map((section) => {
    const count = (seen.get(section.type) ?? 0) + 1;
    seen.set(section.type, count);
    const label = section.label?.trim() ?? "";
    if (label.length > 0) return label;
    return `${TYPE_NAMES[section.type] ?? "section"} ${count}`;
  });
}

function wordIndexes(analysis: BarAnalysis): number[] {
  return analysis.tokens.flatMap((token, index) =>
    token.kind === "word" && token.pron !== null ? [index] : [],
  );
}

/** FR-LYR-08: the longest run of up to three trailing words, compared by headword (`hai`, `hy`, `he` for hai), that this bar shares with another bar of its section, provided a word stands before it. */
function detectRadifs(bars: readonly WorkBar[]): void {
  const tails = bars.map((bar) => {
    const words = bar.words.map((index) => {
      const token = bar.analysis.tokens[index];
      return token === undefined ? "" : wordIdentity(token);
    });
    return Array.from({ length: RADIF_MAX_TOKENS + 1 }, (_, length) =>
      length >= 1 && words.length > length ? words.slice(-length).join(" ") : null,
    );
  });
  const counts = Array.from({ length: RADIF_MAX_TOKENS + 1 }, (_, length) => {
    const count = new Map<string, number>();
    for (const tail of tails) {
      const key = tail[length];
      if (key !== null && key !== undefined) count.set(key, (count.get(key) ?? 0) + 1);
    }
    return count;
  });
  bars.forEach((bar, position) => {
    for (let length = RADIF_MAX_TOKENS; length >= 1; length--) {
      const tail = tails[position]?.[length];
      if (tail === null || tail === undefined) continue;
      if ((counts[length]?.get(tail) ?? 0) >= RADIF_MIN_BARS) {
        bar.radifLength = length;
        return;
      }
    }
  });
}

function endPhraseOf(cache: AnalysisCache, bar: WorkBar): void {
  const remaining = bar.words.slice(0, bar.words.length - bar.radifLength);
  const endIndex = remaining.at(-1);
  if (endIndex === undefined) return;
  const endToken = bar.analysis.tokens[endIndex];
  if (endToken?.pron === null || endToken === undefined) return;
  bar.endToken = endIndex;
  bar.endSyllables = endToken.pron.syllables;
  const parts: (readonly Pronunciation[])[] = [];
  const beforeIndex = remaining.at(-2);
  const before = beforeIndex === undefined ? undefined : bar.analysis.tokens[beforeIndex];
  const usable = before === undefined ? false : before.pron !== null && !before.stop;
  if (before !== undefined && usable && before.lang !== "ur" && endToken.lang !== "ur") {
    parts.push(before.alternatives);
  }
  parts.push(endToken.alternatives);
  const key = `${bar.analysis.text}\u0000${bar.radifLength}`;
  const known = cache.ends.get(key);
  if (known !== undefined) {
    bar.endPhrase = known;
    return;
  }
  bar.endPhrase = phraseOf(parts, wordIdentity(endToken));
  if (cache.ends.size > ANALYSIS_CACHE_LIMIT) cache.ends.clear();
  cache.ends.set(key, bar.endPhrase);
}

const COMPATIBLE_CLASSES: ReadonlySet<string> = new Set([
  "aa|oo",
  "oo|aa",
  "o|ow",
  "ow|o",
  "ay|ee",
  "ee|ay",
  "oy|ee",
  "ee|oy",
  "ow|aa",
  "aa|ow",
]);

function endClass(syllables: readonly Syllable[]): string | null {
  const last = syllables.at(-1);
  return last === undefined ? null : vowelClassOf(last.nucleus);
}

function compatibleClasses(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return false;
  return a === b || COMPATIBLE_CLASSES.has(`${a}|${b}`);
}

function crossPairs(cache: AnalysisCache, left: WorkBar, right: WorkBar): readonly CrossPair[] {
  if (left.analysis.lighter || right.analysis.lighter) return [];
  const key = `${left.analysis.text}\u0000${right.analysis.text}\u0000${String(left.endToken)}\u0000${String(right.endToken)}`;
  const known = cache.neighbours.get(key);
  if (known !== undefined) return known;
  const pairs: CrossPair[] = [];
  const eligible = (bar: WorkBar): number[] =>
    bar.words.filter(
      (index) => index === bar.endToken || bar.analysis.tokens[index]?.stop !== true,
    );
  for (const a of eligible(left)) {
    for (const b of eligible(right)) {
      if (a === left.endToken && b === right.endToken) continue;
      const pair = pairBetween(cache.context, left.analysis.tokens[a], right.analysis.tokens[b]);
      if (pair !== null && !pair.repetition)
        pairs.push({ a, b, kind: pair.kind, chain: pair.chain });
    }
  }
  if (cache.neighbours.size > ANALYSIS_CACHE_LIMIT) cache.neighbours.clear();
  cache.neighbours.set(key, pairs);
  return pairs;
}

function isAnalysis(value: SlotMap | LyricsAnalysis): value is LyricsAnalysis {
  return typeof value.engine_version === "string";
}

function previousSlots(previous: AnalyzeOptions["previous"]): SlotMap {
  if (previous === null || previous === undefined) return {};
  if (isAnalysis(previous)) return previous.slots;
  return previous;
}

interface NodeInfo {
  readonly bar: number;
  readonly token: number;
  role: "end" | "internal";
  chain: number;
}

/** Analyses a whole draft (§2, §7.5): per bar and section results, song-wide families with stable colour slots, schemes, flow metrics and notes. */
export function analyzeLyrics(
  draft: DraftInput,
  data?: EngineData | null,
  opts: AnalyzeOptions = {},
): LyricsAnalysis {
  const cache = opts.cache?.data === (data ?? null) ? opts.cache : createAnalysisCache(data);
  const bpm =
    opts.bpm !== undefined && opts.bpm !== null && Number.isFinite(opts.bpm) && opts.bpm > 0
      ? opts.bpm
      : null;
  const bounded = boundDraft(draft);
  const names = sectionNames(bounded.sections);
  let index = 0;
  const sections: WorkBar[][] = bounded.sections.map((section) =>
    section.bars.map((input, position) => {
      const analysis = barIn(cache, input.text);
      return {
        input,
        sectionId: section.id,
        index: index++,
        number: position + 1,
        analysis,
        words: wordIndexes(analysis),
        radifLength: 0,
        endToken: null,
        endPhrase: null,
        endSyllables: [],
      };
    }),
  );
  for (const bars of sections) {
    detectRadifs(bars);
    for (const bar of bars) endPhraseOf(cache, bar);
  }
  const all = sections.flat();

  const nodes: NodeInfo[] = [];
  const nodeIndex = new Map<string, number>();
  const nodeOf = (bar: number, token: number, role: "end" | "internal"): number => {
    const key = `${bar}:${token}`;
    const known = nodeIndex.get(key);
    if (known !== undefined) {
      const node = nodes[known];
      if (node !== undefined && role === "end") node.role = "end";
      return known;
    }
    nodes.push({ bar, token, role, chain: 1 });
    nodeIndex.set(key, nodes.length - 1);
    return nodes.length - 1;
  };
  const edges: [number, number][] = [];
  const link = (a: number, b: number, chain: number): void => {
    edges.push([a, b]);
    for (const id of [a, b]) {
      const node = nodes[id];
      if (node !== undefined) node.chain = Math.max(node.chain, chain);
    }
  };

  const endPairs = new Map<
    string,
    { rhyme: boolean; identical: boolean; chain: number; score: number }
  >();
  const ends = all.filter((bar) => bar.endPhrase !== null && bar.endToken !== null);
  for (const bar of ends) nodeOf(bar.index, bar.endToken ?? 0, "end");
  const classNames = ends.map((bar) => endClass(bar.endSyllables));
  const distinctClasses = [...new Set(classNames)];
  const classIds = classNames.map((name) => distinctClasses.indexOf(name));
  const compatibleTable = distinctClasses.map((a) =>
    distinctClasses.map((b) => compatibleClasses(a, b)),
  );
  const compatibleEnds = (i: number, j: number): boolean =>
    compatibleTable[classIds[i] ?? -1]?.[classIds[j] ?? -1] === true;
  for (let i = 0; i < ends.length; i++) {
    const a = ends[i];
    if (a?.endPhrase === null || a === undefined) continue;
    for (let j = i + 1; j < ends.length; j++) {
      const b = ends[j];
      if (b?.endPhrase === null || b === undefined) continue;
      const sameSection = a.sectionId === b.sectionId;
      if (!sameSection && !compatibleEnds(i, j)) continue;
      const result = verdictIn(cache.context, a.endPhrase, b.endPhrase);
      const rhyme = isRhyme(result);
      const identical = result.kind === "identical";
      if (sameSection)
        endPairs.set(`${a.index}:${b.index}`, {
          rhyme,
          identical,
          chain: result.chain,
          score: result.score,
        });
      if (rhyme)
        link(
          nodeOf(a.index, a.endToken ?? 0, "end"),
          nodeOf(b.index, b.endToken ?? 0, "end"),
          result.chain,
        );
    }
  }
  for (const bar of all) {
    for (const pair of bar.analysis.internal) {
      if (pair.repetition) continue;
      link(
        nodeOf(bar.index, pair.a, "internal"),
        nodeOf(bar.index, pair.b, "internal"),
        pair.chain,
      );
    }
  }
  for (const bars of sections) {
    for (let position = 1; position < bars.length; position++) {
      const left = bars[position - 1];
      const right = bars[position];
      if (left === undefined || right === undefined) continue;
      for (const pair of crossPairs(cache, left, right)) {
        link(
          nodeOf(left.index, pair.a, "internal"),
          nodeOf(right.index, pair.b, "internal"),
          pair.chain,
        );
      }
    }
  }

  const familyNodes: FamilyNode[] = nodes.map((node) => {
    const bar = all[node.bar];
    const token = bar?.analysis.tokens[node.token];
    const syllables = token?.pron?.syllables ?? [];
    return {
      member: {
        section_id: bar?.sectionId ?? "",
        bar_id: bar?.input.id ?? "",
        bar_index: node.bar,
        token_index: node.token,
        role: node.role,
        text: token?.text ?? "",
      },
      tail: tailClass(syllables),
      syllables,
    };
  });
  const { families, slots, memberFamily } = buildFamilies(
    familyNodes,
    edges,
    previousSlots(opts.previous),
  );
  const slotOf = (id: string): number | null => slots[id] ?? null;

  const marksByBar = new Map<number, RhymeMark[]>();
  nodes.forEach((node, id) => {
    const family = memberFamily.get(id);
    if (family === undefined) return;
    const list = marksByBar.get(node.bar) ?? [];
    const bar = all[node.bar];
    const token = bar?.analysis.tokens[node.token];
    if (bar === undefined || token === undefined) return;
    const span =
      token.lang === "ur"
        ? { start: 0, end: token.end - token.start }
        : tailSpan(token.text, token.syllables, Math.min(node.chain, token.syllables));
    list.push({
      token_index: node.token,
      family_id: family,
      role: node.role,
      slot: slotOf(family),
      tail_start: token.start + span.start,
      tail_end: token.start + span.end,
    });
    if (node.role === "end" && node.chain > token.syllables) {
      const position = bar.words.indexOf(node.token);
      const beforeIndex = bar.words[position - 1];
      const before = beforeIndex === undefined ? undefined : bar.analysis.tokens[beforeIndex];
      if (beforeIndex !== undefined && before !== undefined) {
        list.push({
          token_index: beforeIndex,
          family_id: family,
          role: "multi",
          slot: slotOf(family),
          tail_start: before.start,
          tail_end: before.end,
        });
      }
    }
    marksByBar.set(node.bar, list);
  });

  const familyLetters = new Map(families.map((family) => [family.id, family.letter]));
  let unrhymedLetters = families.length;
  /** A bar's scheme letter is its end word's family letter, so the chip and the colour always agree; an end in no family repeats an identical earlier end's letter or takes the next letter after the families'. */
  const endLetter = (
    bar: WorkBar,
    letterOf: ReadonlyMap<number, string>,
    bars: readonly WorkBar[],
  ): string => {
    const node = nodeIndex.get(`${bar.index}:${bar.endToken ?? -1}`);
    const family = node === undefined ? undefined : memberFamily.get(node);
    const ofFamily = family === undefined ? undefined : familyLetters.get(family);
    if (ofFamily !== undefined) return ofFamily;
    for (const earlier of bars) {
      if (earlier.index >= bar.index) break;
      if (endPairs.get(`${earlier.index}:${bar.index}`)?.identical !== true) continue;
      const shared = letterOf.get(earlier.index);
      if (shared !== undefined) return shared;
    }
    return schemeLetter(unrhymedLetters++);
  };

  const sectionResults: SectionResult[] = sections.map((bars, sectionPosition) => {
    const section = bounded.sections[sectionPosition];
    const name = names[sectionPosition] ?? "section";
    const letters: (string | null)[] = [];
    const letterOf = new Map<number, string>();
    for (const bar of bars) {
      if (bar.endPhrase === null) {
        letters.push(null);
        continue;
      }
      const letter = endLetter(bar, letterOf, bars);
      letterOf.set(bar.index, letter);
      letters.push(letter);
    }
    const pattern = schemePattern(letters.filter((letter): letter is string => letter !== null));
    let rhymed = 0;
    nodes.forEach((node, id) => {
      const bar = all[node.bar];
      if (bar === undefined || bar.sectionId !== section?.id || !memberFamily.has(id)) return;
      const token = bar.analysis.tokens[node.token];
      rhymed += Math.min(node.chain, token?.syllables ?? 0);
    });
    const counts = bars.map((bar) => bar.analysis.syllables.count);
    const metrics = sectionMetrics(counts, rhymed);
    const signature = JSON.stringify([
      section?.id,
      section?.type,
      name,
      bpm,
      letters,
      rhymed,
      bars.map((bar) => [
        bar.input.id,
        bar.index,
        bar.analysis.text,
        bar.radifLength,
        bar.endToken,
        (marksByBar.get(bar.index) ?? []).map(
          (mark) =>
            `${mark.token_index}:${mark.family_id}:${mark.role}:${String(mark.slot)}:${mark.tail_start}`,
        ),
        bar.endToken === null
          ? null
          : (memberFamily.get(nodeIndex.get(`${bar.index}:${bar.endToken}`) ?? -1) ?? null),
      ]),
    ]);
    const reusable = cache.sections.get(section?.id ?? "");
    if (reusable?.signature === signature) return reusable.result;
    const results: BarResult[] = bars.map((bar, position) => {
      const pace =
        bpm === null || bar.analysis.syllables.count === 0
          ? null
          : paceOf(bar.analysis.syllables.count, bpm);
      const junctions = bar.analysis.lighter ? [] : hardJunctions(bar.analysis.tokens);
      const dense = bar.analysis.lighter ? [] : denseWords(bar.analysis.tokens);
      const delivery: DeliveryFlag[] = [];
      if (pace?.tempo_class === "crowded") delivery.push("crowded");
      else if (pace?.tempo_class === "quick") delivery.push("quick");
      if (junctions.length > 0) delivery.push("hard_junction");
      if (dense.length > 0) delivery.push("dense");
      const endToken = bar.endToken === null ? undefined : bar.analysis.tokens[bar.endToken];
      const endNode =
        bar.endToken === null ? undefined : nodeIndex.get(`${bar.index}:${bar.endToken}`);
      const radifWords = bar.words.slice(bar.words.length - bar.radifLength);
      return {
        id: bar.input.id,
        section_id: bar.sectionId,
        index: bar.index,
        number: bar.number,
        text: bar.analysis.text,
        script: bar.analysis.script,
        lighter: bar.analysis.lighter,
        tokens: bar.analysis.tokens,
        syllables: bar.analysis.syllables,
        end:
          endToken === undefined || bar.endToken === null
            ? null
            : {
                token_index: bar.endToken,
                text: endToken.text,
                key: endToken.pron?.key ?? "",
                family_id: endNode === undefined ? null : (memberFamily.get(endNode) ?? null),
              },
        radif:
          bar.radifLength === 0
            ? null
            : {
                text: radifWords
                  .map((tokenIndex) => bar.analysis.tokens[tokenIndex]?.text ?? "")
                  .join(" "),
                token_indexes: radifWords,
              },
        letter: letters[position] ?? null,
        internal: bar.analysis.internal,
        marks: (marksByBar.get(bar.index) ?? []).sort((a, b) => a.token_index - b.token_index),
        pace,
        delivery,
        junctions,
        flags: bar.analysis.flags,
      };
    });
    const radifs = radifSummary(bars);
    const notes = writeNotes({
      sectionName: name,
      bars: results.map((bar): NoteBar => ({
        number: bar.number,
        text: bar.text,
        tokens: bar.tokens,
        syllables: bar.syllables.count,
        lighter: bar.lighter,
        has_numbers: bar.tokens.some((token) => token.kind === "number"),
        pace: bar.pace,
        junctions: bar.junctions,
        dense: bar.delivery.includes("dense") ? denseWords(bar.tokens) : [],
      })),
      median: metrics.median,
      outliers: metrics.outliers,
      bpm,
      repeatedEnds: HOOK_TYPES.has(section?.type ?? "") ? [] : repeatedEnds(bars),
      repeatedPhrases: HOOK_TYPES.has(section?.type ?? "") ? [] : repeatedPhrases(bars),
      monorhyme: monorhymeOf(results, families),
      scheme: letters.some((letter) => letter !== null)
        ? {
            letters: letters.filter((letter): letter is string => letter !== null).join(""),
            pattern,
          }
        : null,
      multis: multisOf(bars, endPairs),
      sectionNoun: TYPE_NAMES[section?.type ?? ""] ?? "section",
      breaks: schemeBreaks(letters).map((broken) => {
        const endOf = (number: number): string => {
          const bar = bars[number - 1];
          return bar?.endToken === null || bar === undefined
            ? ""
            : (bar.analysis.tokens[bar.endToken]?.text ?? "");
        };
        const holder = broken.partner === null ? undefined : bars[broken.partner - 1];
        const tailToken =
          holder?.endToken === null || holder === undefined
            ? undefined
            : holder.analysis.tokens[holder.endToken];
        return {
          pattern: broken.pattern,
          bar: broken.bar,
          end: endOf(broken.bar),
          partner:
            broken.partner === null ? null : { number: broken.partner, end: endOf(broken.partner) },
          other: broken.other,
          tail:
            tailToken?.pron === null || tailToken === undefined
              ? ""
              : readableTail(tailToken.pron.syllables, 1),
        };
      }),
      radifs: radifs.map((radif) => ({
        text: radif.text,
        bars: radif.bars,
        words: radif.bars
          .map((number) => bars[number - 1])
          .flatMap((bar) =>
            bar?.endToken === null || bar === undefined
              ? []
              : [bar.analysis.tokens[bar.endToken]?.text ?? ""],
          ),
      })),
    });
    const paces = results.flatMap((bar) => (bar.pace === null ? [] : [bar.pace]));
    const result: SectionResult = {
      id: section?.id ?? "",
      type: section?.type ?? "other",
      label: name,
      bars: results,
      scheme: { letters, pattern },
      radifs,
      metrics,
      pace:
        paces.length === 0
          ? null
          : {
              median_per_beat: medianOf(paces.map((pace) => pace.per_beat)),
              median_rate: medianOf(paces.map((pace) => pace.rate)),
            },
      notes,
      formal_share: formalShare(bars, data ?? null),
    };
    if (cache.sections.size > SECTIONS_MAX * 4) cache.sections.clear();
    cache.sections.set(section?.id ?? "", { signature, result });
    return result;
  });

  const truncated = bounded.truncated || all.some((bar) => bar.analysis.flags.length > 0);
  return {
    engine_version: engineVersionFor(data ?? null),
    data: data === null || data === undefined ? "rules" : "packs",
    bpm,
    needs_bpm: bpm === null,
    sections: sectionResults,
    families,
    slots,
    language_mix: languageMixOf(all.flatMap((bar) => bar.analysis.tokens)),
    flags: truncated ? ["input_truncated"] : [],
  };
}

function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2 === 0
      ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
      : (sorted[middle] ?? 0);
  return Math.round(value * 100) / 100;
}

function radifSummary(bars: readonly WorkBar[]): { text: string; bars: number[] }[] {
  const groups = new Map<string, { text: string; bars: number[] }>();
  for (const bar of bars) {
    if (bar.radifLength === 0) continue;
    const tail = bar.words.slice(bar.words.length - bar.radifLength);
    const key = tail
      .map((index) => {
        const token = bar.analysis.tokens[index];
        return token === undefined ? "" : wordIdentity(token);
      })
      .join(" ");
    const text = tail.map((index) => bar.analysis.tokens[index]?.norm ?? "").join(" ");
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { text, bars: [bar.number] });
    else group.bars.push(bar.number);
  }
  return [...groups.values()];
}

function repeatedEnds(bars: readonly WorkBar[]): { word: string; bars: number[]; tail: string }[] {
  const groups = new Map<string, { bars: number[]; tail: string }>();
  for (const bar of bars) {
    const last = bar.words.at(-1);
    const token = last === undefined ? undefined : bar.analysis.tokens[last];
    if (token === undefined || token.stop || token.pron === null) continue;
    const group = groups.get(token.norm) ?? {
      bars: [],
      tail: readableTail(token.pron.syllables, 1),
    };
    group.bars.push(bar.number);
    groups.set(token.norm, group);
  }
  return [...groups.entries()]
    .filter(([, group]) => group.bars.length >= REPEATED_END_WORD_BARS)
    .map(([word, group]) => ({ word, bars: group.bars, tail: group.tail }));
}

function repeatedPhrases(bars: readonly WorkBar[]): { phrase: string; bars: number[] }[] {
  const seen = new Map<string, Set<number>>();
  const counts = new Map<string, number>();
  for (const bar of bars) {
    const words = bar.words.map((index) => {
      const token = bar.analysis.tokens[index];
      return token === undefined ? "" : wordIdentity(token);
    });
    for (let start = 0; start + REPEATED_PHRASE_TOKENS <= words.length; start++) {
      const gram = words.slice(start, start + REPEATED_PHRASE_TOKENS).join(" ");
      counts.set(gram, (counts.get(gram) ?? 0) + 1);
      const where = seen.get(gram) ?? new Set<number>();
      where.add(bar.number);
      seen.set(gram, where);
    }
  }
  const out: { phrase: string; bars: number[] }[] = [];
  for (const [gram, count] of counts) {
    if (count < 2) continue;
    if (out.some((existing) => existing.phrase.includes(gram) || gram.includes(existing.phrase)))
      continue;
    out.push({ phrase: gram, bars: [...(seen.get(gram) ?? [])].sort((a, b) => a - b) });
    if (out.length >= 2) break;
  }
  return out;
}

function monorhymeOf(
  bars: readonly BarResult[],
  families: readonly Family[],
): { tail: string; count: number; total: number } | null {
  const withEnds = bars.filter((bar) => bar.end !== null);
  if (withEnds.length < MONORHYME_MIN_BARS) return null;
  const tally = new Map<string, number>();
  for (const bar of withEnds) {
    const id = bar.end?.family_id;
    if (id === null || id === undefined) continue;
    tally.set(id, (tally.get(id) ?? 0) + 1);
  }
  for (const [id, count] of tally) {
    if (count / withEnds.length > MONORHYME_SHARE) {
      const family = families.find((candidate) => candidate.id === id);
      const tail = family?.label.split(" ")[0]?.replace(/^-/u, "") ?? id;
      return { tail, count, total: withEnds.length };
    }
  }
  return null;
}

function multisOf(
  bars: readonly WorkBar[],
  pairs: ReadonlyMap<string, { rhyme: boolean; identical: boolean; chain: number; score: number }>,
): { a: string; b: string; bars: number[]; chain: number; tail: string }[] {
  const found: {
    a: string;
    b: string;
    bars: number[];
    chain: number;
    tail: string;
    score: number;
  }[] = [];
  for (const left of bars) {
    for (const right of bars) {
      if (right.index <= left.index) continue;
      const pair = pairs.get(`${left.index}:${right.index}`);
      if (pair === undefined || !pair.rhyme || pair.chain < 2) continue;
      const a = left.endToken === null ? undefined : left.analysis.tokens[left.endToken];
      const b = right.endToken === null ? undefined : right.analysis.tokens[right.endToken];
      if (a === undefined || b === undefined) continue;
      found.push({
        a: a.text,
        b: b.text,
        bars: [left.number, right.number],
        chain: pair.chain,
        tail: readableTail(left.endPhrase?.sides[0]?.syllables ?? [], pair.chain),
        score: pair.score,
      });
    }
  }
  return found
    .sort((x, y) => y.chain - x.chain || y.score - x.score || (x.bars[0] ?? 0) - (y.bars[0] ?? 0))
    .map(({ a, b, bars: numbers, chain, tail }) => ({ a, b, bars: numbers, chain, tail }));
}

/** Share of word tokens that are izafat compounds or lexicon `formal` words (Persianised register, FR-LYR-12). */
function formalShare(bars: readonly WorkBar[], data: EngineData | null): number {
  let words = 0;
  let formal = 0;
  for (const bar of bars) {
    for (const token of bar.analysis.tokens) {
      if (token.kind !== "word") continue;
      words++;
      const headword = token.pron?.headword;
      const tagged = headword !== undefined && data?.ru.get(headword)?.tags.has("formal") === true;
      if (token.izafat || tagged) formal++;
    }
  }
  return words === 0 ? 0 : Math.round((formal / words) * 100) / 100;
}

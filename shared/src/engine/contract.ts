import {
  analyzeLyrics,
  type BarResult,
  type LyricsAnalysis,
  type SectionResult,
} from "./analyze.js";
import { BEATS_PER_BAR } from "./weights.js";
import { schemePattern, type SchemePattern } from "./scheme.js";
import { analyzeBarIn, tokenPhrase, wordIdentity, type AnalyzedToken } from "./bar.js";
import { makeContext, phraseFromText, verdictIn, type EngineContext } from "./context.js";
import type { EngineData } from "./data.js";
import { findRhymesIn, type RhymeCandidate } from "./finder.js";
import { lookupForm } from "./normalize.js";
import { isRhyme, type RhymeKind } from "./score.js";
import { engineVersionFor } from "./version.js";
import {
  CONTRACT_CANDIDATES_PER_PARTNER,
  CONTRACT_DEFAULT_RHYMED_SHARE,
  CONTRACT_PARTNER_SOUNDS_MAX,
  FLOW_TOLERANCE_PER_BEAT,
  SYLLABLE_DRIFT_MAX,
} from "./weights.js";

export type TargetScheme = "AABB" | "ABAB" | "ABBA" | "monorhyme";

/** A target flow from the co-writer's options (ai FR-AI-10): syllables per beat and a scheme to land. */
export interface TargetFlow {
  readonly syllables_per_beat?: number;
  readonly scheme?: TargetScheme;
}

export type ContractTarget =
  | {
      readonly kind: "replace";
      readonly section_id: string;
      readonly bar_ids: readonly string[];
      readonly keep_end_rhyme?: boolean;
      readonly keep_syllables?: boolean;
      readonly flow?: TargetFlow;
    }
  | {
      readonly kind: "insert";
      readonly section_id: string;
      readonly after_bar_id: string | null;
      readonly bar_count: number;
      readonly keep_syllables?: boolean;
      readonly flow?: TargetFlow;
    }
  | {
      readonly kind: "new_section";
      readonly section_type: string;
      readonly bar_count: number;
      readonly min_rhymed_share?: number;
      readonly flow?: TargetFlow;
    };

export interface ContractPartner {
  readonly bar_id: string;
  readonly number: number;
  readonly text: string;
}

export interface ContractLine {
  readonly position: number;
  readonly original: {
    readonly bar_id: string;
    readonly text: string;
    readonly syllables: number;
  } | null;
  readonly partners: readonly ContractPartner[];
  readonly radif: string | null;
  readonly syllable_target: number | null;
}

export interface RhymeContract {
  readonly target: ContractTarget;
  readonly section_id: string | null;
  readonly lines: readonly ContractLine[];
  readonly pairs_within: readonly (readonly [number, number])[];
  readonly min_rhymed_share: number | null;
  readonly song_words: readonly string[];
  readonly candidates: readonly {
    readonly partner: string;
    readonly words: readonly RhymeCandidate[];
  }[];
  readonly flow: TargetFlow | null;
  readonly section: {
    readonly id: string;
    readonly type: string;
    readonly bars: readonly { readonly id: string; readonly text: string }[];
  } | null;
}

export type CheckFlag =
  | "not_a_rhyme"
  | "line_count"
  | "identical_rhyme"
  | "suffix_only"
  | "rare_word"
  | "syllable_drift"
  | "flow_missed";

export interface CheckPair {
  readonly with: { readonly bar_id?: string; readonly position?: number; readonly text: string };
  readonly score: number;
  readonly kind: RhymeKind;
  readonly chain: number;
}

export interface CheckedLine {
  readonly position: number;
  readonly text: string;
  readonly end_word: string | null;
  readonly syllables: number;
  readonly pairs: readonly CheckPair[];
  readonly flags: readonly CheckFlag[];
}

export interface RhymeCheck {
  readonly engine_version: string;
  readonly lines: readonly CheckedLine[];
  readonly contract_met: boolean;
  readonly rhymed_share: number | null;
  readonly flow_target: FlowCheck | null;
  readonly flags: readonly CheckFlag[];
}

export interface FlowCheck {
  readonly syllables_per_beat: number | null;
  readonly measured: readonly number[];
  readonly scheme: TargetScheme | null;
  readonly letters: string;
  readonly met: boolean;
}

const SCHEME_OF: Readonly<Record<TargetScheme, SchemePattern>> = {
  AABB: "couplets",
  ABAB: "alternate",
  ABBA: "enclosed",
  monorhyme: "monorhyme",
};

function partnerOf(bar: BarResult): ContractPartner | null {
  if (bar.end === null) return null;
  return { bar_id: bar.id, number: bar.number, text: bar.end.text };
}

function songWords(analysis: LyricsAnalysis): string[] {
  const words = new Set<string>();
  for (const section of analysis.sections) {
    for (const bar of section.bars) {
      for (const token of bar.tokens) if (token.kind === "word") words.add(lookupForm(token.norm));
    }
  }
  return [...words].sort();
}

function replaceLines(
  section: SectionResult,
  target: Extract<ContractTarget, { kind: "replace" }>,
): ContractLine[] {
  const selected = new Set(target.bar_ids);
  const chosen = section.bars.filter((bar) => selected.has(bar.id));
  return chosen.map((bar, position) => {
    const partners =
      target.keep_end_rhyme === false || bar.letter === null
        ? []
        : section.bars
            .filter((other) => !selected.has(other.id) && other.letter === bar.letter)
            .map(partnerOf)
            .filter((partner): partner is ContractPartner => partner !== null);
    return {
      position,
      original: { bar_id: bar.id, text: bar.text, syllables: bar.syllables.count },
      partners,
      radif: bar.radif?.text ?? null,
      syllable_target: target.keep_syllables === true ? bar.syllables.count : null,
    };
  });
}

function insertLines(
  section: SectionResult,
  target: Extract<ContractTarget, { kind: "insert" }>,
): {
  lines: ContractLine[];
  pairs: [number, number][];
} {
  const cut =
    target.after_bar_id === null
      ? 0
      : section.bars.findIndex((bar) => bar.id === target.after_bar_id) + 1;
  const before = section.bars.slice(0, Math.max(0, cut));
  const counts = new Map<string, number>();
  for (const bar of section.bars)
    if (bar.letter !== null) counts.set(bar.letter, (counts.get(bar.letter) ?? 0) + 1);
  const open = [...before]
    .reverse()
    .find((bar) => bar.letter !== null && counts.get(bar.letter) === 1);
  const withEnds = before.filter((bar) => bar.end !== null);
  const median = medianSyllables(section);
  const lines: ContractLine[] = [];
  const pairs: [number, number][] = [];
  const pattern = section.scheme.pattern;
  const lastEnd = withEnds.at(-1);
  for (let position = 0; position < Math.max(0, target.bar_count); position++) {
    let partners: ContractPartner[] = [];
    if (position === 0 && open !== undefined) {
      const partner = partnerOf(open);
      if (partner !== null) partners = [partner];
    } else if (pattern === "monorhyme" && lastEnd !== undefined) {
      const partner = partnerOf(lastEnd);
      if (partner !== null) partners = [partner];
    }
    lines.push({
      position,
      original: null,
      partners,
      radif: lastEnd?.radif?.text ?? null,
      syllable_target: target.keep_syllables === true && median > 0 ? median : null,
    });
  }
  const start = open === undefined ? 0 : 1;
  if (pattern === "couplets" || pattern === "free" || pattern === "none") {
    for (let position = start; position + 1 < target.bar_count; position += 2)
      pairs.push([position, position + 1]);
  } else if (pattern === "alternate") {
    for (let position = start; position + 2 < target.bar_count; position++)
      pairs.push([position, position + 2]);
  }
  return { lines, pairs };
}

function medianSyllables(section: SectionResult): number {
  return Math.round(section.metrics.median);
}

/** The rhymes a proposal for `target` must keep (FR-LYR-18): partners outside the selection, pairs inside it, and candidate words for each partner sound. */
export function rhymeContractIn(
  context: EngineContext,
  analysis: LyricsAnalysis,
  target: ContractTarget,
): RhymeContract {
  const words = songWords(analysis);
  if (target.kind === "new_section") {
    return {
      target,
      section_id: null,
      lines: Array.from({ length: Math.max(0, target.bar_count) }, (_, position) => ({
        position,
        original: null,
        partners: [],
        radif: null,
        syllable_target: null,
      })),
      pairs_within: [],
      min_rhymed_share: target.min_rhymed_share ?? CONTRACT_DEFAULT_RHYMED_SHARE,
      song_words: words,
      candidates: [],
      flow: target.flow ?? null,
      section: { id: "new", type: target.section_type, bars: [] },
    };
  }
  const section = analysis.sections.find((candidate) => candidate.id === target.section_id);
  if (section === undefined) {
    return {
      target,
      section_id: target.section_id,
      lines: [],
      pairs_within: [],
      min_rhymed_share: null,
      song_words: words,
      candidates: [],
      flow: target.flow ?? null,
      section: null,
    };
  }
  let lines: ContractLine[];
  let pairs: [number, number][] = [];
  if (target.kind === "replace") {
    lines = replaceLines(section, target);
    const chosen = section.bars.filter((bar) => target.bar_ids.includes(bar.id));
    chosen.forEach((bar, i) => {
      chosen.forEach((other, j) => {
        if (j > i && bar.letter !== null && bar.letter === other.letter) pairs.push([i, j]);
      });
    });
  } else {
    const inserted = insertLines(section, target);
    lines = inserted.lines;
    pairs = inserted.pairs;
  }
  const sounds = [
    ...new Set(lines.flatMap((line) => line.partners.map((partner) => partner.text))),
  ].slice(0, CONTRACT_PARTNER_SOUNDS_MAX);
  const candidates = sounds.map((partner) => ({
    partner,
    words: findRhymesIn(context, partner, { filter: "all", limit: CONTRACT_CANDIDATES_PER_PARTNER })
      .candidates,
  }));
  return {
    target,
    section_id: section.id,
    lines,
    pairs_within: pairs,
    min_rhymed_share: null,
    song_words: words,
    candidates,
    flow: target.flow ?? null,
    section: {
      id: section.id,
      type: section.type,
      bars: section.bars.map((bar) => ({ id: bar.id, text: bar.text })),
    },
  };
}

function withProposal(
  contract: RhymeContract,
  lines: readonly string[],
): { id: string; text: string }[] {
  const bars = contract.section?.bars ?? [];
  const proposed = lines.map((text, index) => ({ id: `proposal-${index}`, text }));
  const target = contract.target;
  if (target.kind === "new_section") return proposed;
  if (target.kind === "insert") {
    const cut =
      target.after_bar_id === null
        ? 0
        : bars.findIndex((bar) => bar.id === target.after_bar_id) + 1;
    return [...bars.slice(0, cut), ...proposed, ...bars.slice(cut)];
  }
  const selected = new Set(target.bar_ids);
  const first = bars.findIndex((bar) => selected.has(bar.id));
  const kept = bars.filter((bar) => !selected.has(bar.id));
  const at = first < 0 ? kept.length : first;
  return [...kept.slice(0, at), ...proposed, ...kept.slice(at)];
}

/** FR-LYR-18 with a target flow: each line's syllables per beat (one lyric bar to four beats) and the section's scheme with the proposal applied. */
function flowCheck(
  context: EngineContext,
  contract: RhymeContract,
  lines: readonly string[],
  ends: readonly LineEnd[],
): FlowCheck | null {
  const flow = contract.flow;
  if (flow === null || (flow.syllables_per_beat === undefined && flow.scheme === undefined))
    return null;
  const measured = ends.map((end) => Math.round((end.syllables / BEATS_PER_BAR) * 100) / 100);
  const target = flow.syllables_per_beat ?? null;
  const paceMet =
    target === null ||
    measured.every((perBeat) => Math.abs(perBeat - target) <= FLOW_TOLERANCE_PER_BEAT);
  let letters = "";
  let schemeMet = true;
  if (flow.scheme !== undefined) {
    const applied = analyzeLyrics(
      {
        sections: [
          {
            id: contract.section?.id ?? "proposal",
            type: contract.section?.type ?? "verse",
            bars: withProposal(contract, lines),
          },
        ],
      },
      context.data,
    );
    const section = applied.sections[0];
    const ended = (section?.scheme.letters ?? []).filter(
      (letter): letter is string => letter !== null,
    );
    letters = ended.join("");
    schemeMet = schemePattern(ended) === SCHEME_OF[flow.scheme];
  }
  return {
    syllables_per_beat: target,
    measured,
    scheme: flow.scheme ?? null,
    letters,
    met: paceMet && schemeMet,
  };
}

interface LineEnd {
  readonly text: string;
  readonly token: AnalyzedToken | null;
  readonly syllables: number;
}

function lineEnd(context: EngineContext, text: string, radif: string | null): LineEnd {
  const bar = analyzeBarIn(context, text);
  const words = bar.tokens.filter((token) => token.kind === "word" && token.pron !== null);
  const radifWords =
    radif === null
      ? []
      : radif
          .toLowerCase()
          .split(/\s+/u)
          .filter((word) => word.length > 0);
  let cut = words.length;
  if (radifWords.length > 0 && radifWords.length < words.length) {
    const tail = words.slice(-radifWords.length).map((token) => lookupForm(token.norm));
    if (tail.join(" ") === radifWords.map(lookupForm).join(" "))
      cut = words.length - radifWords.length;
  }
  return { text, token: words[cut - 1] ?? null, syllables: bar.syllables.count };
}

function knownWord(token: AnalyzedToken, data: EngineData | null): boolean {
  if (data === null) return true;
  const letters = lookupForm(token.norm);
  return (
    data.ru.has(letters) ||
    data.ruVariants.has(letters) ||
    data.en.has(token.norm) ||
    data.en.has(letters) ||
    data.shorthand.has(letters)
  );
}

/** Checks proposed lines against a contract (FR-LYR-18): every required pair with its score and kind, forced-rhyme flags, and whether the contract is met. A proposal with no lines or another line count than the contract's never meets it. */
export function checkRhymesIn(
  context: EngineContext,
  input: { readonly contract: RhymeContract; readonly lines: readonly string[] },
): RhymeCheck {
  const { contract } = input;
  const ends = input.lines.map((text, position) =>
    lineEnd(context, text, contract.lines[position]?.radif ?? null),
  );
  const songWordSet = new Set(contract.song_words);
  let met = true;
  const checked: CheckedLine[] = ends.map((end, position) => {
    const requirement = contract.lines[position];
    const flags = new Set<CheckFlag>();
    const pairs: CheckPair[] = [];
    const endPhrase = end.token === null ? null : tokenPhrase(end.token);
    let satisfied = requirement === undefined || requirement.partners.length === 0;
    for (const partner of requirement?.partners ?? []) {
      const partnerPhrase = phraseFromText(context, partner.text);
      if (endPhrase === null || partnerPhrase === null) continue;
      const result = verdictIn(context, endPhrase, partnerPhrase);
      pairs.push({
        with: { bar_id: partner.bar_id, text: partner.text },
        score: result.score,
        kind: result.kind,
        chain: result.chain,
      });
      if (result.kind === "identical") flags.add("identical_rhyme");
      if (result.flags.includes("suffix_only")) flags.add("suffix_only");
      if (isRhyme(result)) satisfied = true;
    }
    if (endPhrase === null && (requirement?.partners.length ?? 0) > 0) satisfied = false;
    if (flags.has("identical_rhyme")) satisfied = false;
    if (!satisfied) flags.add("not_a_rhyme");
    if (
      end.token !== null &&
      !knownWord(end.token, context.data) &&
      !songWordSet.has(lookupForm(end.token.norm))
    ) {
      flags.add("rare_word");
    }
    const target = requirement?.syllable_target ?? null;
    if (target !== null && Math.abs(end.syllables - target) > SYLLABLE_DRIFT_MAX)
      flags.add("syllable_drift");
    if (!satisfied) met = false;
    return {
      position,
      text: end.text,
      end_word: end.token?.text ?? null,
      syllables: end.syllables,
      pairs,
      flags: [...flags],
    };
  });
  for (const [a, b] of contract.pairs_within) {
    const left = ends[a]?.token ?? null;
    const right = ends[b]?.token ?? null;
    const leftPhrase = left === null ? null : tokenPhrase(left);
    const rightPhrase = right === null ? null : tokenPhrase(right);
    const line = checked[b];
    if (left === null || right === null || leftPhrase === null || rightPhrase === null) {
      met = false;
      if (line !== undefined && !line.flags.includes("not_a_rhyme"))
        checked[b] = { ...line, flags: [...line.flags, "not_a_rhyme"] };
      continue;
    }
    const result = verdictIn(context, leftPhrase, rightPhrase);
    if (line === undefined) continue;
    const flags = new Set(line.flags);
    if (result.kind === "identical") flags.add("identical_rhyme");
    if (!isRhyme(result)) {
      flags.add("not_a_rhyme");
      met = false;
    }
    checked[b] = {
      ...line,
      pairs: [
        ...line.pairs,
        {
          with: { position: a, text: left.text },
          score: result.score,
          kind: result.kind,
          chain: result.chain,
        },
      ],
      flags: [...flags],
    };
  }
  let share: number | null = null;
  if (contract.min_rhymed_share !== null) {
    const rhymed = ends.filter((end, i) =>
      ends.some((other, j) => {
        if (i === j || end.token === null || other.token === null) return false;
        if (wordIdentity(end.token) === wordIdentity(other.token)) return false;
        const a = tokenPhrase(end.token);
        const b = tokenPhrase(other.token);
        return a !== null && b !== null && isRhyme(verdictIn(context, a, b));
      }),
    ).length;
    share = ends.length === 0 ? 0 : Math.round((rhymed / ends.length) * 100) / 100;
    if (share < contract.min_rhymed_share) met = false;
  }
  const flow = flowCheck(context, contract, input.lines, ends);
  if (flow !== null) {
    for (const [position, perBeat] of flow.measured.entries()) {
      const target = contract.flow?.syllables_per_beat;
      const line = checked[position];
      if (
        line === undefined ||
        target === undefined ||
        Math.abs(perBeat - target) <= FLOW_TOLERANCE_PER_BEAT
      )
        continue;
      checked[position] = { ...line, flags: [...line.flags, "flow_missed"] };
    }
  }
  const all = new Set<CheckFlag>(checked.flatMap((line) => line.flags));
  if (flow !== null && !flow.met) all.add("flow_missed");
  if (input.lines.length === 0 || input.lines.length !== contract.lines.length) {
    all.add("line_count");
    met = false;
  }
  return {
    engine_version: engineVersionFor(context.data),
    lines: checked,
    contract_met: met,
    rhymed_share: share,
    flow_target: flow,
    flags: [...all],
  };
}

export function rhymeContract(
  analysis: LyricsAnalysis,
  target: ContractTarget,
  data?: EngineData | null,
): RhymeContract {
  return rhymeContractIn(makeContext(data), analysis, target);
}

export function checkRhymes(
  input: { readonly contract: RhymeContract; readonly lines: readonly string[] },
  data?: EngineData | null,
): RhymeCheck {
  return checkRhymesIn(makeContext(data), input);
}

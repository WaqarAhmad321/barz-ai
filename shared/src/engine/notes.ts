import type { AnalyzedToken } from "./bar.js";
import type { Junction, Pace } from "./flow.js";
import { NOTES_PER_SECTION, NOTE_QUOTE_WORDS } from "./weights.js";

export type NoteSeverity = "warn" | "tip" | "info" | "praise";

export type NoteKind =
  | "outlier"
  | "crowded"
  | "quick"
  | "dense"
  | "hard_junction"
  | "repeated_end"
  | "repeated_phrase"
  | "monorhyme"
  | "scheme"
  | "scheme_break"
  | "multi"
  | "radif"
  | "estimated"
  | "numbers"
  | "urdu_script";

export interface Note {
  readonly kind: NoteKind;
  readonly severity: NoteSeverity;
  readonly bars: readonly number[];
  readonly text: string;
}

const SEVERITY_ORDER: Readonly<Record<NoteSeverity, number>> = {
  warn: 0,
  tip: 1,
  info: 2,
  praise: 3,
};

export interface NoteBar {
  readonly number: number;
  readonly text: string;
  readonly tokens: readonly AnalyzedToken[];
  readonly syllables: number;
  readonly lighter: boolean;
  readonly has_numbers: boolean;
  readonly pace: Pace | null;
  readonly junctions: readonly Junction[];
  readonly dense: readonly number[];
}

export interface NoteInput {
  readonly sectionName: string;
  readonly bars: readonly NoteBar[];
  readonly median: number;
  readonly outliers: readonly number[];
  readonly bpm: number | null;
  readonly repeatedEnds: readonly {
    readonly word: string;
    readonly bars: readonly number[];
    readonly tail: string;
  }[];
  readonly repeatedPhrases: readonly {
    readonly phrase: string;
    readonly bars: readonly number[];
  }[];
  readonly monorhyme: {
    readonly tail: string;
    readonly count: number;
    readonly total: number;
  } | null;
  readonly scheme: { readonly letters: string; readonly pattern: string } | null;
  readonly sectionNoun: string;
  readonly breaks: readonly {
    readonly pattern: "couplets" | "alternate" | "monorhyme";
    readonly bar: number;
    readonly end: string;
    readonly partner: { readonly number: number; readonly end: string } | null;
    readonly other: number | null;
    readonly tail: string;
  }[];
  readonly multis: readonly {
    readonly a: string;
    readonly b: string;
    readonly bars: readonly number[];
    readonly chain: number;
    readonly tail: string;
  }[];
  readonly radifs: readonly {
    readonly text: string;
    readonly bars: readonly number[];
    readonly words: readonly string[];
  }[];
}

function quote(text: string): string {
  const words = text.trim().split(/\s+/u);
  const tail = words.slice(-NOTE_QUOTE_WORDS).join(" ");
  return words.length > NOTE_QUOTE_WORDS ? `“…${tail}”` : `“${tail}”`;
}

function listBars(bars: readonly number[]): string {
  if (bars.length <= 1) return `bar ${bars[0] ?? ""}`;
  const head = bars.slice(0, -1).join(", ");
  return `bars ${head} and ${bars.at(-1) ?? ""}`;
}

function oneDecimal(value: number): string {
  return (Math.round(value * 10) / 10).toFixed(1).replace(/\.0$/u, "");
}

const PATTERN_TEXT: Readonly<Record<string, string>> = {
  couplets: "couplets",
  alternate: "alternate rhymes",
  monorhyme: "one rhyme throughout",
  enclosed: "an enclosed pattern",
  free: "a free pattern",
};

/** Fills the note templates of §7.5 from real values, quoting the artist's words; never more than eight per section. */
export function writeNotes(input: NoteInput): Note[] {
  const notes: Note[] = [];
  const name = input.sectionName;
  for (const index of input.outliers) {
    const bar = input.bars[index];
    if (bar === undefined) continue;
    const around = oneDecimal(input.median);
    const longer = bar.syllables > input.median;
    notes.push({
      kind: "outlier",
      severity: "tip",
      bars: [bar.number],
      text: longer
        ? `Bar ${bar.number}, ${quote(bar.text)}, runs ${bar.syllables} syllables while ${name} sits around ${around}. Trim a few words, or plan a quick double-time run here.`
        : `Bar ${bar.number}, ${quote(bar.text)}, has only ${bar.syllables} syllables while ${name} sits around ${around}. Add a word or two, or keep the gap as a deliberate pause.`,
    });
  }
  for (const bar of input.bars) {
    if (bar.pace === null || input.bpm === null) continue;
    const perBeat = oneDecimal(bar.pace.per_beat);
    const rate = oneDecimal(bar.pace.rate);
    if (bar.pace.tempo_class === "crowded") {
      notes.push({
        kind: "crowded",
        severity: "warn",
        bars: [bar.number],
        text: `Bar ${bar.number}, ${quote(bar.text)}, packs ${perBeat} syllables a beat; at ${input.bpm} BPM that is ${rate} a second, crowded for this tempo.`,
      });
    } else if (bar.pace.tempo_class === "quick") {
      notes.push({
        kind: "quick",
        severity: "tip",
        bars: [bar.number],
        text: `Bar ${bar.number}, ${quote(bar.text)}, moves at ${perBeat} syllables a beat; at ${input.bpm} BPM that is ${rate} a second, quick but sayable with clean breaths.`,
      });
    }
  }
  for (const bar of input.bars) {
    if (bar.dense.length > 0) {
      const words = bar.dense.map((index) => `“${bar.tokens[index]?.text ?? ""}”`).join(", ");
      notes.push({
        kind: "dense",
        severity: "tip",
        bars: [bar.number],
        text: `Bar ${bar.number} stacks ${bar.dense.length} long words (${words}); swap one for a shorter word to give the listener room.`,
      });
    }
    for (const junction of bar.junctions.slice(0, 1)) {
      const left = bar.tokens[junction.a]?.text ?? "";
      const right = bar.tokens[junction.b]?.text ?? "";
      notes.push({
        kind: "hard_junction",
        severity: "tip",
        bars: [bar.number],
        text: `“${left} ${right}” in bar ${bar.number} crowds ${junction.consonants} consonant sounds into the gap between words, hard to say cleanly at speed. Try a word that starts with a vowel.`,
      });
    }
  }
  for (const repeated of input.repeatedEnds) {
    notes.push({
      kind: "repeated_end",
      severity: "tip",
      bars: repeated.bars,
      text: `“${repeated.word}” ends ${listBars(repeated.bars)} of ${name}. Swap one for another word on the -${repeated.tail} sound.`,
    });
  }
  for (const repeated of input.repeatedPhrases) {
    notes.push({
      kind: "repeated_phrase",
      severity: "info",
      bars: repeated.bars,
      text: `“${repeated.phrase}” comes back in ${listBars(repeated.bars)}. Strong as a deliberate device; if it is not on purpose, vary the second one.`,
    });
  }
  if (input.monorhyme !== null) {
    notes.push({
      kind: "monorhyme",
      severity: "info",
      bars: [],
      text: `${capitalise(name)} rides one sound, -${input.monorhyme.tail}, on ${input.monorhyme.count} of its ${input.monorhyme.total} bar ends: a monorhyme. Keep it as a style, or switch sounds for contrast.`,
    });
  }
  if (input.scheme !== null) {
    notes.push({
      kind: "scheme",
      severity: "info",
      bars: [],
      text: `${capitalise(name)} rhymes ${input.scheme.letters}: ${PATTERN_TEXT[input.scheme.pattern] ?? input.scheme.pattern}.`,
    });
  }
  for (const broken of input.breaks) {
    const partner = broken.partner;
    const pairText = broken.other === null ? "" : ` or pair it with bar ${broken.other}`;
    const text =
      broken.pattern === "monorhyme"
        ? `Bar ${broken.bar} ends on '${broken.end}', off the -${broken.tail} sound the rest of this ${input.sectionNoun} rides.${partner === null ? "" : ` Rhyme it with '${partner.end}' (bar ${partner.number}).`}`
        : `Bar ${broken.bar} ends on '${broken.end}', which rhymes with nothing in this ${broken.pattern === "couplets" ? "couplet" : "alternating"} ${input.sectionNoun}${partner === null ? "." : `; bar ${partner.number} ends on '${partner.end}'. Rhyme it with '${partner.end}'${pairText}.`}`;
    notes.push({ kind: "scheme_break", severity: "tip", bars: [broken.bar], text });
  }
  for (const multi of input.multis.slice(0, 2)) {
    notes.push({
      kind: "multi",
      severity: "praise",
      bars: multi.bars,
      text: `“${multi.a}” and “${multi.b}” (${listBars(multi.bars)}) rhyme over ${multi.chain} syllables on -${multi.tail}. Strong multi.`,
    });
  }
  for (const radif of input.radifs) {
    const words = radif.words.map((word) => `“${word}”`).join(" and ");
    notes.push({
      kind: "radif",
      severity: "info",
      bars: radif.bars,
      text: `“${radif.text}” repeats at the end of ${listBars(radif.bars)} as a radif, so the rhyme is read on ${words} before it.`,
    });
  }
  const seen = new Set<string>();
  for (const bar of input.bars) {
    for (const token of bar.tokens) {
      const pron = token.pron;
      if (pron === null || token.lang === "ur" || seen.has(token.norm)) continue;
      if (
        pron.source === "shorthand" &&
        pron.headword !== undefined &&
        pron.headword !== token.norm
      ) {
        seen.add(token.norm);
        notes.push({
          kind: "estimated",
          severity: "info",
          bars: [bar.number],
          text: `'${token.text}' is read as '${pron.headword}', ${pron.syllables.length} syllable${pron.syllables.length === 1 ? "" : "s"}.`,
        });
      } else if (pron.estimated) {
        seen.add(token.norm);
        notes.push({
          kind: "estimated",
          severity: "info",
          bars: [bar.number],
          text: `'${token.text}' has no vowels to go on, so its ${pron.syllables.length} syllable${pron.syllables.length === 1 ? " is" : "s are"} a guess.`,
        });
      }
    }
    if (bar.has_numbers) {
      notes.push({
        kind: "numbers",
        severity: "info",
        bars: [bar.number],
        text: `Bar ${bar.number}: numbers are not counted; write them as words to include them.`,
      });
    }
  }
  for (const bar of input.bars) {
    if (!bar.lighter) continue;
    notes.push({
      kind: "urdu_script",
      severity: "info",
      bars: [bar.number],
      text: `Bar ${bar.number} is in Urdu script: lighter analysis, with its end rhyme and an estimated syllable count only.`,
    });
  }
  return notes
    .map((note, order) => ({ note, order }))
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.note.severity] - SEVERITY_ORDER[b.note.severity] ||
        (a.note.bars[0] ?? 0) - (b.note.bars[0] ?? 0) ||
        a.order - b.order,
    )
    .slice(0, NOTES_PER_SECTION)
    .map(({ note }) => note);
}

function capitalise(text: string): string {
  return text.length === 0 ? text : `${text[0]?.toUpperCase() ?? ""}${text.slice(1)}`;
}

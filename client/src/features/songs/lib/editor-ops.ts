import {
  BAR_TEXT_MAX,
  DRAFT_BARS_MAX,
  DRAFT_BARS_PER_SECTION_MAX,
  DRAFT_SECTIONS_MAX,
  SECTION_TYPES,
  type Bar,
  type Draft,
  type Section,
  type SectionType,
} from "@barz/shared";
import { newDraftId } from "./draft-ids";

export interface Caret {
  readonly bar_id: string;
  readonly at: number;
}

export interface EditResult {
  readonly draft: Draft;
  readonly caret: Caret | null;
}

interface BarPlace {
  section_index: number;
  bar_index: number;
  section: Section;
  bar: Bar;
}

const LINE_BREAKS = /\r\n|\r|\n/u;
const HEADER = /^\[\s*([^\]]+?)\s*\]$/u;
const HEADER_TYPES: Record<string, SectionType> = {
  intro: "intro",
  verse: "verse",
  "pre-hook": "pre_hook",
  "pre hook": "pre_hook",
  prehook: "pre_hook",
  hook: "hook",
  chorus: "chorus",
  bridge: "bridge",
  outro: "outro",
};

export function findBar(draft: Draft, barId: string): BarPlace | null {
  for (const [sectionIndex, section] of draft.sections.entries()) {
    const barIndex = section.bars.findIndex((bar) => bar.id === barId);
    const bar = section.bars[barIndex];
    if (bar !== undefined) {
      return { section_index: sectionIndex, bar_index: barIndex, section, bar };
    }
  }
  return null;
}

export function barCount(draft: Draft): number {
  return draft.sections.reduce((total, section) => total + section.bars.length, 0);
}

function withSection(draft: Draft, index: number, section: Section): Draft {
  return { sections: draft.sections.map((current, at) => (at === index ? section : current)) };
}

function clip(text: string): string {
  return Array.from(text.replace(LINE_BREAKS, " ")).slice(0, BAR_TEXT_MAX).join("");
}

export function emptySection(type: SectionType = "verse"): Section {
  return { id: newDraftId(), type, label: "", bars: [{ id: newDraftId(), text: "" }] };
}

// An empty draft edits as one empty verse with one empty bar.
export function editableDraft(draft: Draft): Draft {
  return draft.sections.length === 0 ? { sections: [emptySection()] } : draft;
}

export function isBlank(draft: Draft): boolean {
  const [only, ...rest] = draft.sections;
  if (only === undefined) {
    return true;
  }
  return (
    rest.length === 0 &&
    only.type === "verse" &&
    only.label === "" &&
    only.bars.length <= 1 &&
    only.bars.every((bar) => bar.text === "")
  );
}

export function setBarText(draft: Draft, barId: string, text: string): Draft {
  const place = findBar(draft, barId);
  if (place === null) {
    return draft;
  }
  const bars = place.section.bars.map((bar) =>
    bar.id === barId ? { ...bar, text: clip(text) } : bar,
  );
  return withSection(draft, place.section_index, { ...place.section, bars });
}

// Enter: this bar keeps its id and the text before the caret; a new bar takes the rest.
export function splitBar(draft: Draft, barId: string, at: number): EditResult {
  const place = findBar(draft, barId);
  if (
    place === null ||
    place.section.bars.length >= DRAFT_BARS_PER_SECTION_MAX ||
    barCount(draft) >= DRAFT_BARS_MAX
  ) {
    return { draft, caret: null };
  }
  const head = place.bar.text.slice(0, at);
  const tail = place.bar.text.slice(at);
  const fresh = { id: newDraftId(), text: tail };
  const bars = [...place.section.bars];
  bars.splice(place.bar_index, 1, { ...place.bar, text: head }, fresh);
  return {
    draft: withSection(draft, place.section_index, { ...place.section, bars }),
    caret: { bar_id: fresh.id, at: 0 },
  };
}

// Backspace at the start: merge into the previous bar of the section, which keeps its id.
export function mergeWithPrevious(draft: Draft, barId: string): EditResult | null {
  const place = findBar(draft, barId);
  if (place === null || place.bar_index === 0) {
    return null;
  }
  const previous = place.section.bars[place.bar_index - 1];
  if (previous === undefined) {
    return null;
  }
  const joined = clip(`${previous.text}${place.bar.text}`);
  const bars = place.section.bars
    .filter((bar) => bar.id !== barId)
    .map((bar) => (bar.id === previous.id ? { ...bar, text: joined } : bar));
  return {
    draft: withSection(draft, place.section_index, { ...place.section, bars }),
    caret: { bar_id: previous.id, at: previous.text.length },
  };
}

export function appendBar(draft: Draft, sectionId: string): EditResult {
  const index = draft.sections.findIndex((s) => s.id === sectionId);
  const section = draft.sections[index];
  if (
    section === undefined ||
    section.bars.length >= DRAFT_BARS_PER_SECTION_MAX ||
    barCount(draft) >= DRAFT_BARS_MAX
  ) {
    return { draft, caret: null };
  }
  const bar = { id: newDraftId(), text: "" };
  return {
    draft: withSection(draft, index, { ...section, bars: [...section.bars, bar] }),
    caret: { bar_id: bar.id, at: 0 },
  };
}

export function deleteBar(draft: Draft, barId: string): EditResult {
  const place = findBar(draft, barId);
  if (place === null) {
    return { draft, caret: null };
  }
  const bars = place.section.bars.filter((bar) => bar.id !== barId);
  const neighbour =
    place.section.bars[place.bar_index - 1] ?? place.section.bars[place.bar_index + 1];
  return {
    draft: withSection(draft, place.section_index, { ...place.section, bars }),
    caret: neighbour === undefined ? null : { bar_id: neighbour.id, at: neighbour.text.length },
  };
}

export function moveBar(draft: Draft, barId: string, direction: -1 | 1): Draft {
  const place = findBar(draft, barId);
  if (place === null) {
    return draft;
  }
  const target = place.bar_index + direction;
  if (target < 0 || target >= place.section.bars.length) {
    return draft;
  }
  const bars = [...place.section.bars];
  const [moving] = bars.splice(place.bar_index, 1);
  if (moving === undefined) {
    return draft;
  }
  bars.splice(target, 0, moving);
  return withSection(draft, place.section_index, { ...place.section, bars });
}

export function insertSection(
  draft: Draft,
  afterSectionId: string | null,
  type: SectionType,
): EditResult {
  if (draft.sections.length >= DRAFT_SECTIONS_MAX || barCount(draft) >= DRAFT_BARS_MAX) {
    return { draft, caret: null };
  }
  const section = emptySection(type);
  const at =
    afterSectionId === null
      ? draft.sections.length
      : draft.sections.findIndex((s) => s.id === afterSectionId) + 1;
  const sections = [...draft.sections];
  sections.splice(at, 0, section);
  const [bar] = section.bars;
  return { draft: { sections }, caret: bar === undefined ? null : { bar_id: bar.id, at: 0 } };
}

export function updateSection(
  draft: Draft,
  sectionId: string,
  patch: Partial<Pick<Section, "type" | "label">>,
): Draft {
  return { sections: draft.sections.map((s) => (s.id === sectionId ? { ...s, ...patch } : s)) };
}

export function deleteSection(draft: Draft, sectionId: string): Draft {
  return { sections: draft.sections.filter((s) => s.id !== sectionId) };
}

export function moveSection(draft: Draft, sectionId: string, direction: -1 | 1): Draft {
  const index = draft.sections.findIndex((s) => s.id === sectionId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= draft.sections.length) {
    return draft;
  }
  const sections = [...draft.sections];
  const [moving] = sections.splice(index, 1);
  if (moving === undefined) {
    return draft;
  }
  sections.splice(target, 0, moving);
  return { sections };
}

function headerType(line: string): SectionType | null {
  const match = HEADER.exec(line.trim());
  const name = match?.[1]?.toLowerCase().replace(/\s*\d+$/u, "");
  if (name === undefined) {
    return null;
  }
  if (name in HEADER_TYPES) {
    return HEADER_TYPES[name] ?? null;
  }
  return SECTION_TYPES.find((type) => type === name) ?? "other";
}

// Paste: one bar per line from the caret on; `[Hook]` starts a section; blank lines drop.
// What would break a bound is left out and counted.
export function pasteLines(
  draft: Draft,
  caret: Caret,
  text: string,
): EditResult & { skipped: number } {
  const lines = text.split(LINE_BREAKS).filter((line) => line.trim() !== "");
  const place = findBar(draft, caret.bar_id);
  if (place === null || lines.length === 0) {
    return { draft, caret: null, skipped: 0 };
  }
  const head = place.bar.text.slice(0, caret.at);
  const tail = place.bar.text.slice(caret.at);
  const sections = draft.sections.map((section) => ({ ...section, bars: [...section.bars] }));
  const barsOf = (index: number): Bar[] => sections[index]?.bars ?? [];
  barsOf(place.section_index)[place.bar_index] = { ...place.bar, text: head };
  let sectionAt = place.section_index;
  let barAt = place.bar_index;
  let last = { section: place.section_index, index: place.bar_index };
  let total = barCount(draft);
  let skipped = 0;
  let caretBarFilled = false;
  for (const line of lines) {
    const type = headerType(line);
    if (type !== null) {
      if (sections.length >= DRAFT_SECTIONS_MAX) {
        skipped += 1;
        continue;
      }
      sections.splice(sectionAt + 1, 0, { id: newDraftId(), type, label: "", bars: [] });
      sectionAt += 1;
      barAt = -1;
      continue;
    }
    const bars = barsOf(sectionAt);
    if (!caretBarFilled && sectionAt === place.section_index) {
      bars[place.bar_index] = { ...place.bar, text: clip(`${head}${line}`) };
      caretBarFilled = true;
      continue;
    }
    if (bars.length >= DRAFT_BARS_PER_SECTION_MAX || total >= DRAFT_BARS_MAX) {
      skipped += 1;
      continue;
    }
    bars.splice(barAt + 1, 0, { id: newDraftId(), text: clip(line) });
    barAt += 1;
    total += 1;
    caretBarFilled = true;
    last = { section: sectionAt, index: barAt };
  }
  const lastBars = barsOf(last.section);
  const target = lastBars[last.index];
  if (target === undefined) {
    return { draft, caret: null, skipped };
  }
  lastBars[last.index] = { ...target, text: clip(`${target.text}${tail}`) };
  return { draft: { sections }, caret: { bar_id: target.id, at: target.text.length }, skipped };
}

export function draftAsText(
  title: string,
  draft: Draft,
  titleOf: (section: Section) => string,
): string {
  const parts = [title, ""];
  for (const section of draft.sections) {
    parts.push(`[${titleOf(section)}]`);
    parts.push(...section.bars.map((bar) => bar.text));
    parts.push("");
  }
  return `${parts.join("\n").trimEnd()}\n`;
}

// The "Paste lyrics" box: the lines go after the song's last bar, or replace an empty page.
export function pasteAtEnd(draft: Draft, text: string): EditResult & { skipped: number } {
  const last = draft.sections.at(-1);
  if (last === undefined) {
    return pasteAtEnd(editableDraft(draft), text);
  }
  const lastBar = last.bars.at(-1);
  const opened =
    lastBar?.text.trim() === ""
      ? { draft, caret: { bar_id: lastBar.id, at: 0 } }
      : appendBar(draft, last.id);
  if (opened.caret === null) {
    return { ...opened, skipped: 0 };
  }
  const result = pasteLines(opened.draft, opened.caret, text);
  // Lyrics that open with a header leave the page's empty first section, or the bar opened for
  // them, behind.
  const sections = result.draft.sections.flatMap((section) => {
    const bars = section.bars.filter(
      (bar) => bar.id !== opened.caret?.bar_id || bar.text.trim() !== "",
    );
    return bars.length === 0 && result.draft.sections.length > 1 ? [] : [{ ...section, bars }];
  });
  return { ...result, draft: { sections } };
}

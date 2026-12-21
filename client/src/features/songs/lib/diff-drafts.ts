import type { Draft, Section } from "@barz/shared";
import { diffBarWords, type WordPart } from "@/shared/lib/text-diff";
import { sectionTitle } from "@/shared/studio/section-title";

export type BarChange = "unchanged" | "changed" | "added" | "removed" | "moved";

export interface DiffRow {
  readonly key: string;
  readonly change: BarChange;
  readonly from_text: string | null;
  readonly to_text: string | null;
  readonly words: readonly WordPart[] | null;
}

export interface DiffSection {
  readonly id: string;
  readonly title: string;
  readonly rows: readonly DiffRow[];
}

export interface DraftDiff {
  readonly sections: readonly DiffSection[];
  readonly summary: { added: number; removed: number; changed: number; moved: number };
}

interface Place {
  section_id: string;
  index: number;
  text: string;
}

function places(draft: Draft): Map<string, Place> {
  const map = new Map<string, Place>();
  for (const section of draft.sections) {
    section.bars.forEach((bar, index) => {
      map.set(bar.id, { section_id: section.id, index, text: bar.text });
    });
  }
  return map;
}

// Positions of the longest increasing run; bars outside it changed place.
function longestIncreasing(values: readonly number[]): Set<number> {
  const tails: number[] = [];
  const previous = new Array<number>(values.length).fill(-1);
  values.forEach((value, at) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      const tail = tails[middle];
      if (tail !== undefined && (values[tail] ?? 0) < value) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    previous[at] = low > 0 ? (tails[low - 1] ?? -1) : -1;
    tails[low] = at;
  });
  const keep = new Set<number>();
  let at = tails.at(-1) ?? -1;
  while (at >= 0) {
    keep.add(at);
    at = previous[at] ?? -1;
  }
  return keep;
}

// Matches bars by id, then unmatched bars with the same text in the same section.
function matchBars(from: Draft, to: Draft): Map<string, string> {
  const fromPlaces = places(from);
  const toPlaces = places(to);
  const match = new Map<string, string>();
  for (const id of toPlaces.keys()) {
    if (fromPlaces.has(id)) {
      match.set(id, id);
    }
  }
  const usedFrom = new Set(match.values());
  for (const [toId, place] of toPlaces) {
    if (match.has(toId)) {
      continue;
    }
    for (const [fromId, fromPlace] of fromPlaces) {
      if (
        !usedFrom.has(fromId) &&
        fromPlace.section_id === place.section_id &&
        fromPlace.text === place.text
      ) {
        match.set(toId, fromId);
        usedFrom.add(fromId);
        break;
      }
    }
  }
  return match;
}

function sectionRows(
  section: Section,
  match: Map<string, string>,
  fromPlaces: Map<string, Place>,
): DiffRow[] {
  const matched = section.bars
    .map((bar, index) => ({ bar, index, from: fromPlaces.get(match.get(bar.id) ?? "") }))
    .filter((row) => row.from?.section_id === section.id);
  const inOrder = longestIncreasing(matched.map((row) => row.from?.index ?? 0));
  const stayed = new Set(matched.filter((_, at) => inOrder.has(at)).map((row) => row.bar.id));

  return section.bars.map((bar) => {
    const fromId = match.get(bar.id);
    const from = fromId === undefined ? undefined : fromPlaces.get(fromId);
    if (from === undefined) {
      return { key: bar.id, change: "added", from_text: null, to_text: bar.text, words: null };
    }
    const moved = from.section_id !== section.id || !stayed.has(bar.id);
    const words = from.text === bar.text ? null : diffBarWords(from.text, bar.text);
    const textChanged = words?.some((part) => part.kind !== "same") ?? false;
    const change: BarChange = moved ? "moved" : textChanged ? "changed" : "unchanged";
    return {
      key: bar.id,
      change,
      from_text: from.text,
      to_text: bar.text,
      words: textChanged ? words : null,
    };
  });
}

export function diffDrafts(from: Draft, to: Draft): DraftDiff {
  const match = matchBars(from, to);
  const fromPlaces = places(from);
  const matchedFrom = new Set(match.values());
  const sections: DiffSection[] = to.sections.map((section) => ({
    id: section.id,
    title: sectionTitle(to, section),
    rows: sectionRows(section, match, fromPlaces),
  }));
  const removedBySection = new Map<string, DiffRow[]>();
  for (const [id, place] of fromPlaces) {
    if (!matchedFrom.has(id)) {
      const rows = removedBySection.get(place.section_id) ?? [];
      rows.push({
        key: `removed-${id}`,
        change: "removed",
        from_text: place.text,
        to_text: null,
        words: null,
      });
      removedBySection.set(place.section_id, rows);
    }
  }
  const withRemoved = sections.map((section) => ({
    ...section,
    rows: [...section.rows, ...(removedBySection.get(section.id) ?? [])],
  }));
  for (const section of from.sections) {
    const rows = removedBySection.get(section.id);
    if (rows !== undefined && !to.sections.some((s) => s.id === section.id)) {
      withRemoved.push({ id: section.id, title: sectionTitle(from, section), rows });
    }
  }
  const all = withRemoved.flatMap((section) => section.rows);
  const count = (change: BarChange) => all.filter((row) => row.change === change).length;
  return {
    sections: withRemoved,
    summary: {
      added: count("added"),
      removed: count("removed"),
      changed: count("changed"),
      moved: count("moved"),
    },
  };
}

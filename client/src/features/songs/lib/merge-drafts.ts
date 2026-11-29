import type { Bar, Draft, Section } from "@barz/shared";
import { newDraftId } from "./draft-ids";

export interface MergeResult {
  draft: Draft;
  // Local copies of bars both sides changed differently, shown as "two versions".
  conflict_bar_ids: string[];
}

interface Located {
  section_id: string;
  text: string;
}

function barIndex(draft: Draft): Map<string, Located> {
  const index = new Map<string, Located>();
  for (const section of draft.sections) {
    for (const bar of section.bars) {
      index.set(bar.id, { section_id: section.id, text: bar.text });
    }
  }
  return index;
}

function sectionIndex(draft: Draft): Map<string, Section> {
  return new Map(draft.sections.map((section) => [section.id, section]));
}

function relativeOrderChanged(base: readonly string[], side: readonly string[]): boolean {
  const inBase = new Set(base);
  const common = side.filter((id) => inBase.has(id));
  const sideSet = new Set(side);
  const baseCommon = base.filter((id) => sideSet.has(id));
  return common.some((id, index) => baseCommon[index] !== id);
}

// FR-SONG-06 ordering: the only side that reordered wins; if both did, remote wins. Ids the
// winning order lacks go after their nearest predecessor in the order that has them.
export function mergeOrder(
  base: readonly string[],
  local: readonly string[],
  remote: readonly string[],
  keep: ReadonlySet<string>,
): string[] {
  const localWins = relativeOrderChanged(base, local) && !relativeOrderChanged(base, remote);
  const primary = localWins ? local : remote;
  const secondary = localWins ? remote : local;
  const result = primary.filter((id) => keep.has(id));
  const placed = new Set(result);
  for (const list of [secondary, base]) {
    list.forEach((id, index) => {
      if (!keep.has(id) || placed.has(id)) {
        return;
      }
      let anchor = -1;
      for (let back = index - 1; back >= 0; back -= 1) {
        const before = list[back];
        if (before !== undefined && placed.has(before)) {
          anchor = result.indexOf(before);
          break;
        }
      }
      result.splice(anchor + 1, 0, id);
      placed.add(id);
    });
  }
  return result;
}

type Side = Located | undefined;

function pick(
  base: Side,
  local: Side,
  remote: Side,
): { keep: Located | null; copy: string | null } {
  const changed = (side: Side) =>
    side?.text !== base?.text || side?.section_id !== base?.section_id;
  if (base === undefined) {
    if (local !== undefined && remote !== undefined && local.text !== remote.text) {
      return { keep: remote, copy: local.text };
    }
    return { keep: remote ?? local ?? null, copy: null };
  }
  if (local === undefined && remote === undefined) {
    return { keep: null, copy: null };
  }
  if (local === undefined) {
    return { keep: remote !== undefined && changed(remote) ? remote : null, copy: null };
  }
  if (remote === undefined) {
    return { keep: changed(local) ? local : null, copy: null };
  }
  const textLocal = local.text !== base.text;
  const textRemote = remote.text !== base.text;
  const section = remote.section_id !== base.section_id ? remote.section_id : local.section_id;
  if (textLocal && textRemote && local.text !== remote.text) {
    return { keep: { section_id: section, text: remote.text }, copy: local.text };
  }
  return { keep: { section_id: section, text: textLocal ? local.text : remote.text }, copy: null };
}

function mergeSectionFields(
  base: Section | undefined,
  local: Section | undefined,
  remote: Section | undefined,
) {
  const source = local ?? remote;
  if (source === undefined) {
    return null;
  }
  const field = <K extends "type" | "label">(key: K): Section[K] => {
    if (local !== undefined && local[key] !== base?.[key]) {
      return local[key];
    }
    return (remote ?? source)[key];
  };
  return { id: source.id, type: field("type"), label: field("label") };
}

// Three-way merge of the last confirmed draft (base), the editor's draft (local) and the
// server's (remote). Pure and deterministic apart from the ids of conflict copies.
export function mergeDrafts(
  base: Draft,
  local: Draft,
  remote: Draft,
  makeId: () => string = newDraftId,
): MergeResult {
  const bars = { base: barIndex(base), local: barIndex(local), remote: barIndex(remote) };
  const sections = {
    base: sectionIndex(base),
    local: sectionIndex(local),
    remote: sectionIndex(remote),
  };

  const resolved = new Map<string, Located>();
  const copies = new Map<string, Bar>();
  const allBarIds = new Set([...bars.base.keys(), ...bars.local.keys(), ...bars.remote.keys()]);
  for (const id of allBarIds) {
    const { keep, copy } = pick(bars.base.get(id), bars.local.get(id), bars.remote.get(id));
    if (keep !== null) {
      resolved.set(id, keep);
      if (copy !== null) {
        copies.set(id, { id: makeId(), text: copy });
      }
    }
  }

  const sectionIds = new Set<string>();
  for (const id of new Set([
    ...sections.base.keys(),
    ...sections.local.keys(),
    ...sections.remote.keys(),
  ])) {
    const inLocal = sections.local.has(id);
    const inRemote = sections.remote.has(id);
    const holdsBar = [...resolved.values()].some((bar) => bar.section_id === id);
    const changedOn = (side: Map<string, Section>) => {
      const was = sections.base.get(id);
      const now = side.get(id);
      return now !== undefined && (now.type !== was?.type || now.label !== was.label);
    };
    const deletedOnOneSide = sections.base.has(id) && (!inLocal || !inRemote);
    if (inLocal && inRemote) {
      sectionIds.add(id);
    } else if (!sections.base.has(id) && (inLocal || inRemote)) {
      sectionIds.add(id);
    } else if (
      deletedOnOneSide &&
      (holdsBar || changedOn(sections.local) || changedOn(sections.remote))
    ) {
      sectionIds.add(id);
    }
  }
  for (const bar of resolved.values()) {
    sectionIds.add(bar.section_id);
  }

  const order = mergeOrder(
    base.sections.map((s) => s.id),
    local.sections.map((s) => s.id),
    remote.sections.map((s) => s.id),
    sectionIds,
  );

  const barsOf = (draft: Draft, sectionId: string) =>
    draft.sections.find((s) => s.id === sectionId)?.bars.map((b) => b.id) ?? [];

  const merged: Section[] = [];
  for (const sectionId of order) {
    const fields = mergeSectionFields(
      sections.base.get(sectionId),
      sections.local.get(sectionId),
      sections.remote.get(sectionId),
    ) ?? {
      id: sectionId,
      type: sections.base.get(sectionId)?.type ?? "verse",
      label: sections.base.get(sectionId)?.label ?? "",
    };
    const keep = new Set(
      [...resolved.entries()].filter(([, bar]) => bar.section_id === sectionId).map(([id]) => id),
    );
    const barOrder = mergeOrder(
      barsOf(base, sectionId),
      barsOf(local, sectionId),
      barsOf(remote, sectionId),
      keep,
    );
    for (const id of keep) {
      if (!barOrder.includes(id)) {
        barOrder.push(id);
      }
    }
    const sectionBars: Bar[] = [];
    for (const id of barOrder) {
      const bar = resolved.get(id);
      if (bar !== undefined) {
        sectionBars.push({ id, text: bar.text });
        const copy = copies.get(id);
        if (copy !== undefined) {
          sectionBars.push(copy);
        }
      }
    }
    merged.push({ ...fields, bars: sectionBars });
  }
  return {
    draft: { sections: merged },
    conflict_bar_ids: [...copies.values()].map((bar) => bar.id),
  };
}

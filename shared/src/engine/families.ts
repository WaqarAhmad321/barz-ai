import type { Consonant, Syllable, Vowel } from "./phones.js";
import { readableTail } from "./readable.js";
import { COLOUR_COUNT, PATTERN_COUNT, SLOT_COUNT } from "./weights.js";

export type MemberRole = "end" | "internal";

export interface FamilyMember {
  readonly section_id: string;
  readonly bar_id: string;
  readonly bar_index: number;
  readonly token_index: number;
  readonly role: MemberRole;
  readonly text: string;
}

export interface Family {
  readonly id: string;
  readonly label: string;
  readonly slot: number;
  readonly colour: number;
  readonly pattern: number;
  readonly count: number;
  readonly members: readonly FamilyMember[];
}

export type SlotMap = Readonly<Record<string, number>>;

const VOWEL_CLASS: Readonly<Record<Vowel, string>> = {
  A: "aa",
  AA: "aa",
  O: "o",
  AU: "o",
  I: "ee",
  II: "ee",
  E: "e",
  AE: "e",
  U: "oo",
  UU: "oo",
  AY: "ay",
  AW: "ow",
  OY: "oy",
};

const VOWEL_CLASS_ORDER = ["aa", "o", "ee", "e", "oo", "ay", "ow", "oy"];

const CODA_CLASS: Readonly<Record<Consonant, string>> = {
  P: "p",
  B: "p",
  T: "t",
  D: "t",
  TH: "t",
  DH: "t",
  K: "k",
  G: "k",
  X: "k",
  GH: "k",
  F: "f",
  V: "f",
  S: "s",
  Z: "s",
  SH: "s",
  ZH: "s",
  CH: "ch",
  JH: "ch",
  M: "m",
  N: "n",
  NG: "n",
  L: "l",
  R: "r",
  Y: "y",
  H: "",
};

const CODA_CLASS_ORDER = ["", "r", "n", "t", "l", "k", "m", "s", "p", "f", "ch", "y"];

/** The canonical tail of a word: its last vowel class and last coda consonant class, e.g. `aa|r` for yaar, pyar and star. */
export function tailClass(syllables: readonly Syllable[]): string {
  const last = syllables.at(-1);
  if (last === undefined) return "";
  const coda = last.coda.at(-1);
  return `${VOWEL_CLASS[last.nucleus]}|${coda === undefined ? "" : CODA_CLASS[coda]}`;
}

export function vowelClassOf(vowel: Vowel): string {
  return VOWEL_CLASS[vowel];
}

export class UnionFind {
  private readonly parent: number[];

  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, index) => index);
  }

  find(index: number): number {
    let root = index;
    while ((this.parent[root] ?? root) !== root) root = this.parent[root] ?? root;
    let current = index;
    while (current !== root) {
      const next = this.parent[current] ?? root;
      this.parent[current] = root;
      current = next;
    }
    return root;
  }

  union(a: number, b: number): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA === rootB) return;
    if (rootA < rootB) this.parent[rootB] = rootA;
    else this.parent[rootA] = rootB;
  }
}

export interface FamilyNode {
  readonly member: FamilyMember;
  readonly tail: string;
  readonly syllables: readonly Syllable[];
}

function homeSlot(id: string): number {
  const [vowelClass = "", codaWithSuffix = ""] = id.split("|");
  const coda = codaWithSuffix.split("#")[0] ?? "";
  const colourIndex = VOWEL_CLASS_ORDER.indexOf(vowelClass);
  const colour = colourIndex < 0 ? 0 : colourIndex;
  const codaIndex = CODA_CLASS_ORDER.indexOf(coda);
  const pattern = (codaIndex < 0 ? 0 : codaIndex) % PATTERN_COUNT;
  return pattern * COLOUR_COUNT + colour;
}

function colourOf(slot: number): number {
  return slot % COLOUR_COUNT;
}

function nearestFree(home: number, used: ReadonlyMap<number, string>): number {
  const usedColours = new Set([...used.keys()].map(colourOf));
  const pattern = Math.floor(home / COLOUR_COUNT);
  const homeColour = colourOf(home);
  for (let distance = 0; distance < COLOUR_COUNT; distance++) {
    for (const direction of distance === 0 ? [0] : [1, -1]) {
      const colour =
        (((homeColour + direction * distance) % COLOUR_COUNT) + COLOUR_COUNT) % COLOUR_COUNT;
      const slot = pattern * COLOUR_COUNT + colour;
      if (!usedColours.has(colour) && !used.has(slot)) return slot;
    }
  }
  for (let distance = 0; distance < SLOT_COUNT; distance++) {
    for (const direction of distance === 0 ? [0] : [1, -1]) {
      const slot = (((home + direction * distance) % SLOT_COUNT) + SLOT_COUNT) % SLOT_COUNT;
      if (!used.has(slot)) return slot;
    }
  }
  return home;
}

/** Groups linked nodes into families, names each by its canonical tail and keeps colour slots stable across edits (FR-LYR-10, §7.5). */
export function buildFamilies(
  nodes: readonly FamilyNode[],
  edges: readonly (readonly [number, number])[],
  previous: SlotMap,
): { families: Family[]; slots: Record<string, number>; memberFamily: Map<number, string> } {
  const sets = new UnionFind(nodes.length);
  for (const [a, b] of edges) sets.union(a, b);
  const groups = new Map<number, number[]>();
  nodes.forEach((_, index) => {
    const root = sets.find(index);
    const group = groups.get(root);
    if (group === undefined) groups.set(root, [index]);
    else group.push(index);
  });
  const components = [...groups.values()]
    .filter((group) => group.length >= 2)
    .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
  const taken = new Set<string>();
  const named = components.map((group) => {
    const tally = new Map<string, number>();
    for (const index of group) {
      const tail = nodes[index]?.tail ?? "";
      tally.set(tail, (tally.get(tail) ?? 0) + 1);
    }
    const tails = [...tally.entries()].sort(
      (a, b) => b[1] - a[1] || firstIndex(group, nodes, a[0]) - firstIndex(group, nodes, b[0]),
    );
    const preferred = tails
      .map(([tail]) => tail)
      .find((tail) => previous[tail] !== undefined && !taken.has(tail));
    let id = preferred ?? tails[0]?.[0] ?? "";
    let suffix = 2;
    while (taken.has(id)) id = `${(tails[0]?.[0] ?? "").split("#")[0] ?? ""}#${suffix++}`;
    taken.add(id);
    return { id, group };
  });
  const used = new Map<number, string>();
  const slots: Record<string, number> = {};
  for (const { id } of named) {
    const kept = previous[id];
    if (kept !== undefined && kept >= 0 && kept < SLOT_COUNT && !used.has(kept)) {
      used.set(kept, id);
      slots[id] = kept;
    }
  }
  for (const { id } of named) {
    if (slots[id] !== undefined) continue;
    const slot = nearestFree(homeSlot(id), used);
    used.set(slot, id);
    slots[id] = slot;
  }
  const memberFamily = new Map<number, string>();
  const families: Family[] = named.map(({ id, group }) => {
    for (const index of group) memberFamily.set(index, id);
    const slot = slots[id] ?? 0;
    const members = group
      .map((index) => nodes[index]?.member)
      .filter((member): member is FamilyMember => member !== undefined);
    const canonical =
      group.find((index) => nodes[index]?.tail === id.split("#")[0]) ?? group[0] ?? 0;
    const tail = readableTail(nodes[canonical]?.syllables ?? [], 1);
    return {
      id,
      label: `-${tail} ×${members.length}`,
      slot,
      colour: colourOf(slot),
      pattern: Math.floor(slot / COLOUR_COUNT),
      count: members.length,
      members,
    };
  });
  return { families, slots, memberFamily };
}

function firstIndex(group: readonly number[], nodes: readonly FamilyNode[], tail: string): number {
  return group.find((index) => nodes[index]?.tail === tail) ?? Number.MAX_SAFE_INTEGER;
}

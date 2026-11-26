import type { Consonant, Syllable, Vowel } from "./phones.js";
import { readableTail } from "./readable.js";
import { schemeLetter } from "./scheme.js";
import { SLOT_COUNT } from "./weights.js";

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
  readonly letter: string;
  readonly slot: number | null;
  readonly count: number;
  readonly members: readonly FamilyMember[];
}

export type SlotMap = Readonly<Record<string, number | null>>;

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

/** A family's home slot is its vowel class's colour, so `-aar` is gold and `-or` sky in every song. */
function homeSlot(id: string): number {
  const vowelClass = id.split("|")[0] ?? "";
  const index = VOWEL_CLASS_ORDER.indexOf(vowelClass);
  return index < 0 ? 0 : index;
}

function nearestFree(home: number, used: ReadonlySet<number>): number | null {
  for (let distance = 0; distance < SLOT_COUNT; distance++) {
    for (const direction of distance === 0 ? [0] : [1, -1]) {
      const slot = home + direction * distance;
      if (slot >= 0 && slot < SLOT_COUNT && !used.has(slot)) return slot;
    }
  }
  return null;
}

/** Groups linked nodes into families, names each by its canonical tail and keeps colour slots stable across edits (FR-LYR-10, §7.5). */
export function buildFamilies(
  nodes: readonly FamilyNode[],
  edges: readonly (readonly [number, number])[],
  previous: SlotMap,
): { families: Family[]; slots: Record<string, number | null>; memberFamily: Map<number, string> } {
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
  const used = new Set<number>();
  const slots: Record<string, number | null> = {};
  for (const { id } of named) {
    const kept = previous[id];
    if (kept !== undefined && kept !== null && kept >= 0 && kept < SLOT_COUNT && !used.has(kept)) {
      used.add(kept);
      slots[id] = kept;
    }
  }
  for (const { id } of named) {
    if (slots[id] !== undefined) continue;
    const slot = nearestFree(homeSlot(id), used);
    if (slot !== null) used.add(slot);
    slots[id] = slot;
  }
  const memberFamily = new Map<number, string>();
  const families: Family[] = named.map(({ id, group }, order) => {
    for (const index of group) memberFamily.set(index, id);
    const slot = slots[id] ?? null;
    const members = group
      .map((index) => nodes[index]?.member)
      .filter((member): member is FamilyMember => member !== undefined);
    const canonical =
      group.find((index) => nodes[index]?.tail === id.split("#")[0]) ?? group[0] ?? 0;
    const tail = readableTail(nodes[canonical]?.syllables ?? [], 1);
    return {
      id,
      label: `-${tail} ×${members.length}`,
      letter: schemeLetter(order),
      slot,
      count: members.length,
      members,
    };
  });
  return { families, slots, memberFamily };
}

function firstIndex(group: readonly number[], nodes: readonly FamilyNode[], tail: string): number {
  return group.find((index) => nodes[index]?.tail === tail) ?? Number.MAX_SAFE_INTEGER;
}

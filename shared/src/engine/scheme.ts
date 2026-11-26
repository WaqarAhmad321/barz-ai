import { SCHEME_BREAKS_MAX, SCHEME_BREAK_MIN_BARS } from "./weights.js";
export type SchemePattern = "couplets" | "alternate" | "monorhyme" | "enclosed" | "free" | "none";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Scheme letters A–Z, then AA, AB… for sections with more than 26 distinct end sounds. */
export function schemeLetter(index: number): string {
  if (index < ALPHABET.length) return ALPHABET[index] ?? "A";
  const first = ALPHABET[Math.floor(index / ALPHABET.length) - 1] ?? "Z";
  return `${first}${ALPHABET[index % ALPHABET.length] ?? "A"}`;
}

function allPairs(letters: readonly string[], test: (index: number) => boolean): boolean {
  for (let index = 0; index < letters.length; index++) if (!test(index)) return false;
  return true;
}

/** Names the pattern of a section's letters (FR-LYR-11); bars without an end are left out before this is called. */
export function schemePattern(letters: readonly string[]): SchemePattern {
  const count = letters.length;
  if (count < 2) return "none";
  const first = letters[0];
  if (count >= 3 && letters.every((letter) => letter === first)) return "monorhyme";
  if (
    count % 2 === 0 &&
    allPairs(letters, (index) =>
      index % 2 === 0 ? letters[index] === letters[index + 1] : true,
    ) &&
    allPairs(
      letters,
      (index) => index < 2 || index % 2 === 1 || letters[index] !== letters[index - 2],
    )
  ) {
    return "couplets";
  }
  if (
    count >= 4 &&
    letters[0] !== letters[1] &&
    allPairs(letters, (index) => index + 2 >= count || letters[index] === letters[index + 2])
  ) {
    return "alternate";
  }
  if (
    count % 4 === 0 &&
    allPairs(letters, (index) => {
      const offset = index % 4;
      const base = index - offset;
      if (offset === 0)
        return letters[base] === letters[base + 3] && letters[base] !== letters[base + 1];
      if (offset === 1) return letters[base + 1] === letters[base + 2];
      return true;
    })
  ) {
    return "enclosed";
  }
  return "free";
}

export type NearPattern = "couplets" | "alternate" | "monorhyme";

export interface SchemeBreak {
  readonly pattern: NearPattern;
  readonly bar: number;
  readonly partner: number | null;
  readonly other: number | null;
}

interface Ended {
  readonly number: number;
  readonly letter: string;
}

function pairBreaks(
  ended: readonly Ended[],
  pairs: readonly (readonly [number, number])[],
  pattern: NearPattern,
): SchemeBreak[] {
  const counts = new Map<string, number>();
  for (const bar of ended) counts.set(bar.letter, (counts.get(bar.letter) ?? 0) + 1);
  const orphans = ended.filter((bar) => counts.get(bar.letter) === 1).map((bar) => bar.number);
  const out: SchemeBreak[] = [];
  let intact = 0;
  for (const [first, second] of pairs) {
    const a = ended[first];
    const b = ended[second];
    if (a === undefined || b === undefined) continue;
    if (a.letter === b.letter) {
      intact++;
      continue;
    }
    const breaking = counts.get(b.letter) === 1 || counts.get(a.letter) !== 1 ? b : a;
    const partner = breaking === b ? a : b;
    const other = orphans
      .filter((number) => number !== breaking.number && number !== partner.number)
      .sort((x, y) => Math.abs(x - breaking.number) - Math.abs(y - breaking.number))[0];
    out.push({ pattern, bar: breaking.number, partner: partner.number, other: other ?? null });
  }
  return intact >= Math.max(1, out.length) ? out : [];
}

/** Bars that break a pattern the section otherwise keeps (couplets, alternate or monorhyme off by one or two bars); a section with no near pattern has none. */
export function schemeBreaks(letters: readonly (string | null)[]): SchemeBreak[] {
  const ended: Ended[] = letters.flatMap((letter, index) =>
    letter === null ? [] : [{ number: index + 1, letter }],
  );
  if (
    ended.length < SCHEME_BREAK_MIN_BARS ||
    schemePattern(ended.map((bar) => bar.letter)) !== "free"
  )
    return [];
  const couplets: [number, number][] = [];
  for (let index = 0; index + 1 < ended.length; index += 2) couplets.push([index, index + 1]);
  const alternate: [number, number][] = [];
  for (let base = 0; base + 3 < ended.length; base += 4)
    alternate.push([base, base + 2], [base + 1, base + 3]);
  const tally = new Map<string, number>();
  for (const bar of ended) tally.set(bar.letter, (tally.get(bar.letter) ?? 0) + 1);
  const [majority = ""] =
    [...tally.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0] ?? [];
  const holder = ended.find((bar) => bar.letter === majority)?.number ?? null;
  const majorityCount = tally.get(majority) ?? 0;
  const mono: SchemeBreak[] =
    majorityCount < ended.length - SCHEME_BREAKS_MAX
      ? []
      : ended
          .filter((bar) => bar.letter !== majority)
          .map((bar) => ({ pattern: "monorhyme", bar: bar.number, partner: holder, other: null }));
  const options = [
    pairBreaks(ended, couplets, "couplets"),
    pairBreaks(ended, alternate, "alternate"),
    mono,
  ];
  const best = options.find(
    (breaks) =>
      breaks.length >= 1 &&
      breaks.length <= SCHEME_BREAKS_MAX &&
      breaks.length ===
        Math.min(...options.map((option) => (option.length === 0 ? Infinity : option.length))),
  );
  return best ?? [];
}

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

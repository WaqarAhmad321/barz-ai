import type { Engine, RhymeCandidate } from "@barz/shared/engine";

export interface RhymeFamily {
  readonly key: string;
  readonly seed: string;
  readonly words: readonly string[];
  readonly multi: readonly string[];
}

const SEEDS_MAX = 8;
const FAMILIES_MAX = 6;
const WORDS_PER_FAMILY = 8;
const MIN_FAMILY_WORDS = 3;
const MIN_SEED_LENGTH = 3;
const FINDER_LIMIT = 30;

const SEED_STOPWORDS: ReadonlySet<string> = new Set([
  "the",
  "and",
  "with",
  "about",
  "song",
  "that",
  "this",
  "from",
  "hai",
  "hain",
  "main",
  "mein",
  "nahi",
  "kya",
  "kar",
  "raha",
  "rahi",
  "tha",
  "thi",
]);

function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\s']/gu, " ")
    .split(/\s+/u)
    .filter((word) => word.length >= MIN_SEED_LENGTH && !SEED_STOPWORDS.has(word));
}

// The words the plan builds rhymes around: the draft's end words first, then the brief's key words.
export function seedWords(input: {
  readonly title: string;
  readonly theme: string | null;
  readonly story: string | null;
  readonly bars: readonly string[];
}): string[] {
  const ends = input.bars.map((bar) => wordsOf(bar).at(-1) ?? "").filter((word) => word !== "");
  const brief = [input.title, input.theme ?? "", input.story ?? ""].flatMap(wordsOf);
  const unique = [...new Set([...ends.reverse(), ...brief])];
  return unique.slice(0, SEEDS_MAX);
}

function counts(candidate: RhymeCandidate): boolean {
  if (candidate.kind === "perfect" || candidate.kind === "slant") {
    return true;
  }
  return candidate.kind === "assonance" && candidate.chain >= 2;
}

// Engine-made end-sound families (one per sound key), multisyllabic chains listed first.
export function rhymeFamilies(engine: Engine, seeds: readonly string[]): RhymeFamily[] {
  const families: RhymeFamily[] = [];
  const keys = new Set<string>();
  for (const seed of seeds) {
    const result = engine.findRhymes(seed, { limit: FINDER_LIMIT });
    if (result.key === "" || keys.has(result.key)) {
      continue;
    }
    const usable = result.candidates.filter(
      (candidate) => counts(candidate) && candidate.text.toLowerCase() !== seed,
    );
    const multi = usable.filter((candidate) => candidate.chain >= 2).map((c) => c.text);
    const ordered = [...new Set([...multi, ...usable.map((candidate) => candidate.text)])];
    if (ordered.length < MIN_FAMILY_WORDS) {
      continue;
    }
    keys.add(result.key);
    families.push({
      key: result.key,
      seed,
      words: ordered.slice(0, WORDS_PER_FAMILY),
      multi: multi.slice(0, WORDS_PER_FAMILY),
    });
    if (families.length === FAMILIES_MAX) {
      break;
    }
  }
  return families;
}

export function familiesText(families: readonly RhymeFamily[]): string {
  if (families.length === 0) {
    return "No engine families were found; pick end sounds that fit the brief.";
  }
  return families
    .map(
      (family, index) =>
        `F${String(index + 1)} (with "${family.seed}"): ${family.words.join(", ")}${
          family.multi.length > 0 ? ` | multisyllabic: ${family.multi.join(", ")}` : ""
        }`,
    )
    .join("\n");
}

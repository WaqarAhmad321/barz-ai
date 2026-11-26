import type { TokenLang } from "./langid.js";

export interface LanguageMix {
  readonly en_pct: number;
  readonly ru_pct: number;
  readonly ur_pct: number;
}

interface LabelledToken {
  readonly kind: string;
  readonly lang: TokenLang;
}

/** Share of word tokens per language in whole percent; Punjabi counts as Roman Urdu. Rounded by largest remainder so the three add up to 100. */
export function languageMixOf(tokens: readonly LabelledToken[]): LanguageMix {
  let en = 0;
  let ru = 0;
  let ur = 0;
  for (const token of tokens) {
    if (token.kind !== "word") continue;
    if (token.lang === "en") en++;
    else if (token.lang === "ru") ru++;
    else if (token.lang === "ur") ur++;
  }
  const total = en + ru + ur;
  if (total === 0) return { en_pct: 0, ru_pct: 0, ur_pct: 0 };
  const raw = [(en * 100) / total, (ru * 100) / total, (ur * 100) / total];
  const floors = raw.map(Math.floor);
  let left = 100 - floors.reduce((sum, value) => sum + value, 0);
  const order = raw
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    floors[index] = (floors[index] ?? 0) + 1;
    left--;
  }
  return { en_pct: floors[0] ?? 0, ru_pct: floors[1] ?? 0, ur_pct: floors[2] ?? 0 };
}

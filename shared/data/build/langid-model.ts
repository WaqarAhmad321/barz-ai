const PRUNED_TRIGRAMS = 2600;
const SMOOTHING = 0.5;
const ALPHABET_SIZE = 28;
const TENTHS = 10;
export const TRIGRAM_FLOOR = -7;

export interface WeightedWord {
  readonly word: string;
  readonly weight: number;
}

/** A character trigram model over `^^word$`: the most frequent trigrams with their smoothed −log P in tenths, the format data.ts reads. */
export function trainTrigrams(words: readonly WeightedWord[]): string {
  const trigrams = new Map<string, number>();
  const contexts = new Map<string, number>();
  for (const { word, weight } of words) {
    const padded = `^^${word}$`;
    for (let index = 0; index + 3 <= padded.length; index++) {
      const tri = padded.slice(index, index + 3);
      trigrams.set(tri, (trigrams.get(tri) ?? 0) + weight);
      const context = tri.slice(0, 2);
      contexts.set(context, (contexts.get(context) ?? 0) + weight);
    }
  }
  return [...trigrams.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, PRUNED_TRIGRAMS)
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([tri, count]) => {
      const context = contexts.get(tri.slice(0, 2)) ?? count;
      const logp = Math.log((count + SMOOTHING) / (context + SMOOTHING * ALPHABET_SIZE));
      return `${tri}${Math.round(-logp * TENTHS)}`;
    })
    .join(" ");
}

import { detectScript } from "@barz/shared/engine";
import { diffWords } from "diff";

export interface WordPart {
  readonly text: string;
  readonly kind: "same" | "added" | "removed";
}

let urduSegmenter: Intl.Segmenter | null = null;

function segmenterFor(...texts: string[]): Intl.Segmenter | undefined {
  if (!texts.some((text) => detectScript(text) === "urdu" || detectScript(text) === "mixed")) {
    return undefined;
  }
  urduSegmenter ??= new Intl.Segmenter("ur", { granularity: "word" });
  return urduSegmenter;
}

// Word-level changes inside one bar; whitespace-only changes are not marked.
export function diffBarWords(from: string, to: string): WordPart[] {
  const segmenter = segmenterFor(from, to);
  const changes = diffWords(from, to, segmenter === undefined ? {} : { intlSegmenter: segmenter });
  return changes.map((change) => ({
    text: change.value,
    kind: change.added ? "added" : change.removed ? "removed" : "same",
  }));
}

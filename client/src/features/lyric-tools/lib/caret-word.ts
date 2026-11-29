import type { Draft } from "@barz/shared";

const WORD_BEFORE = /[\p{L}\p{M}']+$/u;
const WORD_AFTER = /^[\p{L}\p{M}']+/u;

export function wordAtCaret(text: string, at: number): string {
  const before = WORD_BEFORE.exec(text.slice(0, at))?.[0] ?? "";
  const after = WORD_AFTER.exec(text.slice(at))?.[0] ?? "";
  const word = `${before}${after}`;
  return word !== "" ? word : (text.trim().split(/\s+/u).at(-1) ?? "");
}

// The word the caret sits in, or the bar's last word when the caret is between words.
export function caretWord(draft: Draft, caret: { bar_id: string; at: number } | null): string {
  if (caret === null) {
    return "";
  }
  const bar = draft.sections.flatMap((section) => section.bars).find((b) => b.id === caret.bar_id);
  return bar === undefined ? "" : wordAtCaret(bar.text, caret.at);
}

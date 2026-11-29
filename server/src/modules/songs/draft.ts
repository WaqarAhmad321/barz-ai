import { createHash, randomBytes } from "node:crypto";
import type { Brief, Draft, DraftStats } from "@barz/shared";

const DRAFT_ID_BYTES = 9;
const WORD = /\S+/gu;

export const EMPTY_DRAFT: Draft = { sections: [] };

export function newDraftId(): string {
  return randomBytes(DRAFT_ID_BYTES).toString("base64url");
}

export function draftStats(draft: Draft): DraftStats {
  let barCount = 0;
  let wordCount = 0;
  for (const section of draft.sections) {
    for (const bar of section.bars) {
      const words = bar.text.match(WORD)?.length ?? 0;
      if (words > 0) {
        barCount += 1;
      }
      wordCount += words;
    }
  }
  return { section_count: draft.sections.length, bar_count: barCount, word_count: wordCount };
}

export function hasText(draft: Draft): boolean {
  return draft.sections.some((section) => section.bars.some((bar) => bar.text.trim() !== ""));
}

export function searchText(title: string, brief: Pick<Brief, "theme" | "tone">, draft: Draft) {
  const parts = [title, brief.theme ?? "", brief.tone ?? ""];
  for (const section of draft.sections) {
    for (const bar of section.bars) {
      parts.push(bar.text);
    }
  }
  return parts.join("\n").normalize("NFC").toLowerCase();
}

// Key order is fixed here, so equal lyrics always hash equally whatever order a client sent.
export function contentHash(draft: Draft): string {
  const canonical = draft.sections.map((section) => [
    section.id,
    section.type,
    section.label,
    section.bars.map((bar) => [bar.id, bar.text.normalize("NFC")]),
  ]);
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

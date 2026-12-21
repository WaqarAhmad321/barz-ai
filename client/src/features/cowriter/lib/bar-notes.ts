import type { Suggestion } from "@barz/shared";

export interface BarNote {
  readonly key: string;
  readonly text: string;
  readonly bars: number;
  readonly child_suggestion_id: string | null;
}

// The co-writer's latest notes pinned in the margin: each report item sits by the first bar it
// names. Only the newest notes report counts, so older advice never piles up beside the lyrics.
export function notesForBar(latest: Suggestion | undefined, barId: string): BarNote[] {
  const items = latest?.report?.items ?? [];
  return items.flatMap((item, index) =>
    item.bar_ids[0] === barId
      ? [
          {
            key: `${latest?.id ?? ""}:${String(index)}`,
            text: item.text,
            bars: item.bar_ids.length,
            child_suggestion_id: item.child_suggestion_id,
          },
        ]
      : [],
  );
}

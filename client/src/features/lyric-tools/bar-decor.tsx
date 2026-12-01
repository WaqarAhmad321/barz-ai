import type { BarSlotProps } from "@/shared/studio/slots";
import { cn } from "@/shared/lib/utils";
import { barSegments } from "./lib/segments";
import { slotColour, slotTint, useLyricLayer } from "./lyric-layer-context";

const DECORATION: Record<"end" | "internal" | "multi", string> = {
  end: "decoration-solid",
  internal: "decoration-dotted",
  multi: "decoration-wavy",
};

// The bar's text, invisible, laid exactly under the editor's text so only the marks show.
export function BarDecor({ bar_id, text }: BarSlotProps) {
  const layer = useLyricLayer();
  const bar = layer?.bars.get(bar_id);
  if (layer?.visible !== true || bar?.text !== text || bar.marks.length === 0) {
    return null;
  }
  return (
    <div
      aria-hidden
      data-testid="rhyme-layer"
      className="pointer-events-none absolute inset-0 overflow-hidden py-1 type-lyric whitespace-pre-wrap text-transparent [overflow-wrap:break-word] [unicode-bidi:plaintext]"
      dir="auto"
    >
      {barSegments(text, bar.marks).map((segment, index) =>
        segment.mark === null ? (
          <span key={index}>{segment.text}</span>
        ) : (
          <span
            key={index}
            data-rhyme-slot={segment.mark.slot ?? "none"}
            data-rhyme-family={segment.mark.family_id}
            className={cn(
              "rounded-[2px] underline decoration-[3px] underline-offset-4",
              DECORATION[segment.mark.role],
            )}
            style={{
              textDecorationColor: slotColour(segment.mark.slot) ?? "var(--ink-soft)",
              backgroundColor: slotTint(segment.mark.slot),
            }}
          >
            {segment.text}
          </span>
        ),
      )}
    </div>
  );
}

// Syllables and the scheme letter after the bar.
export function BarMeta({ bar_id, text }: BarSlotProps) {
  const layer = useLyricLayer();
  const bar = layer?.bars.get(bar_id);
  if (bar?.text !== text || text.trim() === "") {
    return null;
  }
  const family = bar.end?.family_id ?? null;
  const slot = family === null ? null : (layer?.analysis?.slots[family] ?? null);
  return (
    <span className="flex shrink-0 items-baseline gap-2 pt-2 type-data text-ink-faint">
      <span title={bar.syllables.estimated ? "Estimated syllables" : "Syllables"}>
        {bar.syllables.estimated ? "~" : ""}
        {bar.syllables.count}
      </span>
      {bar.letter !== null && (
        <span
          className="w-4 font-semibold"
          style={{ color: layer?.visible === true ? slotColour(slot) : undefined }}
        >
          {bar.letter}
        </span>
      )}
    </span>
  );
}

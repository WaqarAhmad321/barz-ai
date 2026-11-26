import { segmentText, slotClass, type RhymeMark } from "@/lib/marks";
import { hasUrduScript } from "@/lib/script";

interface RhymeTextProps {
  text: string;
  marks: readonly RhymeMark[];
  animate?: boolean;
}

// Marks are keyed by family and occurrence, so typing elsewhere in the bar never remounts (and
// re-animates) a mark that is already there; only a newly formed mark mounts and wipes in.
export function RhymeText({ text, marks, animate = false }: RhymeTextProps) {
  const seen = new Map<number, number>();
  return segmentText(text, marks).map((segment) => {
    if (!segment.mark) return segment.text;
    const occurrence = seen.get(segment.mark.slot) ?? 0;
    seen.set(segment.mark.slot, occurrence + 1);
    return (
      <span
        key={`${segment.mark.slot}-${occurrence}`}
        className={`rhyme ${slotClass(segment.mark.slot)}`}
        data-fresh={animate ? "" : undefined}
        data-rhyme-slot={segment.mark.slot}
        data-script={hasUrduScript(segment.text) ? "urdu" : undefined}
      >
        {segment.text}
        <span
          aria-hidden="true"
          className={segment.mark.internal ? "rhyme-line rhyme-line-internal" : "rhyme-line"}
        />
      </span>
    );
  });
}

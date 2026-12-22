import type { KeyboardEvent, PointerEvent } from "react";
import { cn } from "@/shared/lib/utils";

export type DragKind = "move" | "start" | "end";

// The box around one region. The waveform under it is drawn by the lane's canvas; this takes the
// pointer and the keyboard.
export function RegionBox({
  label,
  badge,
  leftPx,
  widthPx,
  selected,
  muted,
  onFocus,
  onGrab,
  onKeyDown,
}: {
  label: string;
  badge: string | null;
  leftPx: number;
  widthPx: number;
  selected: boolean;
  muted: boolean;
  onFocus: () => void;
  onGrab: (kind: DragKind, event: PointerEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}) {
  const edge = (kind: "start" | "end") => (
    <span
      aria-hidden
      data-testid={`trim-${kind}`}
      className={cn(
        "absolute inset-y-0 z-10 w-2 cursor-ew-resize touch-none",
        kind === "start" ? "left-0" : "right-0",
        selected && "bg-ink/80",
      )}
      onPointerDown={(event) => {
        event.stopPropagation();
        onGrab(kind, event);
      }}
    />
  );
  return (
    <div
      role="option"
      tabIndex={0}
      aria-label={label}
      aria-selected={selected}
      data-testid="region"
      className={cn(
        "absolute inset-y-0 cursor-grab touch-none overflow-hidden rounded-xs border-2 outline-none active:cursor-grabbing",
        selected ? "z-10 border-ink" : "border-control hover:border-ink-soft",
        muted && "border-dashed",
      )}
      style={{ left: leftPx, width: Math.max(3, widthPx) }}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        onGrab("move", event);
      }}
    >
      {edge("start")}
      {edge("end")}
      {(badge !== null || muted) && (
        <span className="pointer-events-none absolute top-1 left-3 rounded-xs bg-ink px-1.5 py-0.5 type-data text-[11px] font-semibold whitespace-nowrap text-page">
          {[muted ? "Muted" : null, badge].filter((part) => part !== null).join(" · ")}
        </span>
      )}
    </div>
  );
}

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { z } from "zod";
import { cn } from "@/shared/lib/utils";
import { readStored, writeStored } from "@/shared/storage/device-storage";

const STEP_PX = 24;
const storedPixels = z
  .string()
  .regex(/^\d{1,4}$/u)
  .transform(Number);

// A panel's size in pixels, remembered in this browser.
export function useStoredSize(key: string, fallback: number) {
  const [size, setSize] = useState(() => readStored("local", key, storedPixels) ?? fallback);
  const save = (next: number) => {
    setSize(next);
    writeStored("local", key, String(next));
  };
  return [size, save] as const;
}

export function clampSize(size: number, min: number, max: number): number {
  return Math.round(Math.min(Math.max(min, max), Math.max(min, size)));
}

export interface ResizablePanelProps {
  readonly as?: "section" | "aside";
  readonly label: string;
  readonly resizeLabel: string;
  // The edge that drags: the top of a docked band, or the left of a side panel.
  readonly edge: "top" | "left";
  readonly size: number;
  readonly defaultSize: number;
  readonly min: number;
  readonly max: () => number;
  readonly onSizeChange: (size: number) => void;
  readonly className?: string;
  readonly children: ReactNode;
}

const GROW_KEYS = { top: "ArrowUp", left: "ArrowLeft" } as const;
const SHRINK_KEYS = { top: "ArrowDown", left: "ArrowRight" } as const;

// A panel with one draggable edge (mouse, touch and arrow keys); a double-click puts its size
// back. While dragging only the panel's own frame renders, and the size is saved on release.
export function ResizablePanel({
  as: Tag = "section",
  label,
  resizeLabel,
  edge,
  size,
  defaultSize,
  min,
  max,
  onSizeChange,
  className,
  children,
}: ResizablePanelProps) {
  const [dragged, setDragged] = useState<number | null>(null);
  // `latest` is the size under the pointer, which a quick release can reach before it renders.
  const drag = useRef<{ readonly start: number; readonly size: number; latest: number } | null>(
    null,
  );
  const limit = max();
  const shown = clampSize(dragged ?? size, min, limit);
  const along = (event: { clientX: number; clientY: number }) =>
    edge === "top" ? event.clientY : event.clientX;
  const endDrag = () => {
    if (drag.current !== null) {
      onSizeChange(drag.current.latest);
      drag.current = null;
      setDragged(null);
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const targets: Readonly<Record<string, number>> = {
      [GROW_KEYS[edge]]: shown + STEP_PX,
      [SHRINK_KEYS[edge]]: shown - STEP_PX,
      Home: min,
      End: limit,
    };
    const target = targets[event.key];
    if (target !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      onSizeChange(clampSize(target, min, limit));
    }
  };
  return (
    <Tag
      aria-label={label}
      style={edge === "top" ? { height: shown } : { width: shown }}
      className={cn("relative transition-none", className)}
    >
      {/* A focusable separator is the ARIA window-splitter widget, which the rule doesn't know. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        role="separator"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        aria-label={resizeLabel}
        aria-orientation={edge === "top" ? "horizontal" : "vertical"}
        aria-valuemin={min}
        aria-valuemax={Math.max(min, limit)}
        aria-valuenow={shown}
        title="Drag to resize, double-click to reset"
        className={cn(
          "group absolute z-30 flex touch-none items-center justify-center focus-visible:outline-offset-0",
          edge === "top"
            ? "inset-x-0 -top-2 h-4 cursor-row-resize"
            : "inset-y-0 left-0 w-3 cursor-col-resize",
        )}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { start: along(event), size: shown, latest: size };
        }}
        onPointerMove={(event) => {
          if (drag.current !== null) {
            const next = clampSize(
              drag.current.size + drag.current.start - along(event),
              min,
              limit,
            );
            drag.current.latest = next;
            setDragged(next);
          }
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => {
          onSizeChange(defaultSize);
        }}
      >
        <span
          aria-hidden
          className={cn(
            "rounded-full bg-control group-hover:bg-ink-soft group-active:bg-ink",
            edge === "top" ? "h-1 w-12" : "h-12 w-1",
          )}
        />
      </div>
      {children}
    </Tag>
  );
}

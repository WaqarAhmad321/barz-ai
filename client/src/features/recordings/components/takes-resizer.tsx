import { useRef } from "react";
import { DEFAULT_TAKES_PX } from "../lib/takes-width";

const STEP_PX = 24;

export function TakesResizer({
  width,
  onResize,
}: {
  width: number;
  onResize: (width: number) => void;
}) {
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);
  return (
    <button
      type="button"
      aria-label="Resize the takes column"
      title="Drag, or use the left and right arrow keys. Double-click to reset."
      className="group absolute inset-y-0 -left-5 z-10 hidden w-3 cursor-col-resize touch-none items-center justify-center @min-[1100px]:flex"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { startX: event.clientX, startWidth: width };
      }}
      onPointerMove={(event) => {
        if (drag.current !== null) {
          onResize(drag.current.startWidth + drag.current.startX - event.clientX);
        }
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onDoubleClick={() => {
        onResize(DEFAULT_TAKES_PX);
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          onResize(width + (event.key === "ArrowLeft" ? STEP_PX : -STEP_PX));
        }
      }}
    >
      <span
        className="h-9 w-1 rounded-full bg-line group-hover:bg-control group-active:bg-ink-faint"
        aria-hidden
      />
    </button>
  );
}

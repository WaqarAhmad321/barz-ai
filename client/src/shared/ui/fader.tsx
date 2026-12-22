import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "@/shared/lib/utils";
import { clampToRange, isKnobKey, keyValue, valueFraction, type KnobRange } from "./knob-math";
import { useHeldValue } from "./use-held-value";

export interface FaderProps {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  // One arrow key's move; a drag moves in finer steps.
  readonly step: number;
  readonly dragStep: number;
  readonly defaultValue: number;
  readonly format: (value: number) => string;
  readonly onValueChange: (value: number) => void;
  readonly className?: string;
}

const CAP_HEIGHT_PX = 36;
const PERCENT = 100;

// A console fader: the cap moves with the pointer from wherever it was grabbed, a press on the
// rail brings it there, a double-click puts it back. It fills the height it is given.
export function Fader({
  label,
  value: pageValue,
  min,
  max,
  step,
  dragStep,
  defaultValue,
  format,
  onValueChange,
  className,
}: FaderProps) {
  const range: KnobRange = { min, max, step };
  const fine: KnobRange = { min, max, step: dragStep };
  const { shown: value, hold, release } = useHeldValue(pageValue);
  const rail = useRef<HTMLDivElement>(null);
  const cap = useRef<HTMLDivElement>(null);
  const drag = useRef<{ readonly grabOffsetPx: number } | null>(null);
  const fraction = valueFraction(value, range);

  const change = (next: number) => {
    if (hold(next)) {
      onValueChange(next);
    }
    if (drag.current === null) {
      release();
    }
  };
  const moveTo = (clientY: number, grabOffsetPx: number) => {
    const bounds = rail.current?.getBoundingClientRect();
    if (bounds === undefined || bounds.height === 0) {
      return;
    }
    const up = (bounds.bottom - (clientY - grabOffsetPx)) / bounds.height;
    change(clampToRange(min + up * (max - min), fine));
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const bounds = cap.current?.getBoundingClientRect();
    const onCap =
      bounds !== undefined && event.clientY >= bounds.top && event.clientY <= bounds.bottom;
    const grabOffsetPx = onCap ? event.clientY - (bounds.top + bounds.height / 2) : 0;
    drag.current = { grabOffsetPx };
    if (!onCap) {
      moveTo(event.clientY, 0);
    }
  };
  const endDrag = () => {
    drag.current = null;
    release();
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={format(value)}
      title="Drag to move, double-click to reset"
      style={{ paddingBlock: CAP_HEIGHT_PX / 2 }}
      className={cn(
        "relative h-full w-14 cursor-ns-resize touch-none rounded-sm select-none",
        className,
      )}
      onKeyDown={(event) => {
        if (isKnobKey(event.key)) {
          event.preventDefault();
          change(keyValue(event.key, value, range));
        }
      }}
      onPointerDown={onPointerDown}
      onPointerMove={(event) => {
        if (drag.current !== null) {
          moveTo(event.clientY, drag.current.grabOffsetPx);
        }
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={() => {
        change(defaultValue);
      }}
    >
      <div ref={rail} className="relative mx-auto h-full w-1.5 rounded-full bg-raised">
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 rounded-full bg-ink-faint"
          style={{ height: `${String(fraction * PERCENT)}%` }}
        />
        <div
          aria-hidden
          className="absolute left-1/2 h-px w-7 -translate-x-1/2 bg-control"
          style={{ bottom: `${String(valueFraction(defaultValue, range) * PERCENT)}%` }}
        />
        <div
          ref={cap}
          aria-hidden
          className="absolute left-1/2 flex w-10 -translate-x-1/2 translate-y-1/2 items-center rounded-sm border border-control bg-surface shadow-sm"
          style={{ height: CAP_HEIGHT_PX, bottom: `${String(fraction * PERCENT)}%` }}
        >
          <span className="h-0.5 w-full bg-ink" />
        </div>
      </div>
    </div>
  );
}

import { useEffect, useEffectEvent, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "@/shared/lib/utils";
import {
  arcPath,
  clampToRange,
  dragValue,
  isKnobKey,
  keyValue,
  pointerEnd,
  valueFraction,
  type KnobRange,
} from "./knob-math";
import { useHeldValue } from "./use-held-value";

export interface KnobProps {
  readonly label: string;
  readonly value: number;
  readonly onValueChange: (value: number) => void;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly defaultValue: number;
  readonly format: (value: number) => string;
  readonly dense?: boolean;
  readonly disabled?: boolean;
  readonly className?: string;
}

const STROKE_WIDTH = 3;

export function Knob({
  label,
  value: pageValue,
  onValueChange,
  min,
  max,
  step,
  defaultValue,
  format,
  dense = false,
  disabled = false,
  className,
}: KnobProps) {
  const range: KnobRange = { min, max, step };
  const { shown: value, hold, release } = useHeldValue(pageValue);
  const drag = useRef<{ x: number; y: number; value: number } | null>(null);
  const slider = useRef<HTMLDivElement>(null);
  const size = dense ? 32 : 40;
  const center = size / 2;
  const radius = center - STROKE_WIDTH;
  const fraction = valueFraction(value, range);
  const [px, py] = pointerEnd(center, center, radius - 5, fraction);

  const change = (next: number) => {
    if (!disabled && hold(next)) {
      onValueChange(next);
    }
    if (drag.current === null) {
      release();
    }
  };
  const endDrag = () => {
    drag.current = null;
    release();
  };

  // A wheel over an unfocused knob scrolls the page; only a focused knob takes the wheel, and it
  // must cancel the scroll, which React's passive onWheel can't do.
  const onWheel = useEffectEvent((event: WheelEvent) => {
    if (disabled || event.deltaY === 0 || document.activeElement !== slider.current) {
      return;
    }
    event.preventDefault();
    change(clampToRange(value + (event.deltaY < 0 ? step : -step), range));
  });

  useEffect(() => {
    const element = slider.current;
    if (element === null) {
      return;
    }
    const listener = (event: WheelEvent) => {
      onWheel(event);
    };
    element.addEventListener("wheel", listener, { passive: false });
    return () => {
      element.removeEventListener("wheel", listener);
    };
  }, []);

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (start === null) {
      return;
    }
    const delta = event.clientX - start.x + (start.y - event.clientY);
    change(dragValue(start.value, delta, event.shiftKey, range));
  };

  return (
    <div className={cn("inline-flex flex-col items-center gap-1", className)}>
      <div
        ref={slider}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={format(value)}
        aria-disabled={disabled}
        style={{ width: size, height: size }}
        className="relative cursor-ns-resize touch-none rounded-full after:absolute after:-inset-2 after:content-[''] aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
        onKeyDown={(event) => {
          if (!isKnobKey(event.key)) {
            return;
          }
          event.preventDefault();
          change(keyValue(event.key, value, range));
        }}
        onPointerDown={(event) => {
          if (disabled) {
            return;
          }
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY, value };
        }}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => {
          change(clampToRange(defaultValue, range));
        }}
      >
        <svg viewBox={`0 0 ${size} ${size}`} className="size-full" aria-hidden>
          <path
            d={arcPath(center, center, radius, 1)}
            fill="none"
            strokeWidth={STROKE_WIDTH}
            strokeLinecap="round"
            className="stroke-control"
          />
          <path
            d={arcPath(center, center, radius, fraction)}
            fill="none"
            strokeWidth={STROKE_WIDTH}
            strokeLinecap="round"
            className="stroke-ink"
          />
          <line
            x1={center}
            y1={center}
            x2={px}
            y2={py}
            strokeWidth={2}
            strokeLinecap="round"
            className="stroke-ink"
          />
        </svg>
      </div>
      <span className="type-data text-ink-soft" aria-hidden>
        {format(value)}
      </span>
    </div>
  );
}

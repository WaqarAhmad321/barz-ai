import { cn } from "@/shared/lib/utils";

// A plain range input: the shared slider would split off its own chunk and put the sign-in route
// over its size budget.
export function RangeControl({
  label,
  min,
  max,
  step,
  value,
  onChange,
  onCommit,
  className,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  className?: string;
}) {
  return (
    <input
      type="range"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={value}
      className={cn("h-5 w-full cursor-pointer accent-ink", className)}
      onChange={(event) => {
        onChange(event.target.valueAsNumber);
      }}
      onPointerUp={(event) => {
        onCommit?.(event.currentTarget.valueAsNumber);
      }}
      // The arrow keys turn this control here, not the chosen region.
      onKeyDown={(event) => {
        if (event.key.startsWith("Arrow")) event.stopPropagation();
      }}
      onKeyUp={(event) => {
        onCommit?.(event.currentTarget.valueAsNumber);
      }}
    />
  );
}

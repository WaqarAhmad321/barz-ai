import { useRef } from "react";
import { cn } from "@/shared/lib/utils";
import { Checkbox } from "./checkbox";

export type AbSide = "a" | "b";

export interface AbToggleProps {
  readonly value: AbSide;
  readonly onValueChange: (side: AbSide) => void;
  readonly label?: string;
  readonly labels?: Readonly<Record<AbSide, string>>;
  readonly matchLoudness?: {
    readonly checked: boolean;
    readonly onCheckedChange: (checked: boolean) => void;
  };
  readonly size?: "default" | "large";
  readonly offsetText?: string | null;
  readonly className?: string;
}

const SIDES: readonly AbSide[] = ["a", "b"];
const DEFAULT_LABELS: Record<AbSide, string> = { a: "Before", b: "After" };

export function AbToggle({
  value,
  onValueChange,
  label = "Compare before and after",
  labels = DEFAULT_LABELS,
  matchLoudness,
  size = "default",
  offsetText = null,
  className,
}: AbToggleProps) {
  const buttons = useRef<Record<AbSide, HTMLButtonElement | null>>({ a: null, b: null });

  const select = (side: AbSide) => {
    onValueChange(side);
    buttons.current[side]?.focus();
  };

  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2", className)}>
      <div
        role="radiogroup"
        aria-label={label}
        className={cn(
          "inline-flex items-center rounded-full border border-control bg-surface p-0.5",
          size === "large" ? "h-14" : "h-9",
        )}
      >
        {SIDES.map((side) => (
          <button
            key={side}
            ref={(element) => {
              buttons.current[side] = element;
            }}
            type="button"
            role="radio"
            aria-checked={value === side}
            tabIndex={value === side ? 0 : -1}
            onClick={() => {
              select(side);
            }}
            onKeyDown={(event) => {
              if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
                event.preventDefault();
                select(value === "a" ? "b" : "a");
              }
            }}
            className={cn(
              "min-w-20 rounded-full text-ink-soft transition-colors duration-micro",
              size === "large" ? "h-[50px] px-6 type-heading" : "h-8 px-4 type-ui",
              value === side ? "bg-ink text-page" : "hover:text-ink",
            )}
          >
            {labels[side]}
          </button>
        ))}
      </div>
      {matchLoudness !== undefined && (
        <label className="flex min-h-11 items-center gap-2 type-ui text-ink">
          <Checkbox
            checked={matchLoudness.checked}
            onCheckedChange={(checked) => {
              matchLoudness.onCheckedChange(checked === true);
            }}
          />
          Match loudness
        </label>
      )}
      {offsetText !== null && <span className="type-data text-ink-soft">{offsetText}</span>}
    </div>
  );
}

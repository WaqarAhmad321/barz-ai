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
        className="inline-flex h-9 items-center rounded-full border border-control bg-surface p-0.5"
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
              "h-8 min-w-20 rounded-full px-4 type-ui text-ink-soft transition-colors duration-micro",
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

import { Repeat } from "lucide-react";
import { Switch } from "@/shared/ui/switch";
import { Toggle } from "@/shared/ui/toggle";
import {
  clampRange,
  lastFrom,
  PRE_ROLL_BARS,
  type PunchRange,
  type RangeLimits,
} from "../lib/punch";
import { MODULE_LABEL_CLASS, MODULE_SELECT_CLASS, ProModule } from "./pro-module";

function BarSelect({
  label,
  value,
  first,
  last,
  disabled,
  onPick,
}: {
  label: string;
  value: number;
  first: number;
  last: number;
  disabled: boolean;
  onPick: (bar: number) => void;
}) {
  return (
    <label className="flex items-center gap-1.5">
      <span className={MODULE_LABEL_CLASS}>{label}</span>
      <select
        className={MODULE_SELECT_CLASS}
        value={value}
        disabled={disabled}
        onChange={(event) => {
          onPick(Number(event.target.value));
        }}
      >
        {Array.from({ length: last - first + 1 }, (_, index) => first + index).map((bar) => (
          <option key={bar} value={bar}>
            {bar}
          </option>
        ))}
      </select>
    </label>
  );
}

// Punch in and out: which bars to record, and how much of the beat leads into them.
export function PunchControls({
  on,
  onToggle,
  range,
  onRange,
  preRoll,
  onPreRoll,
  loop,
  onLoop,
  limits,
  available,
  disabled,
}: {
  on: boolean;
  onToggle: (on: boolean) => void;
  range: PunchRange;
  onRange: (range: PunchRange) => void;
  preRoll: number;
  onPreRoll: (bars: number) => void;
  loop: boolean;
  onLoop: (on: boolean) => void;
  limits: RangeLimits;
  // Punching needs the beat's bar grid.
  available: boolean;
  disabled: boolean;
}) {
  const locked = disabled || !available;
  return (
    <ProModule
      title="Punch in and out"
      action={
        <Switch
          aria-label="Punch in and out"
          checked={on}
          disabled={locked}
          onCheckedChange={onToggle}
        />
      }
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <BarSelect
          label="From bar"
          value={range.from}
          first={1}
          last={lastFrom(limits)}
          disabled={locked}
          onPick={(from) => {
            onRange(clampRange({ from, to: range.to }, limits));
          }}
        />
        <BarSelect
          label="to bar"
          value={range.to}
          first={range.from + limits.fewest - 1}
          last={limits.measures}
          disabled={locked}
          onPick={(to) => {
            onRange({ from: range.from, to });
          }}
        />
        <label className="flex items-center gap-1.5">
          <span className={MODULE_LABEL_CLASS}>Pre-roll</span>
          <select
            className={MODULE_SELECT_CLASS}
            value={preRoll}
            disabled={locked}
            onChange={(event) => {
              onPreRoll(Number(event.target.value));
            }}
          >
            {PRE_ROLL_BARS.map((bars) => (
              <option key={bars} value={bars}>
                {bars === 0 ? "None" : bars === 1 ? "1 bar" : `${String(bars)} bars`}
              </option>
            ))}
          </select>
        </label>
        <Toggle
          className="h-9 gap-1.5 rounded-xs border-control bg-page px-2 text-ink-soft data-[state=on]:border-ink-soft data-[state=on]:bg-raised data-[state=on]:text-ink sm:h-7"
          pressed={on && loop}
          disabled={locked || !on}
          aria-label="Loop recording"
          onPressedChange={onLoop}
        >
          <Repeat aria-hidden className="size-3.5" />
          <span className="type-data">Loop</span>
        </Toggle>
      </div>
      <p className="type-data text-ink-soft">
        {!available
          ? "Needs a beat with its bars found."
          : on && loop
            ? "Repeats these bars; each pass is its own take."
            : on
              ? limits.fewest === 1
                ? "Records only these bars and stops by itself."
                : `Records only these bars (${String(limits.fewest)} or more), then stops.`
              : "Off: a take runs until you stop it."}
      </p>
    </ProModule>
  );
}

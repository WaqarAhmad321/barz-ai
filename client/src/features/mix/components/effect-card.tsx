import {
  Eraser,
  Flame,
  Gauge,
  Lock,
  RotateCcw,
  SlidersHorizontal,
  Waves,
  type LucideIcon,
} from "lucide-react";
import { useId, type ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { Knob } from "@/shared/ui/knob";
import { Switch } from "@/shared/ui/switch";
import { formatParam, type ParamSource } from "../lib/rack-state";
import type { EffectFamily, ParamSpec } from "../lib/stage-registry";

interface FamilyStyle {
  readonly name: string;
  readonly Icon: LucideIcon;
  readonly edge: string;
  readonly text: string;
}

const FAMILY_STYLES: Record<EffectFamily, FamilyStyle> = {
  repair: { name: "Clean-up", Icon: Eraser, edge: "border-t-fx-repair", text: "text-fx-repair" },
  eq: { name: "EQ", Icon: SlidersHorizontal, edge: "border-t-fx-eq", text: "text-fx-eq" },
  dynamics: {
    name: "Dynamics",
    Icon: Gauge,
    edge: "border-t-fx-dynamics",
    text: "text-fx-dynamics",
  },
  character: {
    name: "Character",
    Icon: Flame,
    edge: "border-t-fx-character",
    text: "text-fx-character",
  },
  space: { name: "Space", Icon: Waves, edge: "border-t-fx-space", text: "text-fx-space" },
};

export type CardToggle =
  | { readonly kind: "switch"; readonly on: boolean; readonly onChange: (on: boolean) => void }
  | { readonly kind: "locked" }
  | { readonly kind: "none" };

export function FamilyLegend() {
  return (
    <ul aria-label="Effect families" className="flex flex-wrap gap-x-3 gap-y-1">
      {Object.values(FAMILY_STYLES).map(({ name, Icon, text }) => (
        <li key={name} className="flex items-center gap-1 type-label">
          <Icon aria-hidden className={cn("size-4", text)} />
          {name}
        </li>
      ))}
    </ul>
  );
}

export function EffectCard({
  title,
  description,
  family,
  step,
  toggle,
  onReset,
  note,
  actions,
  children,
}: {
  readonly title: string;
  readonly description: string;
  readonly family: EffectFamily;
  readonly step?: number;
  readonly toggle: CardToggle;
  readonly onReset?: () => void;
  readonly note?: string;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}) {
  const titleId = useId();
  const style = FAMILY_STYLES[family];
  const on = toggle.kind !== "switch" || toggle.on;
  return (
    <section
      aria-labelledby={titleId}
      data-state={on ? "on" : "bypassed"}
      className={cn(
        "flex h-full flex-col overflow-hidden rounded-md border border-t-4 border-line bg-surface",
        style.edge,
      )}
    >
      <header className="flex items-start gap-3 bg-raised px-3 py-2.5">
        <style.Icon aria-hidden className={cn("mt-0.5 size-5 shrink-0", style.text)} />
        <div className="grid min-w-0 flex-1 gap-0.5">
          <div className="flex flex-wrap items-baseline gap-x-2">
            {step !== undefined && (
              <span className="type-data text-ink-faint" aria-hidden>
                {String(step).padStart(2, "0")}
              </span>
            )}
            <h3 id={titleId} className="type-heading text-ink">
              {title}
            </h3>
            <span className="type-label">{style.name}</span>
          </div>
          <p className="type-label">{description}</p>
          {note !== undefined && <p className="type-label text-warning">{note}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          {onReset !== undefined && (
            <Button variant="ghost" size="dense" aria-label={`Reset ${title}`} onClick={onReset}>
              <RotateCcw aria-hidden />
              Reset
            </Button>
          )}
          {toggle.kind === "switch" && (
            <>
              <span className={cn("type-label", !toggle.on && "text-ink-faint")} aria-hidden>
                {toggle.on ? "On" : "Bypassed"}
              </span>
              <Switch
                aria-label={`${title} on`}
                checked={toggle.on}
                onCheckedChange={toggle.onChange}
              />
            </>
          )}
          {toggle.kind === "locked" && (
            <span
              className="flex items-center gap-1 type-label"
              title="This stage can't be bypassed"
            >
              <Lock aria-hidden className="size-4" />
              Always on
            </span>
          )}
        </div>
      </header>
      <div
        className={cn(
          "grid flex-1 content-start gap-3 p-3 transition-opacity duration-state ease-standard",
          !on && "opacity-45",
        )}
      >
        {children}
      </div>
    </section>
  );
}

const SOURCE_TEXT: Record<Exclude<ParamSource, null>, { mark: string; title: string }> = {
  auto: { mark: "A", title: "Set by auto" },
  macro: { mark: "M", title: "Set by a macro" },
  override: { mark: "Override", title: "Your value: it wins over the preset, macros and auto" },
};

export function SourceMarker({
  source,
  macro,
}: {
  readonly source: ParamSource;
  readonly macro?: string;
}) {
  if (source === null) return null;
  const { mark, title } = SOURCE_TEXT[source];
  const full = source === "macro" && macro !== undefined ? `Set by the ${macro} macro` : title;
  return (
    <span
      title={full}
      className={cn(
        "rounded-xs px-1 type-data leading-4",
        source === "override" ? "bg-ink text-page" : "bg-raised text-ink-soft",
      )}
    >
      <span aria-hidden>{mark}</span>
      <span className="sr-only">{full}</span>
    </span>
  );
}

// Knob steps add in binary floating point (−13.2 + 5 = −8.200000000000001); edits are saved as
// the decimal the knob shows.
const VALUE_DECIMALS = 4;

// A knob with its visible name, where its value came from, and a reset when the artist set it.
// Double-click or Backspace on the knob also resets an override.
export function ParamKnob({
  spec,
  name,
  value,
  source,
  macro,
  onChange,
  onReset,
  disabled = false,
}: {
  readonly spec: ParamSpec;
  readonly name: string;
  readonly value: number | null;
  readonly source: ParamSource;
  readonly macro?: string;
  readonly onChange: (value: number) => void;
  readonly onReset?: () => void;
  readonly disabled?: boolean;
}) {
  const shown = value ?? spec.offAt ?? spec.min;
  const reset = source === "override" ? onReset : undefined;
  return (
    // The wrapper only catches the knob's own double-click and Backspace to reset it.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      className="grid min-w-16 justify-items-center gap-1 text-center"
      onDoubleClick={reset}
      onKeyDown={(event) => {
        if (event.key === "Backspace" && reset !== undefined) {
          event.preventDefault();
          reset();
        }
      }}
    >
      <span className="flex min-h-5 items-center gap-1 type-label">
        {spec.label}
        <SourceMarker source={source} {...(macro === undefined ? {} : { macro })} />
      </span>
      <Knob
        label={name}
        value={shown}
        min={spec.min}
        max={spec.max}
        step={spec.step}
        defaultValue={shown}
        disabled={disabled}
        format={(next) => (value === null ? "Off" : formatParam(spec, next))}
        onValueChange={(next) => {
          onChange(Number(next.toFixed(VALUE_DECIMALS)));
        }}
      />
      {reset !== undefined && (
        <Button variant="ghost" size="icon-dense" aria-label={`Reset ${name}`} onClick={reset}>
          <RotateCcw aria-hidden />
        </Button>
      )}
    </div>
  );
}

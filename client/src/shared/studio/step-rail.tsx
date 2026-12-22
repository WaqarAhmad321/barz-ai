import { Check, ChevronDown } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "@/shared/lib/utils";
import { Sheet, SheetContent, SheetTitle } from "@/shared/ui/sheet";
import {
  STUDIO_STEPS,
  studioPath,
  type StepState,
  type StepStatuses,
  type StudioStep,
  type StudioStepId,
} from "./studio-steps";

export interface StepRailProps {
  readonly songId: string;
  readonly current: StudioStepId | null;
  // Null while the song loads or failed: the steps still navigate, without dots or lines.
  readonly statuses: StepStatuses | null;
  readonly next?: ReactNode;
  // Idea is the brief; without a handler it goes to Write.
  readonly onIdea?: (() => void) | undefined;
}

const STATE_WORDS: Record<StepState, string> = {
  done: "done",
  partial: "started",
  working: "working",
  optional: "optional",
  todo: "not started",
};

function StepDot({ state }: { state: StepState | null }) {
  return (
    <span
      aria-hidden
      data-state={state ?? "unknown"}
      className={cn(
        "grid size-4 shrink-0 place-items-center rounded-full border-[1.5px] border-control text-page",
        state === "done" && "border-ink bg-ink",
        state === "partial" &&
          "border-ink bg-[linear-gradient(90deg,var(--ink)_50%,transparent_50%)]",
        state === "optional" && "border-dashed",
        state === "working" &&
          "animate-spin border-ink border-t-transparent motion-reduce:animate-none",
      )}
    >
      {state === "done" && <Check className="size-2.5" strokeWidth={3.2} />}
    </span>
  );
}

function StepBody({
  step,
  statuses,
  lineShown,
}: {
  step: StudioStep;
  statuses: StepStatuses | null;
  lineShown: "wide" | "always";
}) {
  const status = statuses?.[step.id] ?? null;
  return (
    <>
      <StepDot state={status?.state ?? null} />
      <span className="flex min-w-0 flex-col text-left">
        <span className="flex items-baseline gap-1.5 type-ui leading-tight">
          {step.label}
          {step.key !== null && (
            <span aria-hidden className="type-data text-[11px] text-ink-faint">
              {step.key}
            </span>
          )}
        </span>
        {status !== null && (
          // Named by its content: the state words are for screen readers, the line shows from
          // 1240px and is read at every width.
          <span
            className={cn(
              "max-w-44 truncate type-data text-xs whitespace-nowrap text-ink-faint",
              lineShown === "always"
                ? "block"
                : "sr-only min-[1240px]:not-sr-only min-[1240px]:block",
            )}
          >
            <span className="sr-only">, {STATE_WORDS[status.state]}: </span>
            {status.line}
          </span>
        )}
      </span>
    </>
  );
}

const stepClass = (isCurrent: boolean) =>
  cn(
    "flex min-h-11 shrink-0 items-center gap-2 rounded-sm py-1 pr-2.5 pl-2 text-ink-soft transition-colors duration-micro hover:bg-raised hover:text-ink sm:min-h-10",
    isCurrent && "bg-surface font-semibold text-ink shadow-[inset_0_0_0_1px_var(--line)]",
  );

function StepItem({
  step,
  songId,
  current,
  statuses,
  onIdea,
  onPick,
  lineShown = "wide",
}: {
  step: StudioStep;
  songId: string;
  current: StudioStepId | null;
  statuses: StepStatuses | null;
  onIdea: (() => void) | undefined;
  onPick?: () => void;
  lineShown?: "wide" | "always";
}) {
  const isCurrent = current === step.id;
  if (step.segment === null && onIdea !== undefined) {
    return (
      <button type="button" className={stepClass(false)} onClick={onIdea}>
        <StepBody step={step} statuses={statuses} lineShown={lineShown} />
      </button>
    );
  }
  return (
    <Link
      to={studioPath(songId, step.segment ?? "write")}
      aria-current={isCurrent ? "step" : undefined}
      className={stepClass(isCurrent)}
      onClick={onPick}
    >
      <StepBody step={step} statuses={statuses} lineShown={lineShown} />
    </Link>
  );
}

function Segments({
  current,
  statuses,
}: {
  current: StudioStepId | null;
  statuses: StepStatuses | null;
}) {
  return (
    <span aria-hidden className="grid grid-cols-7 gap-1">
      {STUDIO_STEPS.map((step) => {
        const state = statuses?.[step.id].state;
        return (
          <span
            key={step.id}
            data-state={state ?? "unknown"}
            className={cn(
              "relative h-1 overflow-hidden rounded-full bg-line",
              step.id === current && "ring-[1.5px] ring-ink-faint",
            )}
          >
            <span
              className={cn(
                "absolute inset-y-0 left-0 bg-ink",
                state === "done" && "w-full",
                (state === "partial" || state === "working") && "w-1/2",
                state !== "done" && state !== "partial" && state !== "working" && "w-0",
              )}
            />
          </span>
        );
      })}
    </span>
  );
}

function CompactRail({ songId, current, statuses, onIdea }: Omit<StepRailProps, "next">) {
  const [open, setOpen] = useState(false);
  const index = Math.max(
    0,
    STUDIO_STEPS.findIndex((step) => step.id === (current ?? "write")),
  );
  const step = STUDIO_STEPS[index] ?? STUDIO_STEPS[1];
  const status = step === undefined ? null : (statuses?.[step.id] ?? null);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className="grid min-h-11 min-w-0 flex-1 gap-1.5 py-1.5 text-left min-[900px]:hidden"
        onClick={() => {
          setOpen(true);
        }}
      >
        <span className="flex min-w-0 items-center gap-1.5 type-label whitespace-nowrap text-ink-soft">
          <span className="type-data">
            {String(index + 1)}/{String(STUDIO_STEPS.length)}
          </span>
          <b className="font-semibold text-ink">{step?.label}</b>
          {status !== null && <span className="truncate">· {status.line}</span>}
          <ChevronDown className="size-3.5 shrink-0" aria-hidden />
          <span className="sr-only">, show all steps</span>
        </span>
        <Segments current={current} statuses={statuses} />
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="gap-2">
          <SheetTitle>Song steps</SheetTitle>
          <ul className="flex flex-col gap-1">
            {STUDIO_STEPS.map((item) => (
              <li key={item.id} className="[&>*]:w-full">
                <StepItem
                  step={item}
                  songId={songId}
                  current={current}
                  statuses={statuses}
                  onIdea={
                    onIdea === undefined
                      ? undefined
                      : () => {
                          setOpen(false);
                          onIdea();
                        }
                  }
                  onPick={() => {
                    setOpen(false);
                  }}
                  lineShown="always"
                />
              </li>
            ))}
          </ul>
        </SheetContent>
      </Sheet>
    </>
  );
}

// app-ui.md → Studio v2 → Progress rail: the steps are the navigation, the dots are the song.
export function StepRail({ songId, current, statuses, next, onIdea }: StepRailProps) {
  return (
    <div className="flex h-[58px] shrink-0 items-center gap-3 border-b border-line bg-page pr-3 pl-4 min-[900px]:h-[52px] min-[900px]:gap-4 min-[900px]:pr-5 min-[900px]:pl-3">
      <nav aria-label="Song" className="flex min-w-0 flex-1 items-center">
        <ol className="hidden min-w-0 flex-1 items-center overflow-x-auto min-[900px]:flex">
          {STUDIO_STEPS.map((step, index) => {
            const before = STUDIO_STEPS[index - 1];
            const joined = before !== undefined && statuses?.[before.id].state === "done";
            return (
              <Fragment key={step.id}>
                {index > 0 && (
                  <li
                    aria-hidden
                    className={cn(
                      "h-[1.5px] max-w-8 min-w-1.5 flex-[1_1_10px] rounded-full",
                      joined ? "bg-ink-faint" : "bg-line",
                    )}
                  />
                )}
                <li className="flex">
                  <StepItem
                    step={step}
                    songId={songId}
                    current={current}
                    statuses={statuses}
                    onIdea={onIdea}
                  />
                </li>
              </Fragment>
            );
          })}
        </ol>
        <CompactRail songId={songId} current={current} statuses={statuses} onIdea={onIdea} />
      </nav>
      {next}
    </div>
  );
}

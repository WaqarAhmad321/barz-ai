import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import {
  STEP_LABELS,
  WRITER_STEPS,
  stepDetail,
  stepStatus,
  type StepStatus,
  type WriterRunState,
} from "../lib/writer-run";

const STATUS_WORDS: Record<StepStatus, string> = {
  waiting: "waiting",
  active: "in progress",
  complete: "done",
  skipped: "skipped",
};

function Marker({ status }: { status: StepStatus }) {
  return (
    <span
      aria-hidden
      className={cn(
        "size-2.5 shrink-0 rounded-full border border-ink-faint transition-colors duration-300 motion-reduce:transition-none",
        status === "complete" && "border-ink bg-ink",
        status === "active" && "border-ink bg-ink motion-safe:animate-pulse",
        status === "skipped" && "border-line bg-raised",
      )}
    />
  );
}

// The stages of a streamed verse, hook or chorus. A stage the loop skipped shows as skipped once
// it is over, so a fallback run reads as planning, then done.
export function WriterProgress({
  state,
  label,
  onStop,
}: {
  state: WriterRunState;
  label: string;
  onStop: () => void;
}) {
  const running = state.phase === "running";
  return (
    <section
      aria-label={`${label} progress`}
      className="grid gap-3 rounded-md border border-line bg-surface p-3"
    >
      <p className="type-ui text-ink">{running ? `Writing your ${label.toLowerCase()}` : label}</p>
      <ol className="grid gap-2">
        {WRITER_STEPS.map((step) => {
          const status = stepStatus(state, step);
          const detail = stepDetail(state, step);
          return (
            <li
              key={step}
              data-status={status}
              className={cn(
                "flex items-center gap-2 type-body",
                status === "waiting" || status === "skipped" ? "text-ink-faint" : "text-ink",
              )}
            >
              <Marker status={status} />
              <span>
                {STEP_LABELS[step]}
                {detail === "" ? "" : ` ${detail}`}
              </span>
              <span className="sr-only">, {STATUS_WORDS[status]}</span>
            </li>
          );
        })}
      </ol>
      <p role="status" className="sr-only">
        {state.phase === "done" ? "Done" : ""}
      </p>
      {running && (
        <Button variant="ghost" size="dense" className="justify-self-start" onClick={onStop}>
          Stop
        </Button>
      )}
    </section>
  );
}

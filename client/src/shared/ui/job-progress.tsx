import { CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { formatDuration } from "@/shared/audio/musical-time";
import { cn } from "@/shared/lib/utils";
import { Button } from "./button";

export type JobProgressStatus = "running" | "done" | "failed";

export interface JobStep {
  readonly id: string;
  readonly label: string;
}

export interface JobProgressProps {
  readonly steps: readonly JobStep[];
  readonly currentStepId: string;
  readonly status: JobProgressStatus;
  readonly fraction?: number | null;
  readonly detail?: string | null;
  readonly onRetry?: () => void;
  readonly startedAt?: number | null;
  readonly className?: string;
}

const ELAPSED_VISIBLE_AFTER_MS = 10_000;
const TICK_MS = 1000;
const MS_PER_SECOND = 1000;

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) {
      return;
    }
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [active]);
  return now;
}

export function JobProgress({
  steps,
  currentStepId,
  status,
  fraction = null,
  detail = null,
  onRetry,
  startedAt = null,
  className,
}: JobProgressProps) {
  const now = useNow(status === "running" && startedAt !== null);
  const currentIndex = Math.max(
    0,
    steps.findIndex((step) => step.id === currentStepId),
  );
  const current = steps[currentIndex];
  const elapsedMs = startedAt === null ? 0 : now - startedAt;
  const announcement =
    status === "done"
      ? "Done."
      : status === "failed"
        ? `${current?.label ?? "This step"} failed.`
        : "";

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 type-ui">
        {steps.map((step, index) => {
          const isCurrent = index === currentIndex;
          const failed = isCurrent && status === "failed";
          const finished = index < currentIndex || (isCurrent && status === "done");
          return (
            <li
              key={step.id}
              aria-current={isCurrent ? "step" : undefined}
              className={cn(
                "flex items-center gap-1.5",
                finished && "text-ink-soft",
                isCurrent && "text-ink",
                !finished && !isCurrent && "text-ink-faint",
                failed && "text-danger",
              )}
            >
              {index > 0 && (
                <span aria-hidden className="text-ink-faint">
                  ·
                </span>
              )}
              {failed && <CircleAlert className="size-4" strokeWidth={1.75} aria-hidden />}
              {finished && (
                <CircleCheck className="size-4 text-success" strokeWidth={1.75} aria-hidden />
              )}
              {isCurrent && status === "running" && (
                <LoaderCircle className="size-4 animate-spin" strokeWidth={1.75} aria-hidden />
              )}
              <span>{step.label}</span>
              {finished && <span className="sr-only">(done)</span>}
            </li>
          );
        })}
      </ol>

      {status === "running" && (
        <div className="relative h-1 overflow-hidden rounded-full bg-raised" aria-hidden>
          {fraction === null ? (
            // Without a fraction the whole bar pulses: a part-filled bar would read as a percentage.
            <div className="absolute inset-0 animate-pulse rounded-full bg-ink-faint motion-reduce:animate-none" />
          ) : (
            <div
              className="absolute inset-0 origin-left rounded-full bg-ink transition-transform duration-state"
              style={{ transform: `scaleX(${Math.min(1, Math.max(0, fraction))})` }}
            />
          )}
        </div>
      )}

      {status === "running" && elapsedMs >= ELAPSED_VISIBLE_AFTER_MS && (
        <p className="type-data text-ink-soft">
          {formatDuration(elapsedMs / MS_PER_SECOND)} so far
        </p>
      )}

      {status === "failed" && (
        <div className="flex flex-wrap items-center gap-3">
          {detail !== null && <p className="type-body text-ink-soft">{detail}</p>}
          {onRetry !== undefined && (
            <Button variant="secondary" size="dense" onClick={onRetry}>
              Try again
            </Button>
          )}
        </div>
      )}

      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
    </div>
  );
}

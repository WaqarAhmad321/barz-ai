import type { StemSplit } from "@barz/shared";
import { JobProgress } from "@/shared/ui/job-progress";
import { SPLIT_STAGES, splitStage } from "../lib/stems";

// A split as it runs: where it is, how long it has taken; no percentage, because Demucs
// reports none and a guessed one would lie.
export function SplitProgress({ split }: { split: StemSplit }) {
  return (
    <section
      aria-label={`Splitting ${split.title}`}
      className="flex flex-col gap-3 rounded-md border border-line bg-page p-4"
      data-testid="split-progress"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="type-heading text-ink">{split.title}</h2>
        <span className="type-data text-ink-faint">Splitting</span>
      </div>
      <JobProgress
        steps={SPLIT_STAGES}
        currentStepId={splitStage(split)}
        status="running"
        startedAt={Date.parse(split.created_at)}
      />
      <p className="type-label text-ink-faint">
        A full song takes a few minutes. Keep writing or recording meanwhile and come back here to
        hear it.
      </p>
    </section>
  );
}

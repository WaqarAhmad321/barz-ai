import type { TakeAnalysisState } from "@barz/shared";
import { AudioLines } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";

type SettledStatus = Exclude<TakeAnalysisState["status"], "queued" | "running">;

const DETAIL: Record<Exclude<SettledStatus, "none">, string> = {
  failed:
    "Something went wrong while listening to it. Your recording is safe. Run the analysis again, and if it keeps failing, record or upload the take again.",
  cancelled: "The analysis was stopped before it finished. Your recording is safe. Run it again.",
  ready:
    "The analysis finished but there's nothing to show for it. Your recording is safe. Run it again to get your delivery map.",
};

// What the page says when a finished, failed or missing analysis leaves nothing to draw.
export function NoAnalysis({
  status,
  pending,
  onAnalyse,
}: {
  readonly status: SettledStatus;
  readonly pending: boolean;
  readonly onAnalyse: () => void;
}) {
  if (status === "none") {
    return (
      <EmptyState
        icon={AudioLines}
        title="This take hasn't been analysed yet"
        description="Analyse it to see how every bar sits on the beat, where you breathe and how clean the recording is."
        action={
          <Button disabled={pending} onClick={onAnalyse}>
            Analyse this take
          </Button>
        }
      />
    );
  }
  return (
    <ErrorState
      title="Couldn't analyse this take"
      detail={DETAIL[status]}
      retryLabel="Analyse again"
      retrying={pending}
      onRetry={onAnalyse}
    />
  );
}

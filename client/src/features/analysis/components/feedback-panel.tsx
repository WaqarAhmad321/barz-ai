import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import type { FeedbackState, TakeAnalysis } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { notifyError } from "@/shared/ui/notify";
import { analysisKeys, feedbackQuery, requestFeedback } from "../api/analysis-api";
import { barTitle } from "../lib/delivery";

type Failure = NonNullable<FeedbackState["failure"]>;

function failureText(failure: Failure): string {
  switch (failure.code) {
    case "ai_budget_exceeded":
      return "Today's AI budget is used up, so feedback can't be written now. It resets at midnight UTC.";
    case "ai_paused":
      return "AI is paused for this month across the app. The numbers above still work.";
    case "ai_refused":
      return "The AI declined to write feedback on this take.";
    case "ai_invalid_output":
      return "The feedback came back malformed. Try again.";
    case "ai_unavailable":
      return "The AI isn't available right now. Try again in a minute.";
  }
}

export function FeedbackPanel({
  takeId,
  analysis,
  onSelectBar,
}: {
  readonly takeId: string;
  readonly analysis: TakeAnalysis;
  readonly onSelectBar: (index: number) => void;
}) {
  const queryClient = useQueryClient();
  const state = useQuery(feedbackQuery(takeId));
  const ask = useMutation({
    mutationFn: () => requestFeedback(takeId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: analysisKeys.feedback(takeId) }),
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });
  const current = state.data;
  const writing = current?.status === "queued" || current?.status === "running";
  const feedback = current?.feedback ?? null;

  return (
    <section aria-label="Feedback" className="grid gap-3 rounded-lg border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="type-title">Feedback</h2>
        <Button
          variant={feedback === null ? "primary" : "secondary"}
          disabled={writing || ask.isPending || current === undefined}
          onClick={() => {
            ask.mutate();
          }}
        >
          <Sparkles aria-hidden />
          {feedback === null ? "Get feedback" : "Regenerate"}
        </Button>
      </div>
      {feedback === null && !writing && current?.status !== "failed" && (
        <p className="type-body text-ink-soft">
          The AI reads the numbers above and suggests what to work on. It uses your daily AI budget.
        </p>
      )}
      {writing && (
        <p role="status" className="type-body text-ink-soft">
          Writing feedback…
        </p>
      )}
      {current?.status === "failed" && current.failure !== null && (
        <p role="alert" className="type-body text-danger">
          {failureText(current.failure)}
        </p>
      )}
      {feedback !== null && (
        <div className={cn("grid gap-3", writing && "opacity-60")}>
          <p className="type-body text-ink">{feedback.summary}</p>
          {feedback.strengths.length > 0 && (
            <div className="grid gap-1">
              <h3 className="type-label text-ink">What works</h3>
              <ul className="list-disc pl-5 type-body text-ink-soft">
                {feedback.strengths.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}
          {feedback.items.length > 0 && (
            <div className="grid gap-1">
              <h3 className="type-label text-ink">Bars to work on</h3>
              <ul className="grid gap-2">
                {feedback.items.map((item) => {
                  const index = analysis.bars.findIndex(
                    (bar) => bar.ref === item.bar_ref && bar.occurrence === item.occurrence,
                  );
                  const bar = analysis.bars[index];
                  return (
                    <li key={`${item.bar_ref}:${String(item.occurrence)}:${item.text}`}>
                      <button
                        type="button"
                        className="grid w-full gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-surface"
                        disabled={bar === undefined}
                        onClick={() => {
                          onSelectBar(index);
                        }}
                      >
                        <span className="type-label text-ink">
                          {bar === undefined ? "Bar" : barTitle(bar, index)}
                          {item.severity === "focus" ? " · focus" : ""}
                        </span>
                        <span className="type-body text-ink-soft">{item.text}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {feedback.drills.length > 0 && (
            <div className="grid gap-1">
              <h3 className="type-label text-ink">Drills</h3>
              <ul className="list-disc pl-5 type-body text-ink-soft">
                {feedback.drills.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="type-data text-ink-faint">
            Guidance from the numbers above, not a judgement of your art.
          </p>
        </div>
      )}
    </section>
  );
}

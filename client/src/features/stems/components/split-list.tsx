import { CircleAlert, LoaderCircle } from "lucide-react";
import type { StemSplit, Take } from "@barz/shared";
import { formatDuration } from "@/shared/audio/musical-time";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { failureMessage, isWorking, sourceLabel } from "../lib/stems";
import { DeleteSplitButton } from "./delete-split-button";

const MS_PER_SECOND = 1000;

function StatusLine({ split }: { split: StemSplit }) {
  if (isWorking(split)) {
    return (
      <span className="flex items-center gap-1.5 type-data text-ink-soft">
        <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
        Splitting
      </span>
    );
  }
  if (split.status === "failed") {
    return (
      <span className="flex items-start gap-1.5 type-label text-danger">
        <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {failureMessage(split.failure_code)}
      </span>
    );
  }
  return (
    <span className="type-data text-ink-faint">
      4 stems · {formatDuration((split.duration_ms ?? 0) / MS_PER_SECOND)}
    </span>
  );
}

// Every split the artist has, newest first; a ready one opens in the player.
export function SplitList({
  splits,
  takes,
  openId,
  onOpen,
  onDeleted,
}: {
  splits: readonly StemSplit[];
  takes: readonly Take[];
  openId: string | null;
  onOpen: (split: StemSplit) => void;
  onDeleted: (split: StemSplit) => void;
}) {
  return (
    <section aria-labelledby="split-list-title" className="flex flex-col gap-2">
      <h2 id="split-list-title" className="type-title text-ink">
        Your splits
      </h2>
      <ul className="flex flex-col rounded-md border border-line bg-page">
        {splits.map((split) => {
          const open = split.id === openId;
          return (
            <li
              key={split.id}
              data-testid="split-row"
              className={cn(
                "flex flex-wrap items-center gap-3 border-b border-line px-3 py-2.5 last:border-b-0",
                open && "bg-raised",
              )}
            >
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate type-ui font-semibold text-ink">{split.title}</span>
                <span className="type-data text-ink-faint">{sourceLabel(split, takes)}</span>
                <StatusLine split={split} />
              </div>
              {split.status === "ready" && (
                <Button
                  variant={open ? "ghost" : "secondary"}
                  size="dense"
                  disabled={open}
                  aria-label={open ? `${split.title} is open` : `Open the stems of ${split.title}`}
                  onClick={() => {
                    onOpen(split);
                  }}
                >
                  {open ? "Open" : "Open stems"}
                </Button>
              )}
              <DeleteSplitButton
                split={split}
                look="icon"
                onDeleted={() => {
                  onDeleted(split);
                }}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

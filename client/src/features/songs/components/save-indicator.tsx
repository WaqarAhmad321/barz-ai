import { Check, CloudOff, LoaderCircle, TriangleAlert } from "lucide-react";
import { Button } from "@/shared/ui/button";
import type { SaveSnapshot } from "../lib/autosave";
import { useNow } from "../studio/use-now";

const MINUTE_MS = 60_000;

function relative(savedAt: Date | null, now: number): string {
  if (savedAt === null) {
    return "Saved";
  }
  const minutes = Math.floor((now - savedAt.getTime()) / MINUTE_MS);
  if (minutes < 1) {
    return "Saved just now";
  }
  if (minutes < 60) {
    return `Saved ${String(minutes)} min ago`;
  }
  return `Saved at ${savedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

export function SaveIndicator({
  snapshot,
  pending,
  onRetry,
}: {
  snapshot: SaveSnapshot;
  pending: boolean;
  onRetry: () => void;
}) {
  const now = useNow();
  const loud = snapshot.kind === "offline" || snapshot.kind === "error";
  return (
    <div
      className="flex items-center gap-2 type-label text-ink-soft"
      data-testid="save-indicator"
      data-state={snapshot.kind}
      data-pending={pending}
    >
      <span aria-live={loud ? "polite" : "off"} className="flex items-center gap-1.5">
        {snapshot.kind === "saved" && (
          <>
            <Check className="size-4 text-success" aria-hidden />
            {/* A phone's top bar keeps the tick; the words would push the title out. */}
            <span className="sr-only md:not-sr-only">{relative(snapshot.saved_at, now)}</span>
          </>
        )}
        {snapshot.kind === "unsaved" && "Unsaved changes"}
        {snapshot.kind === "saving" && (
          <>
            <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
            Saving…
          </>
        )}
        {snapshot.kind === "offline" && (
          <>
            <CloudOff className="size-4 text-warning" aria-hidden />
            <span>
              Offline <span className="hidden sm:inline">(changes kept on this device)</span>
            </span>
          </>
        )}
        {snapshot.kind === "error" && (
          <>
            <TriangleAlert className="size-4 text-danger" aria-hidden />
            <span title={snapshot.message ?? undefined}>Couldn't save</span>
          </>
        )}
      </span>
      {snapshot.kind === "error" && (
        <Button variant="link" size="dense" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

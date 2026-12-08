import { controlPatch, type Mix } from "@barz/shared";
import { Button } from "@/shared/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/shared/ui/sheet";

const GROUPS = [
  { group: "measured", title: "What we measured" },
  { group: "done", title: "What we did" },
  { group: "suggestion", title: "Try this" },
] as const;

export function FeedbackDrawer({
  open,
  mix,
  onClose,
  onApply,
  onRefresh,
  refreshing,
}: {
  readonly open: boolean;
  readonly mix: Mix;
  readonly onClose: () => void;
  readonly onApply: (patch: NonNullable<ReturnType<typeof controlPatch>>) => void;
  readonly onRefresh: () => void;
  readonly refreshing: boolean;
}) {
  const { feedback } = mix;
  const trackIds = mix.tracks.map((track) => track.id);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent className="overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Engineer notes</SheetTitle>
          <SheetDescription>
            {feedback.status === "generating"
              ? "Writing notes for the latest render…"
              : feedback.status === "none"
                ? "Notes appear after a full mix or a master."
                : feedback.ai_notes === "unavailable"
                  ? "AI notes are unavailable right now; the measurements below still hold."
                  : "From the latest full mix or master."}
          </SheetDescription>
        </SheetHeader>
        <div className="grid gap-4 px-4 pb-4">
          {GROUPS.map(({ group, title }) => {
            const items = feedback.items.filter((item) => item.group === group);
            if (items.length === 0) return null;
            return (
              <section key={group} aria-label={title} className="grid gap-2">
                <h3 className="type-label text-ink">{title}</h3>
                <ul className="grid gap-2">
                  {items.map((item, index) => {
                    const patch =
                      item.control === null
                        ? null
                        : controlPatch(item.control.path, item.control.value, trackIds);
                    return (
                      <li key={`${item.code}-${String(index)}`} className="grid gap-1 type-body">
                        <span className="text-ink">{item.text}</span>
                        {item.before !== null && item.after !== null && (
                          <span className="type-data text-ink-soft">
                            {item.before.toFixed(1)} → {item.after.toFixed(1)}
                          </span>
                        )}
                        {patch !== null && (
                          <Button
                            size="dense"
                            variant="secondary"
                            className="justify-self-start"
                            onClick={() => {
                              onApply(patch);
                            }}
                          >
                            Apply
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
          <Button variant="secondary" disabled={refreshing} onClick={onRefresh}>
            Refresh the notes
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

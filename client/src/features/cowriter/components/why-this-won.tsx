import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import type { Suggestion } from "@barz/shared";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { explainWin } from "../lib/why-won";

// How the loop reached the winner: its plan, each draft's score, the bars it fixed and the
// judge's notes on the bars that stayed weak.
export function WhyThisWon({ suggestion }: { suggestion: Suggestion }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const why = explainWin(suggestion);
  if (why === null) {
    return null;
  }
  return (
    <div className="grid gap-2 rounded-md border border-line p-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          setOpen(!open);
        }}
        className="flex min-h-9 items-center justify-between gap-2 type-ui text-ink"
      >
        Why this won
        <ChevronDown
          aria-hidden
          className={cn(
            "size-4 transition-transform motion-reduce:transition-none",
            open && "rotate-180",
          )}
        />
      </button>
      {open && (
        <div id={panelId} className="grid gap-4 type-body">
          {why.plan !== null && (
            <dl className="grid gap-2">
              {(
                [
                  ["Angle", why.plan.angle],
                  ["Turn", why.plan.turn],
                  ["Closing image", why.plan.closing_image],
                ] as const
              ).map(([term, value]) => (
                <div key={term}>
                  <dt className="type-label text-ink-soft">{term}</dt>
                  <dd className="text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {why.drafts.length > 0 && (
            <section aria-label="Draft scores" className="grid gap-1">
              <h3 className="type-label text-ink-soft">Scores</h3>
              <ul className="grid gap-1">
                {why.drafts.map((draft) => (
                  <li
                    key={draft.direction_index}
                    className="flex flex-wrap items-center justify-between gap-2 text-ink"
                  >
                    <span>{draft.label}</span>
                    <span className="flex items-center gap-1.5">
                      {draft.is_winner && <Badge variant="neutral">Winner</Badge>}
                      <span className="type-data text-ink-soft">
                        {String(draft.score_pct)} / 100
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {why.rewrites.length > 0 && (
            <section aria-label="Bars fixed" className="grid gap-2">
              <h3 className="type-label text-ink-soft">Bars fixed</h3>
              <ul className="grid gap-2">
                {why.rewrites.map((rewrite) => (
                  <li key={rewrite.bar} className="grid gap-0.5 rounded-sm bg-raised p-2">
                    <span className="type-label text-ink-soft">
                      Bar {String(rewrite.bar)} · {rewrite.kept ? "kept" : "not kept"}
                    </span>
                    <span className="text-ink-soft line-through">{rewrite.before}</span>
                    <span className="text-ink">{rewrite.after}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {why.notes.length > 0 && (
            <section aria-label="Judge notes" className="grid gap-1">
              <h3 className="type-label text-ink-soft">Judge notes</h3>
              <ul className="grid gap-1">
                {why.notes.map((note) => (
                  <li key={note.bar} className="text-ink">
                    <span className="type-label text-ink-soft">Bar {String(note.bar)} · </span>
                    {note.note}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {why.failures.map((failure) => (
            <p key={failure} className="text-ink-soft">
              {failure}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

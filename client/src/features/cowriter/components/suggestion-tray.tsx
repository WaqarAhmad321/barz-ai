import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { REJECT_REASONS, type Direction, type Suggestion } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { diffBarWords } from "@/shared/lib/text-diff";
import { cn } from "@/shared/lib/utils";
import { useStudio } from "@/shared/studio/studio-context";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { notifySuccess } from "@/shared/ui/notify";
import { Textarea } from "@/shared/ui/textarea";
import { suggestionQuery } from "../api/cowriter-keys";
import { moreOptionsRequest, useSuggestionActions } from "../api/use-suggestion-actions";
import { barRange } from "../lib/tools";
import { runnerUps } from "../lib/why-won";
import { kindLabel, statusLabel } from "./suggestion-labels";
import { WhyThisWon } from "./why-this-won";

const REASON_LABELS: Record<(typeof REJECT_REASONS)[number], string> = {
  not_my_style: "Not my style",
  forced_rhyme: "Forced rhyme",
  meaning_changed: "Meaning changed",
  other: "Other",
};

function DiffLine({ from, to }: { from: string; to: string }) {
  return (
    <p className="type-body text-ink">
      {diffBarWords(from, to).map((part, index) =>
        part.kind === "removed" ? null : (
          <span
            key={`${String(index)}:${part.text}`}
            className={part.kind === "added" ? "rounded-xs bg-selection px-0.5" : undefined}
          >
            {part.text}
          </span>
        ),
      )}
    </p>
  );
}

function CheckBadges({ direction }: { direction: Direction }) {
  const checks = direction.checks;
  if (checks === null) {
    return null;
  }
  const forced = direction.flags.includes("not_a_rhyme") || direction.flags.includes("suffix_only");
  const pair = checks.rhyme_pairs[0];
  const syllables = checks.syllables[0];
  return (
    <div className="flex flex-wrap gap-1.5">
      {pair !== undefined && (
        <Badge variant={forced ? "warning" : "success"}>
          {forced
            ? `Rhyme may feel forced: '${pair.word}' / '${pair.partner_word}'`
            : `Rhymes with '${pair.partner_word}'`}
        </Badge>
      )}
      {syllables !== undefined && (
        <Badge variant="outline">
          {syllables.original === null
            ? `${String(syllables.count)} syllables`
            : `Syllables ${String(syllables.original)} → ${String(syllables.count)}`}
        </Badge>
      )}
      {checks.language_mix !== null && (
        <Badge variant="outline">EN {String(Math.round(checks.language_mix.en_pct))}%</Badge>
      )}
      {direction.flags.includes("flow_missed") && (
        <Badge variant="warning">Off the target flow</Badge>
      )}
    </div>
  );
}

function DirectionBody({
  suggestion,
  direction,
}: {
  suggestion: Suggestion;
  direction: Direction;
}) {
  const original = suggestion.original.bars?.map((bar) => bar.text) ?? [];
  if (direction.title !== null) {
    return (
      <p className="type-body text-ink">
        <span className="text-ink-soft">{suggestion.original.title ?? "Untitled"}</span> →{" "}
        <strong>{direction.title}</strong>
      </p>
    );
  }
  if (direction.concept !== null) {
    const { concept } = direction;
    return (
      <dl className="grid gap-2 type-body">
        {(
          [
            ["Logline", concept.logline],
            ["Angle", concept.angle],
            ["Arc", concept.emotional_arc],
            ["Point of view", concept.point_of_view],
            ["Imagery", concept.imagery],
          ] as const
        ).map(([term, value]) => (
          <div key={term}>
            <dt className="type-label text-ink-soft">{term}</dt>
            <dd className="text-ink">{value}</dd>
          </div>
        ))}
      </dl>
    );
  }
  if (direction.structure !== null) {
    return (
      <ol className="grid gap-1 type-body text-ink">
        {direction.structure.sections.map((section, index) => (
          <li key={`${String(index)}:${section.type}:${section.label}`}>
            {section.label === "" ? section.type.replace("_", " ") : section.label} ·{" "}
            {section.bar_count} bars
            <span className="text-ink-soft"> — {section.energy_note}</span>
          </li>
        ))}
      </ol>
    );
  }
  const lines = direction.lines ?? [];
  return (
    <div className={cn("grid gap-4", original.length > 0 && "md:grid-cols-2")}>
      {original.length > 0 && (
        <section aria-label="Original" className="grid content-start gap-1">
          <h3 className="type-label text-ink-soft">Original</h3>
          {original.map((text, index) => (
            <p key={`${String(index)}:${text}`} className="type-body text-ink-soft">
              {text}
            </p>
          ))}
        </section>
      )}
      <section aria-label="Suggested" className="grid content-start gap-1">
        <h3 className="type-label text-ink-soft">Suggested</h3>
        {lines.map((text, index) => (
          <DiffLine key={`${String(index)}:${text}`} from={original[index] ?? ""} to={text} />
        ))}
      </section>
    </div>
  );
}

function ReportBody({
  suggestion,
  onOpen,
}: {
  suggestion: Suggestion;
  onOpen: (id: string) => void;
}) {
  const studio = useStudio();
  const report = suggestion.report;
  if (report === null) {
    return null;
  }
  return (
    <div className="grid gap-3">
      <p className="type-body text-ink">{report.summary}</p>
      <ul className="grid gap-2">
        {report.items.map((item, index) => (
          <li
            key={`${String(index)}:${item.text}`}
            className="rounded-md border border-line p-3 type-body text-ink"
          >
            {item.bar_ids.length > 0 && (
              <span className="type-label text-ink-soft">
                {barRange(studio.draft, item.bar_ids)} ·{" "}
              </span>
            )}
            {item.text}
            {item.child_suggestion_id !== null && (
              <Button
                variant="link"
                size="dense"
                className="ml-2"
                onClick={() => {
                  if (item.child_suggestion_id !== null) {
                    onOpen(item.child_suggestion_id);
                  }
                }}
              >
                See new wording
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// The loop's other drafts stay collapsed under the winner; picking one swaps it into the main view.
function RunnerUps({
  suggestion,
  index,
  onPick,
}: {
  suggestion: Suggestion;
  index: number;
  onPick: (position: number) => void;
}) {
  const [open, setOpen] = useState(index > 0);
  const others = runnerUps(suggestion);
  if (others.length === 0) {
    return null;
  }
  const winnerPosition = suggestion.directions.findIndex(
    (direction) => direction.index === suggestion.writer_loop?.winner,
  );
  return (
    <div className="grid gap-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
        className="flex min-h-9 items-center gap-1 justify-self-start type-ui text-ink-soft hover:text-ink"
      >
        {String(others.length)} more {others.length === 1 ? "draft" : "drafts"}
        <ChevronDown
          aria-hidden
          className={cn(
            "size-4 transition-transform motion-reduce:transition-none",
            open && "rotate-180",
          )}
        />
      </button>
      {open && (
        <ul aria-label="More drafts" className="grid gap-1">
          {others.map((option) => {
            const position = suggestion.directions.indexOf(option);
            return (
              <li key={option.index}>
                <button
                  type="button"
                  aria-pressed={position === index}
                  onClick={() => {
                    onPick(position);
                  }}
                  className={cn(
                    "grid min-h-11 w-full gap-0.5 rounded-sm border border-line p-2 text-left",
                    position === index ? "bg-raised" : "hover:bg-raised",
                  )}
                >
                  <span className="type-ui text-ink">{option.label}</span>
                  <span className="line-clamp-1 type-body text-ink-soft">
                    {option.lines?.[0] ?? ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {index !== winnerPosition && winnerPosition >= 0 && (
        <Button
          variant="ghost"
          size="dense"
          className="justify-self-start"
          onClick={() => {
            onPick(winnerPosition);
          }}
        >
          Back to the winner
        </Button>
      )}
    </div>
  );
}

function TrayBody({
  suggestion,
  onOpen,
  onClose,
}: {
  suggestion: Suggestion;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const { run, accept, reject } = useSuggestionActions();
  const [index, setIndex] = useState(suggestion.chosen_direction ?? 0);
  const [editing, setEditing] = useState<string[] | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const direction = suggestion.directions[index] ?? suggestion.directions[0];
  const pending = suggestion.status === "pending";
  const busy = run.isPending || accept.isPending || reject.isPending;
  const failure = run.error ?? accept.error ?? reject.error;
  const more = moreOptionsRequest(suggestion);

  function doAccept() {
    if (direction === undefined) {
      return;
    }
    accept.mutate(
      {
        suggestion,
        direction_index: direction.index,
        ...(editing === null ? {} : { edited_lines: editing }),
      },
      {
        onSuccess: () => {
          notifySuccess("Accepted. Press Ctrl+Z in the editor to undo.");
          onClose();
        },
      },
    );
  }

  return (
    <>
      {suggestion.directions.length > 1 && suggestion.writer_loop === null && (
        <div role="tablist" aria-label="Directions" className="flex flex-wrap gap-1">
          {suggestion.directions.map((option, position) => (
            <button
              key={option.index}
              type="button"
              role="tab"
              aria-selected={position === index}
              onClick={() => {
                setIndex(position);
                setEditing(null);
              }}
              className={cn(
                "min-h-9 rounded-sm px-3 type-ui",
                position === index ? "bg-raised text-ink" : "text-ink-soft hover:text-ink",
              )}
            >
              {String(position + 1)}. {option.label}
            </button>
          ))}
        </div>
      )}
      {suggestion.status === "info" ? (
        <ReportBody suggestion={suggestion} onOpen={onOpen} />
      ) : direction === undefined ? (
        <p className="type-body text-ink-soft">No directions came back. Try More options.</p>
      ) : editing !== null ? (
        <div className="grid gap-2">
          {editing.map((line, position) => (
            <label key={`line-${String(position)}`} className="grid gap-1">
              <span className="type-label text-ink-soft">Line {String(position + 1)}</span>
              <Textarea
                value={line}
                className="min-h-11"
                onChange={(event) => {
                  const next = [...editing];
                  next[position] = event.target.value;
                  setEditing(next);
                }}
              />
            </label>
          ))}
        </div>
      ) : (
        <div className="grid gap-3">
          {suggestion.writer_loop !== null && (
            <p className="type-label text-ink-soft">
              {direction.label}
              {direction.index === suggestion.writer_loop.winner ? " · Winner" : ""}
            </p>
          )}
          <DirectionBody suggestion={suggestion} direction={direction} />
          <CheckBadges direction={direction} />
          {direction.explanation !== "" && (
            <p className="type-body text-ink-soft">{direction.explanation}</p>
          )}
        </div>
      )}
      {suggestion.writer_loop !== null && suggestion.status !== "info" && (
        <>
          <RunnerUps
            suggestion={suggestion}
            index={index}
            onPick={(position) => {
              setIndex(position);
              setEditing(null);
            }}
          />
          <WhyThisWon suggestion={suggestion} />
        </>
      )}
      {failure !== null && (
        <p role="alert" className="type-body text-danger">
          {messageForError(toApiError(failure))}
        </p>
      )}
      {rejecting && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Why reject it?">
          {REJECT_REASONS.map((reason) => (
            <Button
              key={reason}
              variant="secondary"
              size="dense"
              disabled={busy}
              onClick={() => {
                reject.mutate({ suggestion, reason }, { onSuccess: onClose });
              }}
            >
              {REASON_LABELS[reason]}
            </Button>
          ))}
          <Button
            variant="ghost"
            size="dense"
            disabled={busy}
            onClick={() => {
              reject.mutate({ suggestion, reason: undefined }, { onSuccess: onClose });
            }}
          >
            Just reject
          </Button>
        </div>
      )}
      <DialogFooter className="flex-wrap gap-2">
        {!pending && suggestion.status !== "info" && (
          <Badge variant="outline">{statusLabel(suggestion.status)}</Badge>
        )}
        {pending && direction !== undefined && (
          <>
            {more !== null && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  run.mutate(more, {
                    onSuccess: (next) => {
                      onOpen(next.id);
                    },
                  });
                }}
              >
                {run.isPending ? "Writing…" : "More options"}
              </Button>
            )}
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setRejecting(!rejecting);
              }}
            >
              Reject
            </Button>
            {direction.lines !== null && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setEditing(editing === null ? [...(direction.lines ?? [])] : null);
                }}
              >
                {editing === null ? "Edit" : "Cancel edit"}
              </Button>
            )}
            <Button disabled={busy} onClick={doAccept}>
              {accept.isPending ? "Accepting…" : editing === null ? "Accept" : "Accept edit"}
            </Button>
          </>
        )}
      </DialogFooter>
    </>
  );
}

// The compare view for one suggestion; it reads the cached suggestion so decisions show at once.
export function SuggestionTray({
  suggestionId,
  onOpen,
  onClose,
}: {
  suggestionId: string | null;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const studio = useStudio();
  const query = useQuery({
    ...suggestionQuery(studio.song_id, suggestionId ?? ""),
    enabled: suggestionId !== null,
  });
  const suggestion = query.data;
  return (
    <Dialog
      open={suggestionId !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {suggestion === undefined ? "Suggestion" : `${kindLabel(suggestion.kind)} suggestion`}
          </DialogTitle>
          <DialogDescription>
            {suggestion?.status === "info"
              ? "Notes on your bars. Nothing changes in the song."
              : "Nothing changes in your song until you accept."}
          </DialogDescription>
        </DialogHeader>
        {suggestion === undefined ? (
          query.isError ? (
            <p role="alert" className="type-body text-danger">
              {messageForError(toApiError(query.error))}
            </p>
          ) : (
            <LoadingBlock label="Loading the suggestion" />
          )
        ) : (
          <TrayBody key={suggestion.id} suggestion={suggestion} onOpen={onOpen} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

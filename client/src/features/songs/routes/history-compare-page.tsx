import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { Draft } from "@barz/shared";
import { PageTitle } from "@/shared/a11y/page-title";
import { cn } from "@/shared/lib/utils";
import { useStudio } from "@/shared/studio/studio-context";
import { Button } from "@/shared/ui/button";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { versionQuery, versionsQuery } from "../api/songs-keys";
import { RestoreDialog, type RestoreTarget } from "../components/restore-dialog";
import { versionName } from "../components/version-labels";
import { diffDrafts, type DiffRow } from "../lib/diff-drafts";

const CURRENT = "current";

const MARKERS: Record<DiffRow["change"], string> = {
  unchanged: " ",
  changed: "~",
  added: "+",
  removed: "−",
  moved: "moved",
};

function useSide(songId: string, choice: string, current: Draft) {
  const version = useQuery({ ...versionQuery(songId, choice), enabled: choice !== CURRENT });
  if (choice === CURRENT) {
    return { draft: current, version: null, pending: false };
  }
  return {
    draft: version.data?.draft ?? null,
    version: version.data ?? null,
    pending: version.isPending,
  };
}

function Row({ row }: { row: DiffRow }) {
  return (
    <li
      className={cn(
        "grid grid-cols-[3rem_1fr] gap-2 rounded-sm px-2 py-1",
        row.change === "added" && "bg-success/10",
        row.change === "removed" && "bg-danger/10",
        row.change === "changed" && "bg-warning/10",
      )}
    >
      <span className="type-data text-ink-soft" aria-label={row.change}>
        {MARKERS[row.change]}
      </span>
      <p className="type-lyric text-ink [unicode-bidi:plaintext]" dir="auto">
        {row.words === null ? (
          <span className={cn(row.change === "removed" && "line-through")}>
            {row.to_text ?? row.from_text}
          </span>
        ) : (
          row.words.map((part, index) => (
            <span
              key={`${String(index)}-${part.text}`}
              className={cn(
                part.kind === "added" &&
                  "underline decoration-success decoration-2 underline-offset-4",
                part.kind === "removed" && "text-ink-soft line-through decoration-danger",
              )}
            >
              {part.text}
            </span>
          ))
        )}
      </p>
    </li>
  );
}

export function HistoryComparePage() {
  const studio = useStudio();
  const [params, setParams] = useSearchParams();
  const from = params.get("from") ?? CURRENT;
  const to = params.get("to") ?? CURRENT;
  const versions = useInfiniteQuery(versionsQuery(studio.song_id));
  const options = versions.data?.pages.flatMap((page) => page.items) ?? [];
  const left = useSide(studio.song_id, from, studio.draft);
  const right = useSide(studio.song_id, to, studio.draft);
  const [restoring, setRestoring] = useState<RestoreTarget | null>(null);

  const picker = (label: string, value: string, key: "from" | "to") => (
    <label className="flex flex-col gap-1 type-label text-ink-soft">
      {label}
      <select
        value={value}
        onChange={(event) => {
          const next = new URLSearchParams(params);
          next.set(key, event.target.value);
          setParams(next, { replace: true });
        }}
        className="min-h-11 rounded-sm border border-control bg-surface px-2 type-ui text-ink"
      >
        <option value={CURRENT}>Current draft</option>
        {options.map((version) => (
          <option key={version.id} value={version.id}>
            v{version.number} · {versionName(version)}
          </option>
        ))}
      </select>
    </label>
  );

  const diff =
    left.draft !== null && right.draft !== null ? diffDrafts(left.draft, right.draft) : null;
  const total =
    diff === null
      ? 0
      : diff.summary.added + diff.summary.removed + diff.summary.changed + diff.summary.moved;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 md:px-8">
      <PageTitle parts={["Compare versions", studio.song.title]} />
      <Link
        to={`/songs/${studio.song_id}/history`}
        className="type-label text-ink-soft underline underline-offset-4"
      >
        Back to history
      </Link>
      <h1 className="type-display">Compare versions</h1>
      <div className="grid gap-3 sm:grid-cols-2">
        {picker("From", from, "from")}
        {picker("To", to, "to")}
      </div>
      {(left.pending || right.pending) && <LoadingBlock label="Loading the versions" />}
      {diff !== null && (
        <>
          <p className="type-ui text-ink" role="status">
            {total === 0
              ? "No changes"
              : `${String(diff.summary.added)} added · ${String(diff.summary.removed)} removed · ${String(diff.summary.changed)} changed · ${String(diff.summary.moved)} moved`}
          </p>
          {left.version !== null && (
            <Button
              variant="secondary"
              className="self-start"
              onClick={() => {
                if (left.version !== null) {
                  setRestoring({ id: left.version.id, number: left.version.number });
                }
              }}
            >
              Restore v{left.version.number}
            </Button>
          )}
          <div className="flex flex-col gap-6">
            {diff.sections.map((section) => (
              <section key={section.id} aria-label={section.title} className="flex flex-col gap-1">
                <h2 className="type-label uppercase tracking-wide text-ink-soft">
                  {section.title}
                </h2>
                <ol className="flex flex-col">
                  {section.rows.map((row) => (
                    <Row key={row.key} row={row} />
                  ))}
                </ol>
              </section>
            ))}
          </div>
        </>
      )}
      <RestoreDialog
        target={restoring}
        onClose={() => {
          setRestoring(null);
        }}
      />
    </div>
  );
}

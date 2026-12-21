import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { detectScript } from "@barz/shared/engine";
import { PageTitle } from "@/shared/a11y/page-title";
import { ApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { useStudio } from "@/shared/studio/studio-context";
import { Button } from "@/shared/ui/button";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { versionQuery } from "../api/songs-keys";
import { RestoreDialog, type RestoreTarget } from "../components/restore-dialog";
import { formatWhen, REASON_LABELS, versionName } from "../components/version-labels";
import { sectionTitle } from "@/shared/studio/section-title";

export function VersionPage() {
  const studio = useStudio();
  const { versionId = "" } = useParams();
  const version = useQuery(versionQuery(studio.song_id, versionId));
  const [restoring, setRestoring] = useState<RestoreTarget | null>(null);
  const history = `/songs/${studio.song_id}/history`;

  if (version.isPending) {
    return (
      <div className="mx-auto w-full max-w-lyrics px-4 py-8 md:px-8">
        <LoadingBlock label="Loading the version" />
      </div>
    );
  }
  if (version.isError) {
    const missing = version.error instanceof ApiError && version.error.status === 404;
    return (
      <ErrorState
        title={missing ? "That version isn't here any more" : "Couldn't load the version"}
        detail={
          version.error instanceof ApiError
            ? messageForError(version.error)
            : "Something went wrong."
        }
        {...(missing ? {} : { onRetry: () => void version.refetch() })}
      />
    );
  }

  const data = version.data;
  return (
    <div className="mx-auto flex w-full max-w-lyrics flex-col gap-6 px-4 py-8 md:px-8">
      <PageTitle parts={[versionName(data), studio.song.title]} />
      <Link to={history} className="type-label text-ink-soft underline underline-offset-4">
        Back to history
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="type-display">{versionName(data)}</h1>
        <p className="type-label text-ink-soft">
          v{data.number} · {REASON_LABELS[data.reason]} · {formatWhen(data.created_at)} ·{" "}
          {data.stats.bar_count} bars, {data.stats.word_count} words
        </p>
      </header>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="secondary">
          <Link to={`${history}/compare?from=${data.id}&to=current`}>Compare with current</Link>
        </Button>
        <Button
          onClick={() => {
            setRestoring({ id: data.id, number: data.number });
          }}
        >
          Restore
        </Button>
      </div>
      <div className="flex flex-col gap-6">
        {data.draft.sections.map((section) => (
          <section
            key={section.id}
            aria-label={sectionTitle(data.draft, section)}
            className="flex flex-col gap-1"
          >
            <h2 className="type-label uppercase tracking-wide text-ink-soft">
              {sectionTitle(data.draft, section)}
            </h2>
            {section.bars.map((bar) => (
              <p
                key={bar.id}
                dir={detectScript(bar.text) === "urdu" ? "rtl" : "auto"}
                className="type-lyric text-ink [unicode-bidi:plaintext]"
              >
                {bar.text === "" ? " " : bar.text}
              </p>
            ))}
          </section>
        ))}
      </div>
      <RestoreDialog
        target={restoring}
        onClose={() => {
          setRestoring(null);
        }}
      />
    </div>
  );
}

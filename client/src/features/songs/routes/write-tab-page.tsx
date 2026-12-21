import { Suspense } from "react";
import { PageTitle } from "@/shared/a11y/page-title";
import { useStudioSlots } from "@/shared/studio/slots";
import { useStudio } from "@/shared/studio/studio-context";
import { LyricEditor } from "../editor/lyric-editor";
import { writeContextLine, writeHeading } from "../lib/write-heading";
import { useSongEditor } from "../studio/song-editor-context";
import { useNow } from "../studio/use-now";

const HEADING_ID = "write-heading";

// The writer loop's card lands here, under the lyrics it will add to.
function PageCardSlot() {
  const { setPageCardTarget } = useStudio();
  return <div ref={setPageCardTarget} className="empty:hidden" />;
}

// The Write step (app-ui.md → Studio v2): the lyric sheet as a notebook page, led by the facts
// and a heading in the artist's voice, with the flow strip under it.
export function WriteTabPage() {
  const { song, state, saved_at } = useSongEditor();
  const studio = useStudio();
  const { EditorLegend } = useStudioSlots();
  const now = useNow();
  return (
    <div className="px-2 py-4 md:px-8 md:py-8">
      <PageTitle parts={["Write", song.title]} />
      <article
        aria-labelledby={HEADING_ID}
        className="mx-auto flex w-full max-w-lyrics flex-col gap-6 rounded-md border border-line bg-surface px-3 py-6 shadow-sm md:px-10 md:py-10"
      >
        <header className="flex flex-col gap-2">
          <p className="type-data text-ink-faint">
            {writeContextLine({
              draft: state.draft,
              revision: studio.revision,
              saved_at,
              now,
            })}
          </p>
          <h1 id={HEADING_ID} lang="ur-Latn" className="type-display text-ink">
            {writeHeading(state.draft)}
          </h1>
        </header>
        {EditorLegend !== undefined && (
          <Suspense fallback={null}>
            <EditorLegend />
          </Suspense>
        )}
        <LyricEditor />
        <PageCardSlot />
      </article>
    </div>
  );
}

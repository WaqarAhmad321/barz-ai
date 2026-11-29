import { Suspense } from "react";
import { PageTitle } from "@/shared/a11y/page-title";
import { useStudioSlots } from "@/shared/studio/slots";
import { LyricEditor } from "../editor/lyric-editor";
import { useSongEditor } from "../studio/song-editor-context";

export function WriteTabPage() {
  const { song } = useSongEditor();
  const { EditorLegend } = useStudioSlots();
  return (
    <div className="mx-auto flex w-full max-w-lyrics flex-col gap-6 px-4 py-8 md:px-8">
      <PageTitle parts={["Write", song.title]} />
      <h1 className="sr-only">Write {song.title}</h1>
      {EditorLegend !== undefined && (
        <Suspense fallback={null}>
          <EditorLegend />
        </Suspense>
      )}
      <LyricEditor />
    </div>
  );
}

import { PageTitle } from "@/shared/a11y/page-title";
import { LyricEditor } from "../editor/lyric-editor";
import { useSongEditor } from "../studio/song-editor-context";

export function WriteTabPage() {
  const { song } = useSongEditor();
  return (
    <div className="mx-auto w-full max-w-lyrics px-4 py-8 md:px-8">
      <PageTitle parts={["Write", song.title]} />
      <h1 className="sr-only">Write {song.title}</h1>
      <LyricEditor />
    </div>
  );
}

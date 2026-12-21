import { useInfiniteQuery } from "@tanstack/react-query";
import { PageTitle } from "@/shared/a11y/page-title";
import { useStudio } from "@/shared/studio/studio-context";
import { takesQuery } from "../api/recordings-api";
import { Booth } from "../components/booth";
import { TakesPanel } from "../components/takes-panel";

// The Record step: the booth on the shell's transport, then the song's takes.
export function RecordTabPage() {
  const studio = useStudio();
  const list = useInfiniteQuery(takesQuery(studio.song_id));
  const takes = list.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-2 py-4 md:px-8 md:py-8">
      <PageTitle parts={["Record", studio.song.title]} />
      <Booth takes={takes} />
      <TakesPanel />
    </div>
  );
}

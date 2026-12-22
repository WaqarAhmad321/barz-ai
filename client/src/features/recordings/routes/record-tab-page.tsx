import { useInfiniteQuery } from "@tanstack/react-query";
import { PageTitle } from "@/shared/a11y/page-title";
import { useStudio } from "@/shared/studio/studio-context";
import { takesQuery } from "../api/recordings-api";
import { Booth } from "../components/booth";
import { TakesPanel } from "../components/takes-panel";
import { TakesResizer } from "../components/takes-resizer";
import { useTakesWidth } from "../lib/use-takes-width";

// The Record step: the booth on the shell's transport beside the song's takes. Wide enough, both
// fit the window and only the takes scroll.
export function RecordTabPage() {
  const studio = useStudio();
  const takesWidth = useTakesWidth();
  const list = useInfiniteQuery(takesQuery(studio.song_id));
  const takes = list.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <div className="@container h-full">
      <div
        className="flex flex-col gap-6 p-3 sm:p-5 @min-[1100px]:grid @min-[1100px]:h-full @min-[1100px]:min-h-[400px] @min-[1100px]:grid-cols-[minmax(0,1fr)_clamp(280px,var(--takes-width),calc(100cqw-760px))] @min-[1100px]:gap-7"
        style={takesWidth.style}
      >
        <PageTitle parts={["Record", studio.song.title]} />
        <Booth takes={takes} />
        <div className="relative flex min-h-0 min-w-0 flex-col">
          <TakesResizer width={takesWidth.width} onResize={takesWidth.resize} />
          <TakesPanel />
        </div>
      </div>
    </div>
  );
}

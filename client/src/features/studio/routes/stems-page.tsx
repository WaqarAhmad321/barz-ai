import { AudioLines } from "lucide-react";
import { useStudio } from "@/shared/studio/studio-context";
import { PageTitle } from "@/shared/a11y/page-title";

// The Stems step's page until the stems slice puts the tray on the stems API here.
export function StemsPage() {
  const { song } = useStudio();
  return (
    <div className="mx-auto flex w-full max-w-lyrics flex-col gap-4 px-4 py-10 md:px-8">
      <PageTitle parts={["Stems", song.title]} />
      <p className="type-data text-ink-faint">Optional · split any song or take</p>
      <h1 className="type-display">Stems</h1>
      <div className="flex items-start gap-3 rounded-md border border-line bg-surface p-4">
        <AudioLines className="mt-0.5 size-5 shrink-0 text-ink-soft" aria-hidden />
        <p className="type-body text-ink-soft">
          Splitting a song into vocals, drums, bass and the rest lands here next. Until then the
          rail shows a split of this song as it runs and when it is ready.
        </p>
      </div>
    </div>
  );
}

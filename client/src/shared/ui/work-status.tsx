import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { formatDuration } from "@/shared/audio/musical-time";
import { cn } from "@/shared/lib/utils";

const TICK_MS = 1000;
const MS_PER_SECOND = 1000;
// Work that began longer ago than this was started again later: its age says nothing.
const FRESH_MS = 15 * 60_000;

// What is happening right now, in plain words, with the time it has taken so far. There is no
// percentage: the server reports a stage, not how far along it is.
export function WorkStatus({
  label,
  since,
  note,
  className,
}: {
  label: string;
  // When the work began (ISO time or epoch ms); the time on screen counts from here.
  since: string | number;
  note?: string;
  className?: string;
}) {
  const [shownAt] = useState(() => Date.now());
  const [now, setNow] = useState(shownAt);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  const began = new Date(since).getTime();
  const start = shownAt - began > FRESH_MS || began > shownAt ? shownAt : began;
  return (
    <div className={cn("grid gap-0.5 type-label text-ink-soft", className)}>
      <p className="flex items-center gap-1.5">
        <LoaderCircle
          className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none"
          aria-hidden
        />
        <span role="status">{label}</span>
        <span aria-hidden className="type-data text-ink-faint">
          {formatDuration((now - start) / MS_PER_SECOND)}
        </span>
      </p>
      {note !== undefined && <p>{note}</p>}
    </div>
  );
}

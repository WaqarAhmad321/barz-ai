import { LoaderCircle, Pause, Play } from "lucide-react";
import type { Take } from "@barz/shared";
import { Button } from "@/shared/ui/button";
import { usePlayTake, type TakePlayState } from "../api/use-play-take";

function PlayStateIcon({ state }: { state: TakePlayState }) {
  if (state === "loading") {
    return <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden />;
  }
  return state === "playing" ? (
    <Pause className="fill-current" aria-hidden />
  ) : (
    <Play className="fill-current" aria-hidden />
  );
}

// A row's own play button.
export function PlayTakeButton({ take }: { take: Take }) {
  const { state, toggle } = usePlayTake(take);
  return (
    <Button
      variant="secondary"
      size="icon-dense"
      className="shrink-0 rounded-full"
      aria-label={state === "playing" ? `Pause ${take.name}` : `Play ${take.name}`}
      aria-busy={state === "loading"}
      disabled={state === "unavailable"}
      onClick={toggle}
    >
      <PlayStateIcon state={state} />
    </Button>
  );
}

// The obvious way to hear the song so far: the main take over the beat.
export function PlayMainTake({ take }: { take: Take }) {
  const { state, toggle } = usePlayTake(take);
  const withBeat = take.beat_id === null ? "" : " with the beat";
  return (
    <Button
      variant="ink"
      className="w-full"
      aria-busy={state === "loading"}
      disabled={state === "unavailable"}
      onClick={toggle}
    >
      <PlayStateIcon state={state} />
      {state === "playing"
        ? "Pause the main take"
        : state === "loading"
          ? "Loading the take…"
          : `Play the main take${withBeat}`}
    </Button>
  );
}

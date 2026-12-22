import { Pause, Play } from "lucide-react";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { formatClock } from "@/shared/audio/musical-time";
import { useTransport, useTransportState } from "@/shared/audio/transport-context";
import { Button } from "@/shared/ui/button";
import { Toggle } from "@/shared/ui/toggle";
import { WorkStatus } from "@/shared/ui/work-status";

// What to do with the take just recorded; nothing uploads until the artist keeps it.
export function ReviewBar({
  seconds,
  startSeconds,
  overBeat,
  savingSince,
  progress,
  error,
  onKeep,
  onKeepAndRecord,
  onDiscard,
  passes,
}: {
  seconds: number;
  // Where the take's first sample sits on the transport.
  startSeconds: number;
  overBeat: boolean;
  // When the save began; null while nothing is being saved.
  savingSince: number | null;
  progress: number;
  error: Error | null;
  onKeep: () => void;
  onKeepAndRecord: () => void;
  onDiscard: () => void;
  // The passes of a looped recording, or null for a single take.
  passes: {
    readonly count: number;
    readonly selected: number;
    readonly onSelect: (index: number) => void;
    readonly onKeepSelected: () => void;
  } | null;
}) {
  const transport = useTransport();
  const { status } = useTransportState();
  const playing = status === "playing";
  const saving = savingSince !== null;
  return (
    <section
      aria-label="Review"
      className="flex shrink-0 flex-col items-center justify-center gap-3 @min-[760px]:min-h-[116px]"
    >
      {passes === null ? (
        <p className="type-body text-ink">Recorded {formatClock(seconds)}. Keep it?</p>
      ) : (
        <fieldset className="flex flex-wrap items-center justify-center gap-2" disabled={saving}>
          <legend className="sr-only">Pass to listen to</legend>
          <span className="type-body text-ink">
            Recorded {passes.count} passes of {formatClock(seconds)}. Hear
          </span>
          {Array.from({ length: passes.count }, (_, index) => index).map((index) => (
            <Toggle
              key={index}
              look="plain"
              aria-label={`Pass ${String(index + 1)}`}
              pressed={index === passes.selected}
              onPressedChange={() => {
                passes.onSelect(index);
              }}
            >
              {index + 1}
            </Toggle>
          ))}
        </fieldset>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          variant="secondary"
          onClick={() => {
            if (playing) {
              transport.pause();
            } else if (status === "paused") {
              void transport.play();
            } else {
              void transport.playFrom(startSeconds);
            }
          }}
        >
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
          {playing ? "Pause" : overBeat ? "Play over the beat" : "Play the take"}
        </Button>
        <Button disabled={saving} onClick={onKeep}>
          {saving ? "Saving…" : passes === null ? "Keep" : `Keep all ${String(passes.count)}`}
        </Button>
        {passes === null ? (
          <Button variant="secondary" disabled={saving} onClick={onKeepAndRecord}>
            Keep and record again
          </Button>
        ) : (
          <Button variant="secondary" disabled={saving} onClick={passes.onKeepSelected}>
            Keep only pass {passes.selected + 1}
          </Button>
        )}
        <Button variant="ghost" disabled={saving} onClick={onDiscard}>
          Discard
        </Button>
      </div>
      {saving && (
        <div className="grid justify-items-center gap-1.5">
          <WorkStatus label="Saving your take" since={savingSince} />
          <progress
            max={1}
            value={progress}
            aria-label="Uploading the take"
            className="h-1 w-56 accent-ink"
          />
        </div>
      )}
      {error !== null && (
        <p role="alert" className="type-label text-danger">
          {messageForError(toApiError(error))} The take is kept on this device; press Keep to retry.
        </p>
      )}
    </section>
  );
}

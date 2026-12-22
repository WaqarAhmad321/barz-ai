import { Pause, Play, RotateCw } from "lucide-react";
import { useEffect, useState } from "react";
import type { Mix, Take } from "@barz/shared";
import { PeaksWaveform, type TimeRange } from "@/shared/audio/peaks-waveform";
import {
  useTransport,
  useTransportPosition,
  useTransportState,
} from "@/shared/audio/transport-context";
import { usePeaks } from "@/shared/audio/use-peaks";
import { AbToggle } from "@/shared/ui/ab-toggle";
import { Button } from "@/shared/ui/button";
import { Checkbox } from "@/shared/ui/checkbox";
import { SpectrumView, type LiveMix } from "../live";
import { COMPARE_LABELS, matchText, playingText } from "../lib/live-text";

const MS_PER_SECOND = 1000;
const LOOP_SETTLE_MS = 150;
const MIN_LOOP_SECONDS = 0.25;

// Original or Mixed, on the page and in the console's header: one switch on one player.
export function CompareSwitch({
  live,
  large = false,
}: {
  readonly live: LiveMix;
  readonly large?: boolean;
}) {
  return (
    <AbToggle
      label="Compare original and mixed"
      labels={COMPARE_LABELS}
      size={large ? "large" : "default"}
      value={live.side === "original" ? "a" : "b"}
      onValueChange={(side) => {
        live.setSide(side === "a" ? "original" : "mixed");
      }}
    />
  );
}

// Follows the transport's clock by itself, so a frame draws one waveform and not the page.
function TransportLane({
  label,
  peaksId,
  startSeconds = 0,
  selection,
  onSelectionChange,
}: {
  readonly label: string;
  readonly peaksId: string | null;
  readonly startSeconds?: number;
  readonly selection?: TimeRange | null;
  readonly onSelectionChange?: (range: TimeRange | null) => void;
}) {
  const transport = useTransport();
  const position = useTransportPosition();
  const state = usePeaks(peaksId);
  return (
    <PeaksWaveform
      label={label}
      height={64}
      state={state}
      positionSeconds={Math.max(0, position - startSeconds)}
      onSeek={(seconds) => {
        transport.seek(seconds + startSeconds);
      }}
      {...(selection === undefined ? {} : { selection })}
      {...(onSelectionChange === undefined ? {} : { onSelectionChange })}
    />
  );
}

// Dragging across the beat picks a loop; the transport takes it once the drag settles, because
// each new loop restarts its sources.
function BeatLane({ peaksId }: { readonly peaksId: string | null }) {
  const transport = useTransport();
  const { loop } = useTransportState();
  const [picking, setPicking] = useState<{ readonly range: TimeRange | null } | null>(null);
  useEffect(() => {
    if (picking === null) return;
    const timer = setTimeout(() => {
      const range = picking.range;
      const usable = range !== null && range.end - range.start >= MIN_LOOP_SECONDS;
      transport.setLoop(usable ? range : null);
      setPicking(null);
    }, LOOP_SETTLE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [picking, transport]);
  return (
    <TransportLane
      label="Beat"
      peaksId={peaksId}
      selection={picking === null ? loop : picking.range}
      onSelectionChange={(range) => {
        if (range !== null || loop !== null) setPicking({ range });
      }}
    />
  );
}

// The page's player: the studio transport playing the live mix, and the switch to the original.
export function LivePlayer({
  live,
  mix,
  takes,
  beatPeaksId,
  skipped,
  starting,
  onPlayPause,
}: {
  readonly live: LiveMix;
  readonly mix: Mix;
  readonly takes: ReadonlyMap<string, Take>;
  readonly beatPeaksId: string | null;
  // The effects that are on but only the final render applies.
  readonly skipped: readonly string[];
  readonly starting: boolean;
  readonly onPlayPause: () => void;
}) {
  const playing = useTransportState().status === "playing";
  return (
    <section
      aria-label="Player"
      className="mt-4 grid gap-3 rounded-md border border-line p-3 md:p-4"
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button
          variant="ink"
          size="icon"
          className="size-14 rounded-full sm:size-14"
          aria-label={playing ? "Pause" : "Play"}
          aria-keyshortcuts="Space"
          disabled={starting}
          onClick={onPlayPause}
        >
          {playing ? (
            <Pause aria-hidden className="size-6 fill-current" />
          ) : (
            <Play aria-hidden className="size-6 fill-current" />
          )}
        </Button>
        <CompareSwitch live={live} large />
        <div className="grid gap-0.5">
          <span className="type-heading text-ink" aria-live="polite">
            {live.status === "error"
              ? "Playing the plain takes and beat"
              : playingText(live.side, playing)}
          </span>
          <span className="type-label text-ink-soft">
            {live.status === "loading"
              ? "Loading the beat and takes…"
              : live.side === "original"
                ? "The raw take and the beat, no effects, no faders."
                : "Every fader, knob and effect, live as you move it."}
          </span>
        </div>
      </div>
      {live.status === "error" && (
        <div role="alert" className="flex flex-wrap items-center gap-3 type-body text-danger">
          The live mix couldn't start, so effects aren't heard. Final render still works.
          <Button variant="secondary" size="dense" onClick={live.retry}>
            <RotateCw aria-hidden />
            Retry
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <label className="flex min-h-8 items-center gap-2 type-ui text-ink">
          <Checkbox
            checked={live.matchLoudness}
            onCheckedChange={(checked) => {
              live.setMatchLoudness(checked === true);
            }}
          />
          Match loudness
        </label>
        <span className="type-data text-ink-soft">{matchText(live)}</span>
      </div>
      <SpectrumView analyser={live.analyser} playing={playing} />
      <div className="grid gap-2">
        {mix.beat_id !== null && <BeatLane peaksId={beatPeaksId} />}
        {mix.tracks.map((track) => {
          const take = takes.get(track.take_id);
          return (
            <TransportLane
              key={track.id}
              label={take?.name ?? "Deleted take"}
              peaksId={take?.files.peaks_id ?? null}
              startSeconds={((take?.offset_ms ?? 0) + track.nudge_ms) / MS_PER_SECOND}
            />
          );
        })}
      </div>
      {skipped.length > 0 && (
        <p className="type-label text-ink-soft">
          Not heard live: {skipped.join(", ")}. {skipped.length === 1 ? "It is" : "They are"} in the
          final render and the export.
        </p>
      )}
    </section>
  );
}

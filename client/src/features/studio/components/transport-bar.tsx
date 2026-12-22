import { ChartNoAxesGantt, LoaderCircle, Music, Pause, Play, Repeat, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { formatClock, formatMusicalPosition, toMusicalPosition } from "@/shared/audio/musical-time";
import { SeekBar } from "@/shared/audio/seek-bar";
import {
  useTransport,
  useTransportPosition,
  useTransportState,
} from "@/shared/audio/transport-context";
import { cn } from "@/shared/lib/utils";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import { useBarClock } from "@/shared/studio/bar-clock-context";
import { musicalBarAt, sectionLoopAt, type BarClock } from "@/shared/studio/draft-bars";
import { useStudio } from "@/shared/studio/studio-context";
import { useStudioSession } from "@/shared/studio/studio-session";
import { pageHasOwnPlayer, STEP_KEY_RANGE } from "@/shared/studio/studio-steps";
import { Button } from "@/shared/ui/button";
import { Kbd } from "@/shared/ui/kbd";
import { notifyError } from "@/shared/ui/notify";
import { useStudioBeat } from "../api/use-studio-beat";
import { useTimeline } from "../shell/timeline-context";

const MS_PER_SECOND = 1000;
const OWN_PLAYER_NOTE = "This page has its own player";
// A loop's edges sit on bar lines; reading just inside them keeps float error off the next bar.
const LOOP_EDGE_SECONDS = 0.001;

function Clock({ clock }: { clock: BarClock | null }) {
  const position = useTransportPosition();
  return (
    <div className="flex min-w-[4.5rem] flex-col leading-tight">
      <span className="type-data text-base font-semibold text-ink">{formatClock(position)}</span>
      {clock !== null && (
        <span className="hidden type-data text-ink-faint sm:block">
          {formatMusicalPosition(
            toMusicalPosition(position - clock.origin_seconds, { bpm: clock.bpm }),
          )}
        </span>
      )}
    </div>
  );
}

// The studio's transport (app-ui.md → Studio v2 → Transport bar): it plays the beat's sync copy,
// decoded the first time the artist presses play.
export function TransportBar() {
  const transport = useTransport();
  const { status, loop } = useTransportState();
  const studio = useStudio();
  const session = useStudioSession();
  const { pathname } = useLocation();
  const timeline = useTimeline();
  const { link, beat } = useStudioBeat();
  const [loading, setLoading] = useState(false);
  const ownPlayer = pageHasOwnPlayer(pathname);
  const playing = status === "playing";
  const recording = session.recording;
  const bpm = link?.bpm ?? null;
  const clock = useBarClock();

  // Two players never sound at once: arriving on a page with its own player stops this one.
  useEffect(() => {
    if (ownPlayer) {
      transport.stop();
    }
  }, [ownPlayer, transport]);

  const play = async () => {
    setLoading(true);
    try {
      await session.prepare();
    } catch {
      notifyError("Couldn't load the beat or a take. Check your connection and press play again.");
      return;
    } finally {
      setLoading(false);
    }
    await transport.play();
  };

  // Takes, an open split and the live mix play on their own, so a song without a beat still plays.
  const playable = session.playable || session.live_player !== null;
  const canPlay = !ownPlayer && playable && !loading;
  const toggle = () => {
    if (recording) {
      session.stopRecording();
    } else if (playing) {
      transport.pause();
    } else if (canPlay) {
      void play();
    }
  };

  const loopable = sectionLoopAt(studio.draft, 0, clock) !== null;
  const canLoop = !ownPlayer && !recording && (loop !== null || loopable);
  const toggleLoop = () => {
    if (loop !== null) {
      transport.setLoop(null);
      return;
    }
    const region = sectionLoopAt(studio.draft, transport.position(), clock);
    if (region === null || recording) {
      return;
    }
    const position = transport.position();
    if (position < region.start || position >= region.end) {
      transport.seek(region.start);
    }
    transport.setLoop({ start: region.start, end: region.end });
  };

  useShortcut({
    keys: "space",
    scope: "Studio",
    description: "Play or pause the beat; stop a recording",
    enabled: !ownPlayer,
    handler: toggle,
  });
  useShortcut({
    keys: "l",
    scope: "Studio",
    description: "Loop the section under the playhead",
    enabled: canLoop,
    handler: toggleLoop,
  });
  useShortcut({
    keys: "t",
    scope: "Studio",
    description: "Open or close the timeline",
    handler: () => {
      timeline.toggle();
    },
  });

  const unavailable = ownPlayer
    ? OWN_PLAYER_NOTE
    : playable
      ? null
      : link === null
        ? "Pick a beat to play it here"
        : "The beat is still processing";
  const loopLabel =
    loop !== null
      ? "Stop looping"
      : loopable
        ? "Loop the section under the playhead"
        : "Looping needs the beat's BPM and a section of lyrics";

  return (
    <div
      role="group"
      aria-label="Transport"
      className="flex h-[60px] items-center gap-3 px-3 sm:gap-4 sm:px-5"
    >
      {/* A page with its own player keeps the only play and stop buttons on screen. */}
      {!ownPlayer && (
        <>
          <Button
            variant={recording ? "destructive" : "ink"}
            size="icon"
            className="size-10 rounded-full sm:size-10"
            aria-label={recording ? "Stop recording" : playing ? "Pause" : "Play"}
            aria-busy={loading}
            aria-keyshortcuts="Space"
            title={unavailable ?? undefined}
            disabled={!recording && !playing && !canPlay}
            onClick={toggle}
          >
            {recording ? (
              <Square className="fill-current" />
            ) : playing ? (
              <Pause className="fill-current" />
            ) : loading ? (
              <LoaderCircle className="animate-spin motion-reduce:animate-none" />
            ) : (
              <Play className="fill-current" />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon-dense"
            className="hidden sm:inline-flex"
            aria-label="Stop"
            disabled={recording}
            onClick={() => {
              transport.stop();
            }}
          >
            <Square className="fill-current" />
          </Button>
          <Button
            variant="ghost"
            size="icon-dense"
            className={cn(loop !== null && "bg-raised text-ink")}
            aria-label="Loop"
            aria-pressed={loop !== null}
            aria-keyshortcuts="L"
            title={loopLabel}
            disabled={!canLoop}
            onClick={toggleLoop}
          >
            <Repeat />
          </Button>
          <Clock clock={clock} />
          <SeekBar
            durationSeconds={(beat?.duration_ms ?? 0) / MS_PER_SECOND}
            bpm={bpm}
            disabled={recording}
            className="min-w-16 flex-1 sm:max-w-md"
          />
        </>
      )}
      <div className="hidden h-7 w-px bg-line sm:block" aria-hidden />
      {bpm !== null && (
        <span className="hidden type-data text-ink-soft md:inline">
          {String(Math.round(bpm))} BPM
        </span>
      )}
      {loop !== null && clock !== null && (
        <span className="hidden type-data text-ink sm:inline">
          Loop bars {String(musicalBarAt(clock, loop.start + LOOP_EDGE_SECONDS) + 1)}–
          {String(musicalBarAt(clock, loop.end - LOOP_EDGE_SECONDS) + 1)}
        </span>
      )}
      <span className="flex min-w-0 items-center gap-2 type-ui text-ink">
        <Music className="hidden size-4 shrink-0 text-ink-soft sm:block" aria-hidden />
        <span className="hidden truncate sm:inline">{link?.title ?? "No beat yet"}</span>
      </span>
      {unavailable !== null && (
        <span className="hidden truncate type-label text-ink-faint lg:inline">{unavailable}</span>
      )}
      <span className="flex-1" />
      <span className="hidden items-center gap-1.5 type-label text-ink-faint xl:flex">
        <Kbd keys={["Space"]} /> play <Kbd keys={[STEP_KEY_RANGE[0]]} />–
        <Kbd keys={[STEP_KEY_RANGE[1]]} /> steps <Kbd keys={["N"]} /> next
      </span>
      <Button
        variant="secondary"
        className={cn(
          "h-11 gap-2 rounded-full px-3 sm:h-9 sm:px-4",
          timeline.open && "bg-ink text-page hover:bg-ink hover:opacity-90",
        )}
        aria-pressed={timeline.open}
        aria-keyshortcuts="T"
        onClick={() => {
          timeline.toggle();
        }}
      >
        <ChartNoAxesGantt aria-hidden />
        <span className="sr-only sm:not-sr-only">Timeline</span>
        <Kbd keys={["T"]} className="hidden sm:inline-flex" />
      </Button>
    </div>
  );
}

import { useQueryClient } from "@tanstack/react-query";
import { ChartNoAxesGantt, Music, Pause, Play, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { formatClock, formatMusicalPosition, toMusicalPosition } from "@/shared/audio/musical-time";
import {
  useTransport,
  useTransportPosition,
  useTransportState,
} from "@/shared/audio/transport-context";
import { decodedFileQuery } from "@/shared/audio/use-decoded";
import { cn } from "@/shared/lib/utils";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import { pageHasOwnPlayer } from "@/shared/studio/studio-steps";
import { Button } from "@/shared/ui/button";
import { Kbd } from "@/shared/ui/kbd";
import { notifyError } from "@/shared/ui/notify";
import { useStudioBeat } from "../api/use-studio-beat";
import { useTimeline } from "../shell/timeline-context";

const BEAT_SOURCE = "studio-beat";
const OWN_PLAYER_NOTE = "This page has its own player";

function Clock({ bpm }: { bpm: number | null }) {
  const position = useTransportPosition();
  return (
    <div className="flex min-w-[4.5rem] flex-col leading-tight">
      <span className="type-data text-base font-semibold text-ink">{formatClock(position)}</span>
      {bpm !== null && (
        <span className="hidden type-data text-ink-faint sm:block">
          {formatMusicalPosition(toMusicalPosition(position, { bpm }))}
        </span>
      )}
    </div>
  );
}

// The studio's transport (app-ui.md → Studio v2 → Transport bar): it plays the beat's sync copy,
// decoded the first time the artist presses play.
export function TransportBar() {
  const transport = useTransport();
  const { status } = useTransportState();
  const queryClient = useQueryClient();
  const { pathname } = useLocation();
  const timeline = useTimeline();
  const { link, beat } = useStudioBeat();
  const loadedFile = useRef<string | null>(null);
  const [loading, setLoading] = useState(false);
  const ownPlayer = pageHasOwnPlayer(pathname);
  const syncId = beat?.files.sync_id ?? null;
  const playing = status === "playing";

  // Two players never sound at once: arriving on a page with its own player stops this one.
  useEffect(() => {
    if (ownPlayer) {
      transport.stop();
    }
  }, [ownPlayer, transport]);

  const play = async () => {
    if (syncId === null) {
      return;
    }
    if (loadedFile.current !== syncId) {
      setLoading(true);
      try {
        const buffer = await queryClient.query(decodedFileQuery(syncId));
        transport.setSource({
          id: BEAT_SOURCE,
          buffer,
          offset_seconds: 0,
          gain: 1,
          muted: false,
        });
        loadedFile.current = syncId;
      } catch {
        notifyError("Couldn't load the beat. Check your connection and press play again.");
        return;
      } finally {
        setLoading(false);
      }
    }
    await transport.play();
  };

  const canPlay = !ownPlayer && syncId !== null && !loading;
  const toggle = () => {
    if (playing) {
      transport.pause();
    } else if (canPlay) {
      void play();
    }
  };

  useShortcut({
    keys: "space",
    scope: "Studio",
    description: "Play or pause the beat",
    enabled: !ownPlayer,
    handler: toggle,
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
    : link === null
      ? "Pick a beat to play it here"
      : syncId === null
        ? "The beat is still processing"
        : null;
  const bpm = link?.bpm ?? null;

  return (
    <div className="flex h-[60px] items-center gap-3 px-3 sm:gap-4 sm:px-5">
      {/* A page with its own player keeps the only play and stop buttons on screen. */}
      {!ownPlayer && (
        <>
          <Button
            variant="ink"
            size="icon"
            className="size-10 rounded-full sm:size-10"
            aria-label={playing ? "Pause" : "Play"}
            aria-keyshortcuts="Space"
            title={unavailable ?? undefined}
            disabled={!playing && !canPlay}
            onClick={toggle}
          >
            {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
          </Button>
          <Button
            variant="ghost"
            size="icon-dense"
            className="hidden sm:inline-flex"
            aria-label="Stop"
            onClick={() => {
              transport.stop();
            }}
          >
            <Square className="fill-current" />
          </Button>
          <Clock bpm={bpm} />
        </>
      )}
      <div className="hidden h-7 w-px bg-line sm:block" aria-hidden />
      {bpm !== null && (
        <span className="hidden type-data text-ink-soft md:inline">
          {String(Math.round(bpm))} BPM
        </span>
      )}
      <span className="flex min-w-0 items-center gap-2 type-ui text-ink">
        <Music className="size-4 shrink-0 text-ink-soft" aria-hidden />
        <span className="truncate">{link?.title ?? "No beat yet"}</span>
      </span>
      {unavailable !== null && (
        <span className="hidden truncate type-label text-ink-faint lg:inline">{unavailable}</span>
      )}
      <span className="flex-1" />
      <span className="hidden items-center gap-1.5 type-label text-ink-faint xl:flex">
        <Kbd keys={["Space"]} /> play <Kbd keys={["1"]} />–<Kbd keys={["5"]} /> steps{" "}
        <Kbd keys={["N"]} /> next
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

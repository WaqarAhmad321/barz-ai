import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { takeOffsetMs, type Take } from "@barz/shared";
import { PageTitle } from "@/shared/a11y/page-title";
import { formatClock, formatDuration } from "@/shared/audio/musical-time";
import { resumeAudioContext } from "@/shared/audio/audio-context";
import { TransportProvider } from "@/shared/audio/transport-provider";
import {
  useTransport,
  useTransportPosition,
  useTransportState,
} from "@/shared/audio/transport-context";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import { useStudio } from "@/shared/studio/studio-context";
import { Button } from "@/shared/ui/button";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { songBeatQuery, takeQuery } from "../api/recordings-api";
import { useDecoded } from "@/shared/audio/use-decoded";
import { SeekBar } from "@/shared/audio/seek-bar";
import { useTakePlayback } from "@/shared/audio/use-take-playback";

type Side = "a" | "b";

function Summary({ take, label }: { take: Take; label: string }) {
  return (
    <div className="grid gap-1 rounded-md border border-line bg-surface p-3">
      <p className="type-ui text-ink">
        {label}: {take.name}
      </p>
      <p className="type-label text-ink-soft">
        {take.duration_ms === null ? "" : formatDuration(take.duration_ms / 1000)} · {take.role} ·
        analysis {take.analysis_status}
      </p>
    </div>
  );
}

function Compare({ a, b }: { a: Take; b: Take }) {
  const studio = useStudio();
  const transport = useTransport();
  const { status } = useTransportState();
  const position = useTransportPosition();
  const [side, setSide] = useState<Side>("a");
  const beatId = a.beat_id ?? b.beat_id;
  const beat = useQuery({ ...songBeatQuery(beatId ?? ""), enabled: beatId !== null });
  const beatAudio = useDecoded(beat.data?.files.sync_id ?? null);
  const audioA = useDecoded(a.files.sync_id);
  const audioB = useDecoded(b.files.sync_id);
  const takes = useMemo(
    () =>
      audioA.data === undefined || audioB.data === undefined
        ? []
        : [
            {
              id: "a",
              buffer: audioA.data,
              offsetMs: takeOffsetMs(a.timing),
              gain: 1,
              muted: side !== "a",
            },
            {
              id: "b",
              buffer: audioB.data,
              offsetMs: takeOffsetMs(b.timing),
              gain: 1,
              muted: side !== "b",
            },
          ],
    [audioA.data, audioB.data, a.timing, b.timing, side],
  );
  const { shiftSeconds } = useTakePlayback(beatAudio.data ?? null, 0.8, takes);
  const ready = takes.length === 2 && (beatId === null || beatAudio.data !== undefined);
  const flip = () => {
    setSide((current) => (current === "a" ? "b" : "a"));
  };
  useShortcut({
    keys: "a",
    scope: "A/B",
    description: "Listen to take A",
    handler: () => {
      setSide("a");
    },
  });
  useShortcut({
    keys: "b",
    scope: "A/B",
    description: "Listen to take B",
    handler: () => {
      setSide("b");
    },
  });

  return (
    <>
      <PageTitle parts={["A/B", studio.song.title]} />
      <h1 className="type-display">Compare two takes</h1>
      <div className="grid gap-3 sm:grid-cols-2">
        <Summary take={a} label="A" />
        <Summary take={b} label="B" />
      </div>
      <div role="group" aria-label="Which take plays" className="flex flex-wrap items-center gap-2">
        {(["a", "b"] as const).map((name) => (
          <Button
            key={name}
            variant={side === name ? "primary" : "secondary"}
            aria-pressed={side === name}
            onClick={() => {
              setSide(name);
            }}
          >
            Take {name.toUpperCase()}
          </Button>
        ))}
        <Button variant="ghost" onClick={flip}>
          Switch
        </Button>
        <Button
          disabled={!ready}
          onClick={() => {
            if (status === "playing") {
              transport.pause();
              return;
            }
            void resumeAudioContext().then(() => transport.play());
          }}
        >
          {status === "playing" ? "Pause" : ready ? "Play" : "Loading…"}
        </Button>
        <span className="type-data text-ink">
          {formatClock(Math.max(0, position - shiftSeconds))}
        </span>
      </div>
      <SeekBar durationSeconds={0} />
      <p className="type-label text-ink-soft">
        Both takes play over the beat from the same point; switching keeps your place. Loudness
        matching arrives with take analysis.
      </p>
      <Link to={`/songs/${studio.song_id}/record`} className="type-ui underline">
        Back to takes
      </Link>
    </>
  );
}

function Loader() {
  const [search] = useSearchParams();
  const a = useQuery({ ...takeQuery(search.get("a") ?? ""), enabled: search.has("a") });
  const b = useQuery({ ...takeQuery(search.get("b") ?? ""), enabled: search.has("b") });
  if (a.data === undefined || b.data === undefined) {
    return a.isError || b.isError || !search.has("a") || !search.has("b") ? (
      <p className="type-body text-danger">Pick two takes on the takes list to compare them.</p>
    ) : (
      <LoadingBlock label="Loading both takes" />
    );
  }
  return <Compare a={a.data} b={b.data} />;
}

export function AbListeningPage() {
  return (
    <TransportProvider>
      <div className="mx-auto grid w-full max-w-4xl gap-6 px-4 py-6">
        <Loader />
      </div>
    </TransportProvider>
  );
}

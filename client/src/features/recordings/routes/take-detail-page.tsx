import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pause, Play } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { takeOffsetMs, TAKE_NUDGE_MAX_MS, type Take } from "@barz/shared";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { formatClock } from "@/shared/audio/musical-time";
import { PeaksWaveform } from "@/shared/audio/peaks-waveform";
import { resumeAudioContext } from "@/shared/audio/audio-context";
import { TransportProvider } from "@/shared/audio/transport-provider";
import {
  useTransport,
  useTransportPosition,
  useTransportState,
} from "@/shared/audio/transport-context";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import { takeIsPlayable } from "@/shared/studio/lane-playback";
import { useStudio } from "@/shared/studio/studio-context";
import { useStudioSession } from "@/shared/studio/studio-session";
import { Button } from "@/shared/ui/button";
import { ErrorState } from "@/shared/ui/error-state";
import { Input } from "@/shared/ui/input";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { WorkStatus } from "@/shared/ui/work-status";
import { notifyError, notifySuccess } from "@/shared/ui/notify";
import { patchTake, recordingKeys, songBeatQuery, takeQuery } from "../api/recordings-api";
import { useDecoded } from "@/shared/audio/use-decoded";
import { useTakePlayback } from "@/shared/audio/use-take-playback";
import { usePeaks } from "@/shared/audio/use-peaks";

function clampNudge(value: number): number {
  return Math.max(-TAKE_NUDGE_MAX_MS, Math.min(TAKE_NUDGE_MAX_MS, Math.round(value)));
}

function Lanes({ take, nudge }: { take: Take; nudge: number }) {
  const transport = useTransport();
  const { status } = useTransportState();
  const position = useTransportPosition();
  const beat = useQuery({ ...songBeatQuery(take.beat_id ?? ""), enabled: take.beat_id !== null });
  const beatAudio = useDecoded(beat.data?.files.sync_id ?? null);
  const local = useStudioSession().localTake(take.id);
  const decoded = useDecoded(local === null ? take.files.sync_id : null);
  const takeBuffer = local ?? decoded.data;
  const beatPeaks = usePeaks(beat.data?.files.peaks_id ?? null);
  const takePeaks = usePeaks(take.files.peaks_id);
  const offsetMs = takeOffsetMs({ ...take.timing, nudge_ms: nudge });
  const takes = useMemo(
    () =>
      takeBuffer === undefined
        ? []
        : [{ id: take.id, buffer: takeBuffer, offsetMs, gain: 1, muted: false }],
    [take.id, takeBuffer, offsetMs],
  );
  const { shiftSeconds } = useTakePlayback(beatAudio.data ?? null, 0.8, takes);
  const beatTime = position - shiftSeconds;
  const ready = takeBuffer !== undefined && (take.beat_id === null || beatAudio.data !== undefined);

  return (
    <section aria-label="Playback" className="grid gap-2">
      {take.beat_id !== null && (
        <PeaksWaveform
          label="Beat"
          height={64}
          state={beatPeaks}
          positionSeconds={Math.max(0, beatTime)}
          bpm={beat.data?.bpm ?? null}
          onSeek={(seconds) => {
            transport.seek(seconds + shiftSeconds);
          }}
        />
      )}
      <PeaksWaveform
        label="Take"
        height={64}
        state={takePeaks}
        positionSeconds={Math.max(0, beatTime - offsetMs / 1000)}
        onSeek={(seconds) => {
          transport.seek(seconds + offsetMs / 1000 + shiftSeconds);
        }}
      />
      <div className="flex items-center gap-3">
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
          {status === "playing" ? <Pause aria-hidden /> : <Play aria-hidden />}
          {status === "playing"
            ? "Pause"
            : ready
              ? take.beat_id === null
                ? "Play the take"
                : "Play over the beat"
              : "Loading…"}
        </Button>
        <span className="type-data text-ink">{formatClock(Math.max(0, beatTime))}</span>
      </div>
    </section>
  );
}

function TakeDetail({ takeId }: { takeId: string }) {
  const studio = useStudio();
  const session = useStudioSession();
  const queryClient = useQueryClient();
  const query = useQuery(takeQuery(takeId));
  const [draftNudge, setDraftNudge] = useState<number | null>(null);
  const save = useMutation({
    mutationFn: (patch: Parameters<typeof patchTake>[1]) => patchTake(takeId, patch),
    onSuccess: (take) => {
      queryClient.setQueryData(recordingKeys.detail(takeId), take);
      setDraftNudge(null);
      return queryClient.invalidateQueries({ queryKey: recordingKeys.list(studio.song_id) });
    },
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });
  const take = query.data;
  const nudge = draftNudge ?? take?.timing.nudge_ms ?? 0;
  const move = (delta: number) => {
    setDraftNudge(clampNudge(nudge + delta));
  };
  useShortcut({
    keys: "[",
    scope: "Take",
    description: "Nudge the take 1 ms earlier",
    handler: () => {
      move(-1);
    },
  });
  useShortcut({
    keys: "]",
    scope: "Take",
    description: "Nudge the take 1 ms later",
    handler: () => {
      move(1);
    },
  });
  useShortcut({
    keys: "shift+[",
    scope: "Take",
    description: "Nudge the take 10 ms earlier",
    handler: () => {
      move(-10);
    },
  });
  useShortcut({
    keys: "shift+]",
    scope: "Take",
    description: "Nudge the take 10 ms later",
    handler: () => {
      move(10);
    },
  });

  if (query.isPending) {
    return <LoadingBlock label="Loading the take" />;
  }
  if (take === undefined) {
    return (
      <ErrorState
        title="Couldn't load the take"
        detail={messageForError(toApiError(query.error))}
        onRetry={() => void query.refetch()}
      />
    );
  }
  return (
    <>
      <PageTitle parts={[take.name, studio.song.title]} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="type-display">{take.name}</h1>
        <div className="flex items-center gap-4">
          <Link
            to={`/songs/${studio.song_id}/record/takes/${take.id}/analysis`}
            className="type-ui underline"
          >
            Analysis
          </Link>
          {take.status === "ready" && (
            <Button asChild variant="secondary" size="dense">
              <Link to={`/songs/${studio.song_id}/record/takes/${take.id}/edit`}>Edit</Link>
            </Button>
          )}
        </div>
      </div>
      {takeIsPlayable(take, session.local_take_ids) ? (
        <Lanes take={take} nudge={nudge} />
      ) : (
        take.status === "failed" && (
          <p className="type-body text-danger">This take couldn&apos;t be processed.</p>
        )
      )}
      {take.status === "processing" && (
        <WorkStatus label="Getting your take ready" since={take.created_at} />
      )}
      {take.beat_id !== null && (
        <section
          aria-label="Timing"
          className="grid gap-2 rounded-md border border-line bg-surface p-4"
        >
          <h2 className="type-heading">Timing</h2>
          <p className="type-label text-ink-soft">
            Starts at {takeOffsetMs({ ...take.timing, nudge_ms: nudge })} ms of beat time. Latency{" "}
            {take.timing.latency_ms} ms ({take.timing.latency_source}).
          </p>
          <div className="flex flex-wrap items-end gap-2">
            {[-10, -1, 1, 10].map((delta) => (
              <Button
                key={delta}
                variant="secondary"
                size="dense"
                onClick={() => {
                  move(delta);
                }}
              >
                {delta > 0 ? `+${String(delta)}` : String(delta)} ms
              </Button>
            ))}
            <label className="grid gap-1">
              <span className="type-label text-ink-soft">Nudge (ms)</span>
              <Input
                type="number"
                className="w-24"
                value={nudge}
                onChange={(event) => {
                  setDraftNudge(clampNudge(Number(event.target.value)));
                }}
              />
            </label>
            <Button
              size="dense"
              disabled={draftNudge === null || save.isPending}
              onClick={() => {
                save.mutate(
                  { nudge_ms: nudge },
                  {
                    onSuccess: () => {
                      notifySuccess("Nudge saved.");
                    },
                  },
                );
              }}
            >
              Save
            </Button>
            <Button
              size="dense"
              variant="ghost"
              disabled={nudge === 0}
              onClick={() => {
                setDraftNudge(0);
              }}
            >
              Reset
            </Button>
          </div>
        </section>
      )}
      <section
        aria-label="Details"
        className="grid gap-1 rounded-md border border-line bg-surface p-4 type-body text-ink"
      >
        <h2 className="type-heading">Details</h2>
        <p>
          {take.role === "main" ? "Main" : take.role === "double" ? "Double" : "Ad-lib"} take #
          {take.take_number}, {take.source === "recorded" ? "recorded in the studio" : "uploaded"}.
        </p>
        {take.capture !== null && (
          <p className="type-label text-ink-soft">
            {take.capture.browser_family}, {take.capture.context_sample_rate_hz / 1000} kHz,{" "}
            {take.capture.input_kind} input
            {take.capture.applied.echo_cancellation ||
            take.capture.applied.noise_suppression ||
            take.capture.applied.auto_gain_control
              ? ", voice processing was on"
              : ", no voice processing"}
            .
          </p>
        )}
        <p className="type-label text-ink-soft">
          {take.lyric_version_id === null
            ? "No lyrics pinned."
            : "Pinned to the lyrics as they were when recorded."}
        </p>
      </section>
    </>
  );
}

export function TakeDetailPage() {
  const { takeId = "" } = useParams();
  return (
    <TransportProvider>
      <div className="mx-auto grid w-full max-w-4xl gap-6 px-4 py-6">
        <TakeDetail key={takeId} takeId={takeId} />
      </div>
    </TransportProvider>
  );
}

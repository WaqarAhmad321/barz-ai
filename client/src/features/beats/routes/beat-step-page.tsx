import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mic, Upload } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import type { BeatPatch } from "@barz/shared";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { fileUrl } from "@/shared/api/files";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { TransportProvider } from "@/shared/audio/transport-provider";
import { useTransport } from "@/shared/audio/transport-context";
import { useStudio } from "@/shared/studio/studio-context";
import { studioPath } from "@/shared/studio/studio-steps";
import { useStepAction } from "@/shared/studio/use-step-action";
import { Button } from "@/shared/ui/button";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { notifyError, notifySuccess } from "@/shared/ui/notify";
import { patchBeat } from "../api/beats-api";
import { beatAnalysisQuery, beatKeys, beatQuery } from "../api/beats-keys";
import { BEAT_FILE_TYPES, useBeatUploads } from "../api/use-beat-uploads";
import { BeatFinder } from "../components/beat-picker";
import { WorkStatus } from "@/shared/ui/work-status";
import { BeatProgress } from "../components/beat-progress";
import { BeatTimeline } from "../components/beat-timeline";
import { BeatUploads } from "../components/beat-uploads";
import { BpmPanel } from "../components/tempo-key-panels";
import { BeatPreviewContext, type BeatPreview } from "../lib/beat-preview-context";

const PICK_BEAT_ROW = "3b";

// The song's beat: hear it on its grid and confirm the tempo the whole studio counts by.
function SongBeat({ beatId }: { beatId: string }) {
  const studio = useStudio();
  const queryClient = useQueryClient();
  const query = useQuery(beatQuery(beatId));
  const analysis = useQuery(beatAnalysisQuery(beatId));
  const save = useMutation({
    mutationFn: (patch: BeatPatch) => patchBeat(beatId, patch),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: beatKeys.all() }),
        queryClient.invalidateQueries({ queryKey: [...queryKeyRoots.songs, "detail"] }),
      ]);
      notifySuccess("Tempo saved. The bars and the count-in follow it.");
    },
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });
  if (query.isPending) {
    return <LoadingBlock label="Loading the beat" />;
  }
  if (query.isError) {
    return (
      <ErrorState
        title="Couldn't load the beat"
        detail={messageForError(toApiError(query.error))}
        onRetry={() => void query.refetch()}
      />
    );
  }
  const beat = query.data;
  const result = analysis.data?.analysis ?? null;
  return (
    <section
      aria-label="This song's beat"
      className="grid gap-4 rounded-md border border-line bg-surface p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto min-w-0 truncate type-heading">{beat.title}</h2>
        <Button
          variant="ghost"
          size="dense"
          disabled={studio.saving_beat_id === null}
          onClick={() => {
            studio.setBeat(null);
          }}
        >
          {studio.saving_beat_id === null ? "Removing…" : "Remove from this song"}
        </Button>
      </div>
      {beat.status === "failed" ? (
        <p role="alert" className="type-body text-danger">
          This beat couldn&apos;t be processed. Pick another one below, or upload it again.
        </p>
      ) : beat.status === "processing" ? (
        <BeatProgress beat={beat} />
      ) : (
        <>
          <BeatTimeline beat={beat} analysis={result} />
          <BeatProgress beat={beat} />
          <BpmPanel
            key={`${beat.id}:${String(beat.bpm)}`}
            beat={beat}
            analysis={result}
            saving={save.isPending}
            updating={analysis.data?.status === "queued" || analysis.data?.status === "running"}
            onSave={(patch) => {
              save.mutate(patch);
            }}
          />
        </>
      )}
    </section>
  );
}

// A beat uploaded from this page: the song takes it as soon as the server can use it.
function UploadedBeat({ beatId, onReady }: { beatId: string; onReady: () => void }) {
  const beat = useQuery(beatQuery(beatId));
  const [shownAt] = useState(() => Date.now());
  const status = beat.data?.status ?? "processing";
  const ready = useEffectEvent(onReady);
  useEffect(() => {
    if (status === "ready") {
      ready();
    }
  }, [status]);
  return status === "failed" ? (
    <p role="alert" className="type-body text-danger">
      That beat couldn&apos;t be processed. Try another file.
    </p>
  ) : (
    <WorkStatus
      label={status === "ready" ? "Adding it to this song" : "Preparing the beat"}
      since={beat.data?.created_at ?? shownAt}
      note="It joins this song as soon as it's ready."
    />
  );
}

function BeatStep() {
  const studio = useStudio();
  const transport = useTransport();
  const linked = studio.song.beat;
  const [uploadedId, setUploadedId] = useState<string | null>(null);
  const chooseBeat = (beatId: string | null) => {
    setUploadedId(null);
    studio.setBeat(beatId);
  };
  const uploads = useBeatUploads(setUploadedId);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadButton = useRef<HTMLButtonElement>(null);
  const finder = useRef<HTMLElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  useStepAction(PICK_BEAT_ROW, () => {
    const choice = finder.current?.querySelector<HTMLElement>("li button:not(:disabled)");
    (choice ?? uploadButton.current)?.focus();
    finder.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  });

  // One sound at a time: a preview stops the song's beat, and the other way round.
  const preview = useMemo<BeatPreview>(
    () => ({
      playing_id: playingId,
      toggle: (beat) => {
        const element = audio.current;
        if (element === null || beat.files.stream_id === null) return;
        if (playingId === beat.id) {
          element.pause();
          return;
        }
        transport.pause();
        element.src = fileUrl(beat.files.stream_id);
        setPlayingId(beat.id);
        element.play().catch(() => {
          setPlayingId(null);
        });
      },
    }),
    [playingId, transport],
  );

  return (
    <div className="mx-auto grid w-full max-w-4xl gap-6 px-4 py-6">
      <PageTitle parts={["Beat", studio.song.title]} />
      <div className="flex flex-wrap items-center gap-2">
        <h1 lang="ur-Latn" className="mr-auto type-display">
          {linked === null ? "Beat chuno." : "Beat set hai."}
        </h1>
        <Button
          ref={uploadButton}
          variant={linked === null ? "primary" : "secondary"}
          onClick={() => {
            fileInput.current?.click();
          }}
        >
          <Upload aria-hidden />
          Upload a beat
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept={BEAT_FILE_TYPES}
          className="sr-only"
          tabIndex={-1}
          aria-label="Choose a beat file"
          onChange={(event) => {
            if (event.target.files !== null) uploads.add(event.target.files);
            event.target.value = "";
          }}
        />
        {linked === null && (
          <Button asChild variant="ghost">
            <Link to={studioPath(studio.song_id, "record")}>
              <Mic aria-hidden />
              Record without a beat
            </Link>
          </Button>
        )}
      </div>
      <BeatUploads uploads={uploads} onUse={chooseBeat} />
      {uploadedId !== null && (
        <UploadedBeat
          key={uploadedId}
          beatId={uploadedId}
          onReady={() => {
            chooseBeat(uploadedId);
          }}
        />
      )}
      {linked !== null && <SongBeat key={linked.id} beatId={linked.id} />}
      <section ref={finder} aria-label="Find a beat" className="grid gap-3">
        <h2 className="type-heading">{linked === null ? "Your beats" : "Use another beat"}</h2>
        <BeatPreviewContext value={preview}>
          <BeatFinder value={linked?.id ?? null} onChange={chooseBeat} />
        </BeatPreviewContext>
      </section>
      <audio
        ref={audio}
        onPause={() => {
          setPlayingId(null);
        }}
      >
        <track kind="captions" />
      </audio>
    </div>
  );
}

// The Beat step: pick, upload or hear the song's beat, and confirm its tempo. It plays on its own
// transport, with the click on the beat's grid.
export function BeatStepPage() {
  return (
    <TransportProvider>
      <BeatStep />
    </TransportProvider>
  );
}

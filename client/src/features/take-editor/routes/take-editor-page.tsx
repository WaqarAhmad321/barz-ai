import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Link, useParams } from "react-router";
import type { Take } from "@barz/shared";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { PHONE_QUERY, useMediaQuery } from "@/shared/lib/use-media-query";
import { useStudio } from "@/shared/studio/studio-context";
import { Button } from "@/shared/ui/button";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import {
  editedTakeQuery,
  editorAudioQuery,
  editorBeatAnalysisQuery,
  editorBeatQuery,
  editorTakeAnalysisQuery,
} from "../api/take-editor-api";
import { TakeEditor } from "../components/take-editor";
import { measuredClock } from "../lib/snap";

function Notice({ songId, title, detail }: { songId: string; title: string; detail: string }) {
  return (
    <div className="mx-auto grid max-w-md justify-items-center gap-3 px-4 py-16 text-center">
      <h1 className="type-title">{title}</h1>
      <p className="type-body text-ink-soft">{detail}</p>
      <Button asChild variant="secondary">
        <Link to={`/songs/${songId}/record`}>Back to the takes</Link>
      </Button>
    </div>
  );
}

function LoadedEditor({ songId, take, fileId }: { songId: string; take: Take; fileId: string }) {
  const beatId = take.beat_id ?? "";
  const hasBeat = take.beat_id !== null;
  const vocal = useQuery(editorAudioQuery(fileId));
  const beat = useQuery({ ...editorBeatQuery(beatId), enabled: hasBeat });
  const analysis = useQuery({ ...editorBeatAnalysisQuery(beatId), enabled: hasBeat });
  const timing = useQuery({
    ...editorTakeAnalysisQuery(take.id),
    enabled: hasBeat && take.analysis_status === "ready",
  });
  const beatFileId = beat.data?.files.sync_id ?? null;
  const beatAudio = useQuery({
    ...editorAudioQuery(beatFileId ?? ""),
    enabled: beatFileId !== null,
  });
  const bpm = beat.data?.bpm ?? null;
  const downbeats = analysis.data?.analysis?.grid.downbeats_ms ?? null;
  const clock = useMemo(() => measuredClock(bpm, downbeats), [bpm, downbeats]);

  const failed = [vocal, beat, analysis, beatAudio].find((query) => query.isError);
  if (failed !== undefined) {
    return (
      <ErrorState
        title="Couldn't open the take"
        detail={messageForError(toApiError(failed.error))}
        onRetry={() => void failed.refetch()}
      />
    );
  }
  const waitingForBeat =
    hasBeat &&
    (beat.isPending || analysis.isPending || (beatFileId !== null && beatAudio.isPending));
  if (vocal.data === undefined || waitingForBeat) {
    return <LoadingBlock label="Loading the take and its beat" className="p-6" />;
  }
  return (
    <TakeEditor
      songId={songId}
      take={take}
      vocal={vocal.data}
      beat={beatAudio.data ?? null}
      clock={clock}
      analysis={timing.data?.analysis ?? null}
    />
  );
}

export function TakeEditorPage() {
  const { takeId = "" } = useParams();
  const studio = useStudio();
  const phone = useMediaQuery(PHONE_QUERY);
  const query = useQuery(editedTakeQuery(takeId));
  const songId = studio.song_id;
  if (phone) {
    return (
      <Notice
        songId={songId}
        title="Edit on a bigger screen"
        detail="Cutting and moving a vocal needs room. Open this take on a laptop or a desktop."
      />
    );
  }
  if (query.isPending) {
    return <LoadingBlock label="Loading the take" className="p-6" />;
  }
  if (query.data === undefined) {
    return (
      <ErrorState
        title="Couldn't load the take"
        detail={messageForError(toApiError(query.error))}
        onRetry={() => void query.refetch()}
      />
    );
  }
  const take = query.data;
  const fileId = take.files.processing_id ?? take.files.sync_id;
  return (
    <>
      <PageTitle parts={[`Edit ${take.name}`, studio.song.title]} />
      {take.status !== "ready" || fileId === null ? (
        <Notice
          songId={songId}
          title={take.status === "failed" ? "This take can't be edited" : "Getting the take ready"}
          detail={
            take.status === "failed"
              ? "It couldn't be processed, so there is no audio to cut."
              : "It opens here as soon as its audio is processed."
          }
        />
      ) : (
        <LoadedEditor key={take.id} songId={songId} take={take} fileId={fileId} />
      )}
    </>
  );
}

import { Pause, Play } from "lucide-react";
import { Link } from "react-router";
import { camelotCode, keyName, type Beat } from "@barz/shared";
import { formatDuration } from "@/shared/audio/musical-time";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { genreLabel, moodLabel } from "../lib/labels";
import { formatBpm } from "../lib/tempo";

const FAILURE_TEXT: Record<NonNullable<Beat["failure_code"]>, string> = {
  audio_unreadable: "The file couldn't be read as audio.",
  no_audio_stream: "The file has no audio in it.",
  duration_out_of_range: "Beats must be 10 seconds to 10 minutes long.",
  audio_response_invalid: "Processing went wrong on our side.",
  ingest_failed: "Processing didn't finish. Try again.",
};

export function BpmText({ beat }: { beat: Pick<Beat, "bpm" | "bpm_confirmed"> }) {
  if (beat.bpm === null) {
    return <span className="text-ink-soft">BPM —</span>;
  }
  return (
    <span>
      {beat.bpm_confirmed === null ? "~" : ""}
      {formatBpm(beat.bpm)} BPM{beat.bpm_confirmed === null ? "" : " ✓"}
    </span>
  );
}

export function BeatCard({
  beat,
  playing,
  onTogglePlay,
  onRetry,
  onDelete,
}: {
  beat: Beat;
  playing: boolean;
  onTogglePlay: (beat: Beat) => void;
  onRetry: (beat: Beat) => void;
  onDelete: (beat: Beat) => void;
}) {
  const ready = beat.status === "ready";
  return (
    <article
      aria-label={beat.title}
      className="grid gap-2 rounded-md border border-line bg-surface p-3"
    >
      <div className="flex items-start gap-2">
        <Button
          variant="secondary"
          size="icon-dense"
          disabled={!ready || beat.files.stream_id === null}
          aria-label={playing ? `Pause ${beat.title}` : `Play ${beat.title}`}
          onClick={() => {
            onTogglePlay(beat);
          }}
        >
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
        </Button>
        <div className="min-w-0 flex-1">
          <Link
            to={`/beats/${beat.id}`}
            className="block truncate type-ui text-ink hover:underline"
          >
            {beat.title}
          </Link>
          {beat.producer !== null && (
            <p className="truncate type-label text-ink-soft">{beat.producer}</p>
          )}
        </div>
      </div>
      {beat.status === "processing" && <p className="type-label text-ink-soft">Processing…</p>}
      {ready && (
        <p className="flex flex-wrap gap-x-3 type-label text-ink">
          <BpmText beat={beat} />
          {beat.key !== null && (
            <span>
              {keyName(beat.key)} · {camelotCode(beat.key)}
            </span>
          )}
          {beat.duration_ms !== null && <span>{formatDuration(beat.duration_ms / 1000)}</span>}
          {beat.analysis_status !== "ready" && beat.analysis_status !== "failed" && (
            <span className="text-ink-soft">Analysing…</span>
          )}
        </p>
      )}
      {beat.status === "failed" && (
        <div className="grid gap-2">
          <p className="type-label text-danger">
            {FAILURE_TEXT[beat.failure_code ?? "ingest_failed"]}
          </p>
          <div className="flex gap-2">
            {beat.failure_code === "ingest_failed" && (
              <Button
                variant="secondary"
                size="dense"
                onClick={() => {
                  onRetry(beat);
                }}
              >
                Retry
              </Button>
            )}
            <Button
              variant="ghost"
              size="dense"
              onClick={() => {
                onDelete(beat);
              }}
            >
              Delete
            </Button>
          </div>
        </div>
      )}
      {(beat.moods.length > 0 || beat.genres.length > 0) && (
        <div className="flex flex-wrap gap-1">
          {beat.moods.map((mood) => (
            <Badge key={mood} variant="outline">
              {moodLabel(mood)}
            </Badge>
          ))}
          {beat.genres.map((genre) => (
            <Badge key={genre} variant="outline">
              {genreLabel(genre)}
            </Badge>
          ))}
        </div>
      )}
    </article>
  );
}

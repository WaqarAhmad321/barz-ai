import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { TIMING_HINTS, type Take } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { getAudioContext } from "@/shared/audio/audio-context";
import { useStudioSession } from "@/shared/studio/studio-session";
import { WorkStatus } from "@/shared/ui/work-status";
import { Button } from "@/shared/ui/button";
import { nativeSelectClass } from "@/shared/ui/field-styles";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/ui/popover";
import { createTake, recordingKeys } from "../api/recordings-api";

const ACCEPTED = ".wav,.aif,.aiff,.flac,.mp3,.m4a,.mp4,.aac,.ogg,.opus,.webm";
const HINT_LABELS: Record<(typeof TIMING_HINTS)[number], string> = {
  starts_with_beat: "Starts with the beat",
  contains_beat: "Has the beat in it",
  no_beat: "Has no beat",
};

// A vocal recorded elsewhere, with how it lines up with the song's beat.
export function UploadTake({ songId, beatId }: { songId: string; beatId: string | null }) {
  const queryClient = useQueryClient();
  const session = useStudioSession();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState<(typeof TIMING_HINTS)[number]>("starts_with_beat");
  const [progress, setProgress] = useState(0);
  const upload = useMutation({
    mutationFn: (file: File) =>
      createTake(
        songId,
        file,
        file.name,
        {
          source: "uploaded",
          beat_id: hint === "no_beat" ? null : beatId,
          role: "main",
          lyric_scope: null,
          timing_hint: beatId === null ? "no_beat" : hint,
        },
        crypto.randomUUID(),
        setProgress,
      ),
    onSuccess: (created, file) => {
      void keepPlayable(created, file);
      return queryClient.invalidateQueries({ queryKey: recordingKeys.list(songId) });
    },
  });

  // Decoded here so it plays while the server works on it. One with the beat in it waits: where
  // it sits on the beat is only known once it has been measured.
  async function keepPlayable(created: Take, file: File) {
    if (created.timing_hint === "contains_beat") {
      return;
    }
    try {
      session.keepLocalTake(
        created.id,
        await getAudioContext().decodeAudioData(await file.arrayBuffer()),
      );
    } catch {
      // A format this browser can't decode plays once the server's copy is ready.
    }
  }
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="dense"
            aria-label={upload.isPending ? undefined : "Upload a take"}
            disabled={upload.isPending}
          >
            <Upload aria-hidden />
            {upload.isPending ? `${String(Math.round(progress * 100))}%` : "Upload"}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" aria-label="Upload a take" className="grid gap-3">
          {beatId !== null && (
            <label className="grid gap-1">
              <span className="type-label text-ink-soft">The file</span>
              <select
                className={nativeSelectClass}
                value={hint}
                onChange={(event) => {
                  const next = TIMING_HINTS.find((item) => item === event.target.value);
                  if (next !== undefined) setHint(next);
                }}
              >
                {TIMING_HINTS.map((item) => (
                  <option key={item} value={item}>
                    {HINT_LABELS[item]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Button
            variant="secondary"
            onClick={() => {
              setOpen(false);
              input.current?.click();
            }}
          >
            Choose a file
          </Button>
        </PopoverContent>
      </Popover>
      <input
        ref={input}
        type="file"
        accept={ACCEPTED}
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose a take file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file !== undefined) {
            upload.mutate(file);
          }
          event.target.value = "";
        }}
      />
      {upload.isPending && (
        <WorkStatus
          className="order-last w-full"
          label={`Saving ${upload.variables.name}`}
          since={upload.submittedAt}
          note="You can keep working while it uploads."
        />
      )}
      {upload.error !== null && (
        <p role="alert" className="order-last w-full type-label text-danger">
          {messageForError(toApiError(upload.error))}
        </p>
      )}
    </>
  );
}

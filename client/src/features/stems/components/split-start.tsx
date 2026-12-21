import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileAudio, Scissors, Upload } from "lucide-react";
import { useId, useRef, useState, type DragEvent } from "react";
import type { StemSplit, Take, TakeRole } from "@barz/shared";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";
import { splitTake, stemsKeys, uploadSplit } from "../api/stems-api";
import { SPLIT_ACCEPT, SPLIT_LIMITS_NOTE, errorMessage, fileProblem } from "../lib/stems";

const PERCENT = 100;
const ROLE_LABELS: Readonly<Record<TakeRole, string>> = {
  main: "Main",
  double: "Double",
  adlib: "Ad-lib",
};

// Two ways in (app-ui.md → Studio v2 → Stems page): upload any song, or split one of this
// song's takes.
export function SplitStart({
  takes,
  busy,
  onStarted,
}: {
  takes: readonly Take[];
  busy: boolean;
  onStarted: (split: StemSplit) => void;
}) {
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [takeId, setTakeId] = useState<string>("");

  const started = async (split: StemSplit) => {
    setProblem(null);
    onStarted(split);
    await queryClient.invalidateQueries({ queryKey: stemsKeys.all });
  };
  const upload = useMutation({
    mutationFn: (file: File) => uploadSplit(file, setProgress),
    meta: { errorsShownInline: true },
    onSuccess: started,
    onError: (error) => {
      setProblem(errorMessage(error));
    },
    onSettled: () => {
      setProgress(null);
    },
  });
  const fromTake = useMutation({
    mutationFn: splitTake,
    meta: { errorsShownInline: true },
    onSuccess: started,
    onError: (error) => {
      setProblem(errorMessage(error));
    },
  });
  const pending = upload.isPending || fromTake.isPending;
  const disabled = busy || pending;
  const chosenTake = takes.find((take) => take.id === takeId) ?? takes[0];

  const send = (file: File | undefined) => {
    if (file === undefined || disabled) {
      return;
    }
    const refused = fileProblem(file);
    if (refused !== null) {
      setProblem(refused);
      return;
    }
    upload.mutate(file);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    send(event.dataTransfer.files[0]);
  };

  return (
    <section aria-label="Start a split" className="flex flex-col gap-3">
      <div className="grid gap-3 md:grid-cols-[3fr_2fr]">
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(!disabled);
          }}
          onDragLeave={() => {
            setDragging(false);
          }}
          onDrop={onDrop}
          data-testid="split-dropzone"
          className={cn(
            "flex flex-col items-start gap-3 rounded-md border border-dashed bg-page p-4",
            dragging ? "border-ink bg-raised" : "border-control",
          )}
        >
          <span className="flex items-center gap-2 type-ui font-semibold text-ink">
            <FileAudio className="size-4 text-ink-soft" aria-hidden />
            Split a song
          </span>
          <p className="type-body text-ink-soft">
            Drop a song here, or choose one. You get the vocals, drums, bass and the rest as four
            stems.
          </p>
          <p className="type-data text-ink-faint">{SPLIT_LIMITS_NOTE}</p>
          <input
            ref={fileInput}
            type="file"
            accept={SPLIT_ACCEPT}
            className="sr-only"
            aria-label="Song to split"
            tabIndex={-1}
            onChange={(event) => {
              send(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <Button
            variant="secondary"
            disabled={disabled}
            aria-describedby={problem === null ? undefined : errorId}
            onClick={() => {
              fileInput.current?.click();
            }}
          >
            <Upload aria-hidden />
            {progress === null
              ? "Choose a song"
              : `Uploading ${String(Math.round(progress * PERCENT))}%`}
          </Button>
        </div>
        <div className="flex flex-col items-start gap-3 rounded-md border border-line bg-page p-4">
          <span className="flex items-center gap-2 type-ui font-semibold text-ink">
            <Scissors className="size-4 text-ink-soft" aria-hidden />
            Split one of my takes
          </span>
          <p className="type-body text-ink-soft">
            Pull the beat bleed out of a take, or study its flow.
          </p>
          {takes.length === 0 ? (
            <p className="type-data text-ink-faint">No ready takes on this song yet.</p>
          ) : (
            <div className="flex w-full flex-wrap items-center gap-2">
              <Select value={chosenTake?.id ?? ""} onValueChange={setTakeId} disabled={disabled}>
                <SelectTrigger aria-label="Take to split" className="min-w-0 flex-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {takes.map((take) => (
                    <SelectItem key={take.id} value={take.id}>
                      {take.name} · {ROLE_LABELS[take.role]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                variant="secondary"
                disabled={disabled || chosenTake === undefined}
                onClick={() => {
                  if (chosenTake !== undefined) {
                    fromTake.mutate(chosenTake.id);
                  }
                }}
              >
                Split this take
              </Button>
            </div>
          )}
        </div>
      </div>
      {busy && (
        <p className="type-label text-ink-faint">
          One split runs at a time; the next can start when this one is done.
        </p>
      )}
      {problem !== null && (
        <p id={errorId} role="alert" className="type-body text-danger">
          {problem}
        </p>
      )}
    </section>
  );
}

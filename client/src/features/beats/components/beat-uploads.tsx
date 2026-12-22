import { X } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/shared/ui/button";
import type { useBeatUploads } from "../api/use-beat-uploads";

// The files being uploaded, each with its own progress, cancel and error.
export function BeatUploads({
  uploads,
  onUse,
}: {
  uploads: ReturnType<typeof useBeatUploads>;
  // On a song: takes the beat a duplicate file already is.
  onUse?: (beatId: string) => void;
}) {
  if (uploads.items.length === 0) {
    return null;
  }
  return (
    <section
      aria-label="Uploads"
      className="grid gap-2 rounded-md border border-line bg-surface p-3"
    >
      {uploads.items.map((item) => (
        <div key={item.key} className="flex items-center gap-3 type-body">
          <span className="min-w-0 flex-1 truncate text-ink">{item.name}</span>
          {item.status === "uploading" && (
            <progress
              className="w-32"
              max={1}
              value={item.progress}
              aria-label={`Uploading ${item.name}`}
            />
          )}
          {item.status === "queued" && <span className="type-label text-ink-soft">Waiting</span>}
          {item.status === "done" && <span className="type-label text-success">Uploaded</span>}
          {item.status === "cancelled" && (
            <span className="type-label text-ink-soft">Cancelled</span>
          )}
          {item.status === "failed" && (
            <span role="alert" className="type-label text-danger">
              {item.error}
              {item.existing_beat_id !== null && onUse !== undefined && (
                <Button
                  variant="link"
                  size="dense"
                  className="ml-2"
                  onClick={() => {
                    if (item.existing_beat_id !== null) onUse(item.existing_beat_id);
                  }}
                >
                  Use it
                </Button>
              )}
              {item.existing_beat_id !== null && onUse === undefined && (
                <Link to={`/beats/${item.existing_beat_id}`} className="ml-2 underline">
                  Open
                </Link>
              )}
            </span>
          )}
          {(item.status === "queued" || item.status === "uploading") && (
            <Button
              variant="ghost"
              size="icon-dense"
              aria-label={`Cancel ${item.name}`}
              onClick={() => {
                uploads.cancel(item.key);
              }}
            >
              <X aria-hidden />
            </Button>
          )}
        </div>
      ))}
      <Button
        variant="ghost"
        size="dense"
        className="justify-self-start"
        onClick={() => {
          uploads.clearFinished();
        }}
      >
        Clear finished
      </Button>
    </section>
  );
}

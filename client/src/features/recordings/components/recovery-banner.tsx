import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { Button } from "@/shared/ui/button";
import { useSaveTake } from "../api/use-save-take";
import { joinChunks } from "../lib/capture-math";
import { loadChunks, removeTake, unsavedTakes, type StoredTake } from "../lib/take-store";

const recoveryKey = (songId: string) => ["takes", "recovery", songId] as const;

// A recording left unsaved by a crash or a failed upload comes back here, once per take.
export function RecoveryBanner({ songId }: { songId: string }) {
  const queryClient = useQueryClient();
  const save = useSaveTake(songId);
  const [progress, setProgress] = useState(0);
  const unsaved = useQuery({
    queryKey: recoveryKey(songId),
    queryFn: () => unsavedTakes(songId, Date.now()),
    retry: false,
  });
  const take = unsaved.data?.[0];
  if (take === undefined) {
    return null;
  }

  const refresh = () => queryClient.invalidateQueries({ queryKey: recoveryKey(songId) });

  async function recover(stored: StoredTake) {
    const samples = joinChunks(await loadChunks(stored.key));
    save.mutate(
      {
        samples,
        sampleRate: stored.sample_rate,
        metadata: stored.metadata,
        key: stored.key,
        onProgress: setProgress,
      },
      { onSuccess: () => void refresh() },
    );
  }

  return (
    <div
      role="status"
      className="grid gap-2 rounded-md border border-warning bg-raised p-3 type-body text-ink"
    >
      <p>
        An unsaved recording from {new Date(take.saved_at).toLocaleString()} is still on this
        device.
      </p>
      <div className="flex gap-2">
        <Button size="dense" disabled={save.isPending} onClick={() => void recover(take)}>
          {save.isPending ? `Saving ${String(Math.round(progress * 100))}%` : "Save it"}
        </Button>
        <Button
          size="dense"
          variant="ghost"
          disabled={save.isPending}
          onClick={() => {
            void removeTake(take.key).then(refresh, refresh);
          }}
        >
          Discard
        </Button>
      </div>
      {save.error !== null && (
        <p className="text-danger">{messageForError(toApiError(save.error))}</p>
      )}
    </div>
  );
}

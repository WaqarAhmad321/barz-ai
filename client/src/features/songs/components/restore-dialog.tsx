import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { useStudio } from "@/shared/studio/studio-context";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/shared/ui/alert-dialog";
import { notifyError, notifySuccess } from "@/shared/ui/notify";
import { ApiError } from "@/shared/api/api-error";
import { restoreVersion } from "../api/songs-api";
import { songKeys } from "../api/songs-keys";

export interface RestoreTarget {
  readonly id: string;
  readonly number: number;
}

// Flushes first so the current lyrics, exactly as shown, become the "before restore" version.
export function RestoreDialog({
  target,
  onClose,
  onRestored,
}: {
  target: RestoreTarget | null;
  onClose: () => void;
  onRestored?: () => void;
}) {
  const studio = useStudio();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);

  const restore = async (version: RestoreTarget) => {
    setPending(true);
    try {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const { revision } = await studio.flushDraft();
        try {
          const result = await restoreVersion(studio.song_id, version.id, revision);
          studio.adoptServerDraft(
            { draft: result.draft, revision: result.revision },
            { label: `Restore v${String(version.number)}` },
          );
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: songKeys.versions(studio.song_id) }),
            queryClient.invalidateQueries({
              queryKey: [...queryKeyRoots.songs, "history", studio.song_id],
            }),
            queryClient.invalidateQueries({ queryKey: songKeys.detail(studio.song_id) }),
          ]);
          notifySuccess(
            `Restored v${String(version.number)}. The lyrics before it are saved as a version.`,
          );
          onRestored?.();
          return;
        } catch (failure) {
          if (!(
            failure instanceof ApiError &&
            failure.code === "revision_conflict" &&
            attempt === 0
          )) {
            throw failure;
          }
        }
      }
    } catch (failure) {
      notifyError(failure instanceof ApiError ? failure : "Couldn't restore that version.");
    } finally {
      setPending(false);
      onClose();
    }
  };

  return (
    <AlertDialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Replace the current lyrics with v{target?.number}?</AlertDialogTitle>
          <AlertDialogDescription>
            The current lyrics are saved as a version first, so nothing is lost.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={(event) => {
              event.preventDefault();
              if (target !== null) {
                void restore(target);
              }
            }}
          >
            {pending ? "Restoring…" : "Restore"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

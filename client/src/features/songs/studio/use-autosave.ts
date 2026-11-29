import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore, type Dispatch } from "react";
import type { Draft, DraftState } from "@barz/shared";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { removeStored, writeStored } from "@/shared/storage/device-storage";
import { saveDraft } from "../api/songs-api";
import { draftQuery, songKeys } from "../api/songs-keys";
import type { EditorAction } from "../editor/editor-state";
import { AutosaveController, type Confirmed, type DeviceCopy } from "../lib/autosave";

export function deviceCopyKey(userId: string, songId: string): string {
  return `barz:draft:${userId}:${songId}`;
}

const channelName = (songId: string) => `barz:song:${songId}`;

interface UseAutosaveOptions {
  readonly songId: string;
  readonly userId: string | null;
  readonly initial: Confirmed & { readonly saved_at: Date | null };
  readonly startDraft: Draft;
  readonly draft: Draft;
  readonly dispatch: Dispatch<EditorAction>;
}

// One controller per open song; it lives at the studio level so it keeps running across tabs.
export function useAutosave({
  songId,
  userId,
  initial,
  startDraft,
  draft,
  dispatch,
}: UseAutosaveOptions) {
  const queryClient = useQueryClient();

  const [controller] = useState(
    () =>
      new AutosaveController({
        initial,
        local: startDraft,
        replaceDraft: (merged, conflictBarIds) => {
          dispatch({ type: "adopt", draft: merged, conflict_bar_ids: conflictBarIds });
        },
        save: (baseRevision, sent) => saveDraft(songId, baseRevision, sent),
        writeCopy: (copy: DeviceCopy | null) => {
          if (userId === null) {
            return;
          }
          const key = deviceCopyKey(userId, songId);
          if (copy === null) {
            removeStored("local", key);
          } else {
            writeStored("local", key, JSON.stringify(copy));
          }
        },
        isOnline: () => navigator.onLine,
        onConfirmed: (confirmed) => {
          queryClient.setQueryData<DraftState>(songKeys.draft(songId), (current) =>
            current === undefined
              ? current
              : { ...current, draft: confirmed.draft, revision: confirmed.revision },
          );
          void queryClient.invalidateQueries({ queryKey: songKeys.detail(songId) });
          void queryClient.invalidateQueries({
            queryKey: queryKeyRoots.dashboard,
            refetchType: "none",
          });
        },
      }),
  );

  useEffect(() => {
    controller.update(draft);
  }, [controller, draft]);

  useEffect(() => {
    controller.resume();
    const flush = () => {
      controller.flush().catch(() => undefined);
    };
    const onHidden = () => {
      if (document.visibilityState === "hidden") {
        flush();
      }
    };
    const onOnline = () => {
      controller.onlineAgain();
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (controller.isDirty()) {
        event.preventDefault();
      }
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onHidden);
      flush();
      controller.dispose();
    };
  }, [controller]);

  // Another tab saved: a clean editor takes the new draft at once, a dirty one merges on save.
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") {
      return undefined;
    }
    const channel = new BroadcastChannel(channelName(songId));
    const stopAnnouncing = controller.onConfirmed((confirmed) => {
      channel.postMessage({ revision: confirmed.revision });
    });
    channel.onmessage = (event: MessageEvent<unknown>) => {
      const revision =
        typeof event.data === "object" && event.data !== null && "revision" in event.data
          ? event.data.revision
          : null;
      if (
        typeof revision !== "number" ||
        revision <= controller.confirmedDraft.revision ||
        controller.isDirty()
      ) {
        return;
      }
      queryClient.query({ ...draftQuery(songId), staleTime: 0 }).then(
        (fresh) => {
          if (!controller.isDirty()) {
            controller.adoptServer({ draft: fresh.draft, revision: fresh.revision });
          }
        },
        () => undefined,
      );
    };
    return () => {
      stopAnnouncing();
      channel.close();
    };
  }, [controller, queryClient, songId]);

  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  return { controller, snapshot };
}

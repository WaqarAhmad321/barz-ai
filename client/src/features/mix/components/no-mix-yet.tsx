import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { SlidersVertical } from "lucide-react";
import { Link } from "react-router";
import { toApiError } from "@/shared/api/api-error";
import { createMixKey } from "@/shared/studio/song-mix";
import { useStepAction } from "@/shared/studio/use-step-action";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { notifyError } from "@/shared/ui/notify";
import { createMix, mixKeys } from "../api/mix-api";
import { CREATE_MIX_ROW } from "../lib/mix-page";

const START_LINE =
  "The mixer starts with your starred take of each role, or the newest one, and sets everything automatically.";
const SETTLING_LINE =
  "Your takes are still being analysed. Give it a moment for automatic settings, or mix now with the preset's own.";

// The Mix step before the song has a mix: its button and the studio's Next button both create it.
export function NoMixYet({
  songId,
  takesSettling,
}: {
  readonly songId: string;
  readonly takesSettling: boolean;
}) {
  const queryClient = useQueryClient();
  const mutationKey = createMixKey(songId);
  const create = useMutation({
    mutationKey,
    mutationFn: () => createMix(songId),
    onSuccess: (created) => {
      queryClient.setQueryData(mixKeys.mix(songId), created);
    },
    onError: (error) => {
      notifyError(toApiError(error));
      // A mix made in another tab answers 409; reading it again opens it.
      return queryClient.invalidateQueries({ queryKey: mixKeys.mix(songId) });
    },
  });
  const creating = useIsMutating({ mutationKey }) > 0;

  function createOnce(): void {
    if (queryClient.isMutating({ mutationKey }) === 0) create.mutate();
  }
  useStepAction(CREATE_MIX_ROW, createOnce);

  return (
    <EmptyState
      icon={SlidersVertical}
      title="Mix this song"
      description={takesSettling ? SETTLING_LINE : START_LINE}
      action={
        <Button disabled={creating} onClick={createOnce}>
          {creating ? "Creating the mix…" : "Mix this song"}
        </Button>
      }
    />
  );
}

export function NothingToMix({ songId }: { readonly songId: string }) {
  return (
    <EmptyState
      icon={SlidersVertical}
      title="Record a take first"
      description="A mix needs a beat or a take. Record one, then come back."
      action={
        <Button asChild>
          <Link to={`/songs/${songId}/record`}>Go to Record</Link>
        </Button>
      }
    />
  );
}

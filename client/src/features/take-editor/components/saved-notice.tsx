import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck } from "lucide-react";
import { Link } from "react-router";
import type { Take } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { Button } from "@/shared/ui/button";
import { notifyError } from "@/shared/ui/notify";
import { editedTakeQuery, patchEditedTake, takeEditorKeys } from "../api/take-editor-api";

const LANE_NAMES: Record<Take["role"], string> = {
  main: "Main",
  double: "Doubles",
  adlib: "Ad-libs",
};

// After a save: the new take, and the one click that puts it on its lane.
export function SavedNotice({
  songId,
  takeId,
  name,
}: {
  songId: string;
  takeId: string;
  name: string;
}) {
  const queryClient = useQueryClient();
  const saved = useQuery(editedTakeQuery(takeId)).data ?? null;
  const star = useMutation({
    mutationFn: () => patchEditedTake(takeId, { is_best: true }),
    onSuccess: async (take) => {
      queryClient.setQueryData(takeEditorKeys.take(takeId), take);
      await queryClient.invalidateQueries({ queryKey: takeEditorKeys.songTakes(songId) });
    },
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });
  const starred = saved?.is_best === true;
  return (
    <div
      role="status"
      className="flex shrink-0 flex-wrap items-center gap-3 border-t border-line bg-raised px-4 py-2"
    >
      <CircleCheck className="size-4 shrink-0 text-success" aria-hidden />
      <p className="mr-auto type-ui text-ink">
        {starred
          ? `“${name}” is starred. It plays on the ${LANE_NAMES[saved.role]} lane now.`
          : `Saved as “${name}”. The original take is unchanged.`}
      </p>
      {!starred && (
        <Button
          size="dense"
          disabled={saved?.status !== "ready" || star.isPending}
          onClick={() => {
            star.mutate();
          }}
        >
          {saved?.status === "ready" ? "Use this take" : "Getting it ready…"}
        </Button>
      )}
      <Button asChild variant="secondary" size="dense">
        <Link to={`/songs/${songId}/record/takes/${takeId}`}>Open it</Link>
      </Button>
    </div>
  );
}

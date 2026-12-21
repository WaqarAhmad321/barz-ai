import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import type { StemSplit } from "@barz/shared";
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
import { Button } from "@/shared/ui/button";
import { notifyError, notifySuccess } from "@/shared/ui/notify";
import { deleteSplit, stemsKeys } from "../api/stems-api";
import { deleteErrorMessage } from "../lib/stems";

// Deleting a split removes its stems; beats and takes made from it stay.
export function DeleteSplitButton({
  split,
  onDeleted,
  look,
}: {
  split: StemSplit;
  onDeleted: () => void;
  look: "button" | "icon";
}) {
  const compact = look === "icon";
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: () => deleteSplit(split.id),
    meta: { errorsShownInline: true },
    onSuccess: async () => {
      onDeleted();
      notifySuccess(`Deleted the stems of “${split.title}”.`);
      await queryClient.invalidateQueries({ queryKey: stemsKeys.all });
    },
    onError: (error) => {
      notifyError(deleteErrorMessage(error));
    },
  });
  const label = `Delete the split “${split.title}”`;
  return (
    <>
      <Button
        variant="ghost"
        size={compact ? "icon-dense" : "default"}
        aria-label={compact ? label : undefined}
        title={label}
        disabled={remove.isPending}
        onClick={() => {
          setConfirming(true);
        }}
      >
        <Trash2 aria-hidden />
        {!compact && "Delete"}
      </Button>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete the stems of “{split.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              The four stems and the flow study go. A beat or a cleaned take you made from them
              stays where it is.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep them</AlertDialogCancel>
            <AlertDialogAction
              destructive
              onClick={() => {
                remove.mutate();
              }}
            >
              Delete the stems
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

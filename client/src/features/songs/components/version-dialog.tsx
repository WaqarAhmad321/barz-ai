import { useState } from "react";
import { VERSION_NAME_MAX } from "@barz/shared";
import { ApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { notifySuccess } from "@/shared/ui/notify";
import { useVersionMutations } from "../api/use-song-mutations";

const NAME_FIELD_ID = "version-name";
const ERROR_ID = "version-name-error";

export function VersionDialog({
  songId,
  open,
  onOpenChange,
  flushDraft,
}: {
  songId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  flushDraft: () => Promise<{ revision: number }>;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const { create } = useVersionMutations(songId);

  // The version must hold what the artist sees, so the save is flushed first.
  const save = async () => {
    const trimmed = name.trim();
    if (trimmed === "") {
      setError("Give the version a name.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const { revision } = await flushDraft();
        try {
          await create.mutateAsync({ name: trimmed, baseRevision: revision });
          notifySuccess(`Saved version “${trimmed}”`);
          setName("");
          onOpenChange(false);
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
      setError(
        failure instanceof ApiError ? messageForError(failure) : "Couldn't save the version.",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save a version</DialogTitle>
          <DialogDescription>
            A named version is kept forever. You can compare or restore it later.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <Label htmlFor={NAME_FIELD_ID}>Name</Label>
          <Input
            id={NAME_FIELD_ID}
            value={name}
            maxLength={VERSION_NAME_MAX}
            placeholder="Before the hook change"
            aria-invalid={error !== null}
            aria-describedby={error === null ? undefined : ERROR_ID}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
          {error !== null && (
            <p id={ERROR_ID} className="type-label text-danger">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save version"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

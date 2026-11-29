import { useState } from "react";
import { BRIEF_THEME_MAX, SONG_TITLE_MAX } from "@barz/shared";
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
import { createErrorText, useQuickCreate } from "../lib/quick-create";

const ERROR_ID = "quick-create-error";

export function QuickCreateDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [theme, setTheme] = useState("");
  const [title, setTitle] = useState("");
  const create = useQuickCreate();
  const error = createErrorText(create.error);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New song</DialogTitle>
          <DialogDescription>
            Both are optional. You can change them in the studio.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate({ theme, title });
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="quick-theme">What's it about?</Label>
            <Input
              id="quick-theme"
              value={theme}
              maxLength={BRIEF_THEME_MAX}
              placeholder="Coming up from nothing"
              onChange={(event) => {
                setTheme(event.target.value);
              }}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="quick-title">Title</Label>
            <Input
              id="quick-title"
              value={title}
              maxLength={SONG_TITLE_MAX}
              placeholder="Untitled song"
              aria-describedby={error === null ? undefined : ERROR_ID}
              onChange={(event) => {
                setTitle(event.target.value);
              }}
            />
          </div>
          {error !== null && (
            <p id={ERROR_ID} role="alert" className="type-label text-danger">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? "Creating…" : "Start writing"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

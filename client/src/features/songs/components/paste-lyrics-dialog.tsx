import { ClipboardPaste } from "lucide-react";
import { useState } from "react";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/shared/ui/dialog";
import { Label } from "@/shared/ui/label";
import { Textarea } from "@/shared/ui/textarea";

const FIELD_ID = "paste-lyrics";

export function PasteLyricsDialog({ onPaste }: { onPaste: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const lines = text.split(/\r\n|\r|\n/u).filter((line) => line.trim() !== "").length;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="dense" className="self-start">
          <ClipboardPaste aria-hidden /> Paste lyrics
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Paste lyrics</DialogTitle>
          <DialogDescription>
            Every line becomes a bar, added at the end of the song. A line like [Hook] or [Verse 2]
            starts a new section.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            onPaste(text);
            setText("");
            setOpen(false);
          }}
        >
          <Label htmlFor={FIELD_ID}>Your lyrics</Label>
          <Textarea
            id={FIELD_ID}
            rows={12}
            value={text}
            placeholder={"[Verse]\nPehli line yahan\nDoosri line yahan"}
            onChange={(event) => {
              setText(event.target.value);
            }}
          />
          <DialogFooter>
            <Button type="submit" disabled={lines === 0}>
              {lines === 0 ? "Add lines" : `Add ${String(lines)} line${lines === 1 ? "" : "s"}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
